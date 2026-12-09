-- Phase 0 replenishment: before/after measurement for the daily-sales aggregate.
--
-- The local database currently has no mirrored sales, so this script builds a realistic window
-- inside a transaction (30 days x 2,000 active items = 60,000 sale lines), measures the naive
-- aggregation over sale_lines, rebuilds item_daily_sales, measures the same aggregation over the
-- aggregate table, and then ROLLBACKs. Nothing is left behind.
--
-- Run:  sqlcmd -S Mahmoud-PC -d dotnet_pos -U SUPERADMIN -P <pw> -C -i scripts/benchmark-replenishment.sql
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET STATISTICS IO OFF;
SET STATISTICS TIME OFF;

BEGIN TRAN;

DECLARE @companyId NVARCHAR(100) = 'cc-co-001';
DECLARE @branchId  NVARCHAR(100) = 'cc-br-001';
DECLARE @today DATE = CAST(SYSUTCDATETIME() AS DATE);
DECLARE @from  DATE = DATEADD(DAY, -29, @today);
DECLARE @toExclusive DATE = DATEADD(DAY, 1, @today);

-- 30 sales, one per day.
;WITH days AS (
  SELECT TOP (30) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
  FROM sys.all_objects
)
INSERT INTO [dbo].[sales]
  ([id], [invoiceNo], [branchId], [companyId], [invoiceType], [date], [createdAt],
   [subtotalExclVat], [totalDiscount], [totalVatAmount], [totalInclVat],
   [zatcaQrBase64], [zatcaStatus], [status], [cashierName])
SELECT
  'bench-sale-' + CAST(d.n AS VARCHAR(10)),
  'BENCH-' + RIGHT('000' + CAST(d.n AS VARCHAR(10)), 3),
  @branchId, @companyId, 'simplified',
  DATEADD(HOUR, 12, CAST(DATEADD(DAY, -(d.n - 1), @today) AS DATETIME2)),
  SYSUTCDATETIME(),
  0, 0, 0, 0, '', 'pending', 'completed', 'benchmark'
FROM days d;

-- 2,000 items x 30 days = 60,000 lines.
;WITH days AS (
  SELECT TOP (30) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
  FROM sys.all_objects
), topItems AS (
  SELECT TOP (2000) id, nameAr, nameEn, ROW_NUMBER() OVER (ORDER BY id) AS rn
  FROM [dbo].[items]
  WHERE isActive = 1
  ORDER BY id
)
INSERT INTO [dbo].[sale_lines]
  ([id], [saleId], [itemId], [itemNameAr], [itemNameEn], [batchId], [batchNo], [expiryDate],
   [qty], [unitPrice], [vatRate], [discountAmount], [netExclVat], [vatAmount], [totalInclVat])
SELECT
  'bench-line-' + CAST(d.n AS VARCHAR(10)) + '-' + CAST(i.rn AS VARCHAR(10)),
  'bench-sale-' + CAST(d.n AS VARCHAR(10)),
  i.id, i.nameAr, i.nameEn, 'bench-batch', 'B1', '2028-12-31',
  5, 10, 0.15, 0, 50, 7.5, 57.5
FROM days d CROSS JOIN topItems i;

PRINT '--- BEFORE: aggregate straight from sale_lines (60,000 rows) ---';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;

SELECT COUNT(*) AS [items]
FROM (
  SELECT sl.[itemId]
  FROM [dbo].[sale_lines] sl
  INNER JOIN [dbo].[sales] s ON s.[id] = sl.[saleId]
  WHERE s.[companyId] = @companyId
    AND s.[branchId]  = @branchId
    AND s.[date] >= @from
    AND s.[date] <  @toExclusive
  GROUP BY sl.[itemId]
) x;

SET STATISTICS IO OFF;
SET STATISTICS TIME OFF;

PRINT '--- REBUILD item_daily_sales from those lines ---';
INSERT INTO [dbo].[item_daily_sales]
  ([companyId], [branchId], [itemId], [salesDate], [qtySold], [qtyReturned], [netQty], [revenue], [invoiceCount])
SELECT
  @companyId, @branchId, sl.[itemId], CAST(s.[date] AS DATE),
  SUM(sl.[qty]), 0, SUM(sl.[qty]),
  SUM(CAST(sl.[netExclVat] AS DECIMAL(14,3))), COUNT(DISTINCT s.[id])
FROM [dbo].[sale_lines] sl
INNER JOIN [dbo].[sales] s ON s.[id] = sl.[saleId]
WHERE s.[companyId] = @companyId
  AND s.[branchId]  = @branchId
  AND s.[date] >= @from
  AND s.[date] <  @toExclusive
GROUP BY sl.[itemId], CAST(s.[date] AS DATE);

PRINT '--- AFTER: aggregate from item_daily_sales (60,000 rows) ---';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;

SELECT COUNT(*) AS [items]
FROM (
  SELECT ids.[itemId]
  FROM [dbo].[item_daily_sales] ids
  WHERE ids.[companyId] = @companyId
    AND ids.[branchId]  = @branchId
    AND ids.[salesDate] >= @from
    AND ids.[salesDate] <= @today
  GROUP BY ids.[itemId]
) x;

SET STATISTICS IO OFF;
SET STATISTICS TIME OFF;

-- Phase 1: the full shortage source query, including the open-request (in-supply) join. One fake
-- open request is inserted first so the join has a row to match; everything still rolls back.
DECLARE @benchItemId DECIMAL(8,0) = (SELECT TOP (1) [id] FROM [dbo].[items] ORDER BY [id]);
INSERT INTO [dbo].[replenishment_requests]
  ([id], [requestNo], [companyId], [branchId], [status], [priority], [requestedBy], [submittedAt], [createdAt], [updatedAt])
VALUES
  ('bench-rr-1', 'BR-REQ-BENCH', @companyId, @branchId, 'submitted', 'normal', 'benchmark', SYSUTCDATETIME(), SYSUTCDATETIME(), SYSUTCDATETIME());
INSERT INTO [dbo].[replenishment_request_lines]
  ([id], [requestId], [lineNo], [itemId], [browserItemId], [itemNameEn], [itemNameAr], [orderUnit],
   [packFactor], [requestedQty], [baseQty], [stockSnapshot], [sellableSnapshot], [avgDailySales],
   [coverDays], [targetQty], [suggestedQty], [reorderLevel], [maxLevel], [reasonCode], [lineStatus])
VALUES
  ('bench-rrl-1', 'bench-rr-1', 1, @benchItemId, 'bench', 'Bench', 'تجريبي', 'box',
   1, 10, 10, 0, 0, 5, 0, 165, 165, 0, NULL, 'cover_lt_7', 'pending');

PRINT '--- PHASE 1: full shortage source query incl. open-request join ---';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;

SELECT COUNT(*) AS [shortage_rows]
FROM [dbo].[items] i
INNER JOIN (
  SELECT ids.[itemId] AS [itemId], SUM(ids.[netQty]) AS [netQty]
  FROM [dbo].[item_daily_sales] ids
  WHERE ids.[companyId] = @companyId
    AND ids.[branchId]  = @branchId
    AND ids.[salesDate] >= @from
    AND ids.[salesDate] <= @today
  GROUP BY ids.[itemId]
) s ON s.[itemId] = i.[id]
LEFT JOIN (
  SELECT b.[itemId] AS [itemId], SUM(b.[qtyOnHand]) AS [stockQty]
  FROM [dbo].[batches] b
  WHERE b.[companyId] = @companyId AND b.[branchId] = @branchId AND b.[qtyOnHand] > 0
  GROUP BY b.[itemId]
) b ON b.[itemId] = i.[id]
LEFT JOIN (
  SELECT ranked.[itemId], ranked.[inboundQty]
  FROM (
    SELECT rl.[itemId] AS [itemId],
           SUM(COALESCE(rl.[approvedQty], rl.[requestedQty]) * rl.[packFactor]) AS [inboundQty],
           ROW_NUMBER() OVER (PARTITION BY rl.[itemId] ORDER BY r.[submittedAt] DESC) AS [rn]
    FROM [dbo].[replenishment_request_lines] rl
    INNER JOIN [dbo].[replenishment_requests] r ON r.[id] = rl.[requestId]
    WHERE r.[companyId] = @companyId AND r.[branchId] = @branchId
      AND r.[status] IN ('submitted','approved','partially_approved','allocated','fulfilled')
    GROUP BY rl.[itemId], r.[submittedAt]
  ) ranked
  WHERE ranked.[rn] = 1
) openReq ON openReq.[itemId] = i.[id]
WHERE i.[isActive] = 1;

SET STATISTICS IO OFF;
SET STATISTICS TIME OFF;

-- Confirm the covering index is used (Seek, not Scan) for the after query.
SELECT
  i.[name] AS [index_name],
  ps.[used_page_count] AS [used_pages]
FROM [sys].[dm_db_partition_stats] ps
JOIN [sys].[indexes] i ON i.[object_id] = ps.[object_id] AND i.[index_id] = ps.[index_id]
WHERE ps.[object_id] = OBJECT_ID('dbo.item_daily_sales')
ORDER BY i.[index_id];

ROLLBACK;

SELECT 'rolled back - no benchmark rows persisted' AS [result],
       (SELECT COUNT(*) FROM [dbo].[item_daily_sales]) AS [item_daily_sales_rows];
