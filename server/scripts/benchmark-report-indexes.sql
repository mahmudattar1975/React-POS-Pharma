-- Phase 5.2 benchmark: logical reads before/after the report indexes.
--
-- The live tables are nearly empty (sales/returns/purchases are mirrored in the background from
-- the browser), so measuring the real tables would only show "0 reads" and prove nothing. This
-- script loads a realistic synthetic workload INSIDE A TRANSACTION, measures the central report
-- queries, then creates the new indexes in the same transaction and measures again, then rolls
-- everything back. Nothing persists: no rows, no indexes.
--
-- Two shapes are measured because they reach different plans:
--   A. head-office view: all branches, one year  -> aggregate over many rows
--   B. terminal/tenant view: one branch, one month -> narrow range (non-admin is always scoped)
--
-- Run before the migration is applied, so the "before" side is the true current schema:
--   sqlcmd -S Mahmoud-PC -d dotnet_pos -E -f 65001 -i server\scripts\benchmark-report-indexes.sql
SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRANSACTION;

-- 40,000 sales spread over the five real branches and 24 months.
;WITH n AS (
  SELECT TOP (40000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS rn
  FROM sys.all_objects a CROSS JOIN sys.all_objects b
)
INSERT INTO [sales] (
  [id], [invoiceNo], [branchId], [companyId], [invoiceType], [date], [createdAt],
  [subtotalExclVat], [totalDiscount], [totalVatAmount], [totalInclVat],
  [zatcaQrBase64], [zatcaStatus], [status], [cashierName]
)
SELECT
  CONCAT('bench-sale-', rn),
  CONCAT('BENCH-SIM-', RIGHT('000000' + CAST(rn AS varchar(10)), 6)),
  CHOOSE(1 + (rn % 5), 'cc-br-001', 'cc-br-002', 'cc-br-003', 'cc-br-004', 'br-ph001'),
  'cc-co-001',
  'simplified',
  DATEADD(day, -(rn % 730), CAST('2026-12-01' AS date)),
  SYSUTCDATETIME(),
  100, 0, 15, 115,
  '', 'mock', 'completed', 'Benchmark'
FROM n;

-- 8,000 returns against spread-out sales.
;WITH n AS (
  SELECT TOP (8000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS rn
  FROM sys.all_objects a CROSS JOIN sys.all_objects b
)
INSERT INTO [return_records] (
  [id], [returnNo], [branchId], [companyId], [date], [originalInvoiceId],
  [originalInvoiceNo], [totalRefund], [reason]
)
SELECT
  CONCAT('bench-return-', rn),
  CONCAT('BENCH-RET-', RIGHT('000000' + CAST(rn AS varchar(10)), 6)),
  CHOOSE(1 + (rn % 5), 'cc-br-001', 'cc-br-002', 'cc-br-003', 'cc-br-004', 'br-ph001'),
  'cc-co-001',
  DATEADD(day, -(rn % 730), CAST('2026-12-01' AS date)),
  CONCAT('bench-sale-', rn),
  CONCAT('BENCH-SIM-', RIGHT('000000' + CAST(rn AS varchar(10)), 6)),
  50, 'benchmark'
FROM n;

-- 20,000 purchase invoices.
;WITH n AS (
  SELECT TOP (20000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS rn
  FROM sys.all_objects a CROSS JOIN sys.all_objects b
)
INSERT INTO [purchase_invoices] (
  [id], [invoiceNo], [branchId], [companyId], [vendorNameEn], [vendorNameAr],
  [vendorInvoiceNo], [isReturn], [date], [subtotalExclVat], [totalDiscount],
  [totalBonusValue], [netExclVat], [totalVatAmount], [totalInclVat], [createdAt], [updatedAt]
)
SELECT
  CONCAT('bench-pur-', rn),
  CONCAT('BENCH-PUR-', RIGHT('000000' + CAST(rn AS varchar(10)), 6)),
  CHOOSE(1 + (rn % 5), 'cc-br-001', 'cc-br-002', 'cc-br-003', 'cc-br-004', 'br-ph001'),
  'cc-co-001',
  'Benchmark Vendor', 'مورد قياس',
  CONCAT('V-', rn),
  0,
  DATEADD(day, -(rn % 730), CAST('2026-12-01' AS date)),
  100, 0, 0, 100, 15, 115, SYSUTCDATETIME(), SYSUTCDATETIME()
FROM n;

PRINT '=== BEFORE indexes · A: all branches, one year (sales) ===';
SET STATISTICS IO ON;
SELECT [branchId], COUNT(*) AS [documents], SUM([totalInclVat]) AS [gross]
FROM [sales]
WHERE [companyId] = 'cc-co-001' AND [date] >= '2026-01-01' AND [date] < '2027-01-01'
GROUP BY [branchId] OPTION (RECOMPILE);
SET STATISTICS IO OFF;

PRINT '=== BEFORE indexes · B: one branch, one month (sales) ===';
SET STATISTICS IO ON;
SELECT COUNT(*) AS [documents], SUM([totalInclVat]) AS [gross]
FROM [sales]
WHERE [companyId] = 'cc-co-001' AND [branchId] = 'cc-br-002'
  AND [date] >= '2026-03-01' AND [date] < '2026-04-01' OPTION (RECOMPILE);
SET STATISTICS IO OFF;

PRINT '=== BEFORE indexes · A: all branches, one year (returns) ===';
SET STATISTICS IO ON;
SELECT [branchId], COUNT(*) AS [documents], SUM([totalRefund]) AS [refund]
FROM [return_records]
WHERE [companyId] = 'cc-co-001' AND [date] >= '2026-01-01' AND [date] < '2027-01-01'
GROUP BY [branchId] OPTION (RECOMPILE);
SET STATISTICS IO OFF;

PRINT '=== BEFORE indexes · A: all branches, one year (purchases) ===';
SET STATISTICS IO ON;
SELECT [branchId], COUNT(*) AS [documents], SUM([totalInclVat]) AS [gross]
FROM [purchase_invoices]
WHERE [companyId] = 'cc-co-001' AND [date] >= '2026-01-01' AND [date] < '2027-01-01'
GROUP BY [branchId] OPTION (RECOMPILE);
SET STATISTICS IO OFF;

-- Apply the Phase 5.2 index shape inside the transaction (rolled back with the data).
DROP INDEX [sales_companyId_branchId_idx] ON [sales];
CREATE INDEX [sales_companyId_branchId_date_idx] ON [sales] ([companyId], [branchId], [date]) INCLUDE ([totalInclVat], [totalVatAmount], [totalDiscount]);
DROP INDEX [return_records_companyId_branchId_idx] ON [return_records];
CREATE INDEX [return_records_companyId_branchId_date_idx] ON [return_records] ([companyId], [branchId], [date]) INCLUDE ([totalRefund]);
DROP INDEX [purchase_invoices_companyId_branchId_idx] ON [purchase_invoices];
CREATE INDEX [purchase_invoices_companyId_branchId_date_idx] ON [purchase_invoices] ([companyId], [branchId], [date]) INCLUDE ([totalInclVat], [totalVatAmount], [isReturn]);

PRINT '=== AFTER indexes · A: all branches, one year (sales) ===';
SET STATISTICS IO ON;
SELECT [branchId], COUNT(*) AS [documents], SUM([totalInclVat]) AS [gross]
FROM [sales]
WHERE [companyId] = 'cc-co-001' AND [date] >= '2026-01-01' AND [date] < '2027-01-01'
GROUP BY [branchId] OPTION (RECOMPILE);
SET STATISTICS IO OFF;

PRINT '=== AFTER indexes · B: one branch, one month (sales) ===';
SET STATISTICS IO ON;
SELECT COUNT(*) AS [documents], SUM([totalInclVat]) AS [gross]
FROM [sales]
WHERE [companyId] = 'cc-co-001' AND [branchId] = 'cc-br-002'
  AND [date] >= '2026-03-01' AND [date] < '2026-04-01' OPTION (RECOMPILE);
SET STATISTICS IO OFF;

PRINT '=== AFTER indexes · A: all branches, one year (returns) ===';
SET STATISTICS IO ON;
SELECT [branchId], COUNT(*) AS [documents], SUM([totalRefund]) AS [refund]
FROM [return_records]
WHERE [companyId] = 'cc-co-001' AND [date] >= '2026-01-01' AND [date] < '2027-01-01'
GROUP BY [branchId] OPTION (RECOMPILE);
SET STATISTICS IO OFF;

PRINT '=== AFTER indexes · A: all branches, one year (purchases) ===';
SET STATISTICS IO ON;
SELECT [branchId], COUNT(*) AS [documents], SUM([totalInclVat]) AS [gross]
FROM [purchase_invoices]
WHERE [companyId] = 'cc-co-001' AND [date] >= '2026-01-01' AND [date] < '2027-01-01'
GROUP BY [branchId] OPTION (RECOMPILE);
SET STATISTICS IO OFF;

-- Never persist benchmark rows or indexes.
ROLLBACK TRANSACTION;
PRINT 'Benchmark transaction rolled back: no rows or indexes were kept.';
