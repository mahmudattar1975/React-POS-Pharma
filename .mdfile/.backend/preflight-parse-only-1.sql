SET PARSEONLY ON;
-- SEC-07 staging preflight: external dotnet_pos database. READ ONLY.
-- Run against STAGING dotnet_pos only, BEFORE applying the staged DDL.
-- Example: sqlcmd -E -S <staging-server> -d dotnet_pos -b -i .mdfile\SEC07-Staging-Preflight-DotnetPos.sql
-- Do not paste connection strings, passwords or secret values into chat.

SET NOCOUNT ON;

-- 1. New tenant columns should be absent before DDL. dbo.item stays global by owner decision.
SELECT
    e.table_name,
    CASE WHEN c.name IS NULL THEN N'absent' ELSE N'present' END AS CompanyId,
    CASE WHEN b.name IS NULL THEN N'absent' ELSE N'present' END AS BranchId
FROM (VALUES
    (N'cashier'),
    (N'commission_item'),
    (N'pos'),
    (N'pos_item')
) AS e(table_name)
OUTER APPLY (
    SELECT TOP (1) c.name
    FROM sys.columns c
    WHERE c.object_id = OBJECT_ID(N'dbo.' + e.table_name)
      AND c.name = N'CompanyId'
) AS c
OUTER APPLY (
    SELECT TOP (1) b.name
    FROM sys.columns b
    WHERE b.object_id = OBJECT_ID(N'dbo.' + e.table_name)
      AND b.name = N'BranchId'
) AS b
ORDER BY e.table_name;

-- 2. Confirm the deliberately global catalogue table exists.
SELECT
    CASE WHEN OBJECT_ID(N'dbo.item') IS NULL THEN N'absent' ELSE N'present' END AS item_table;

-- 3. Look for an authoritative branch/store master before creating dbo.company_branch.
SELECT name AS candidate_branch_or_store_table
FROM sys.tables
WHERE schema_id = SCHEMA_ID(N'dbo')
  AND (name LIKE N'%branch%' OR name LIKE N'%store%' OR name IN (N'company', N'company_branch'))
ORDER BY name;

-- 4. Row counts for context (counts only, no business rows).
SELECT 'cashier' AS table_name, COUNT(*) AS row_count FROM dbo.cashier
UNION ALL SELECT 'item', COUNT(*) FROM dbo.item
UNION ALL SELECT 'commission_item', COUNT(*) FROM dbo.commission_item
UNION ALL SELECT 'pos', COUNT(*) FROM dbo.pos
UNION ALL SELECT 'pos_item', COUNT(*) FROM dbo.pos_item;

-- 5. Duplicate groups that block UNIQUE constraints. Do not delete or rewrite rows to fix these.
SELECT 'cashier.Username' AS duplicate_check,
       COUNT(*) AS duplicate_group_count
FROM (
    SELECT Username
    FROM dbo.cashier
    WHERE Username IS NOT NULL
    GROUP BY Username
    HAVING COUNT(*) > 1
) AS d
UNION ALL
SELECT 'commission_item.ItemId', COUNT(*)
FROM (
    SELECT ItemId
    FROM dbo.commission_item
    GROUP BY ItemId
    HAVING COUNT(*) > 1
) AS d
UNION ALL
SELECT 'pos.InvoiceNo', COUNT(*)
FROM (
    SELECT InvoiceNo
    FROM dbo.pos
    WHERE InvoiceNo IS NOT NULL
    GROUP BY InvoiceNo
    HAVING COUNT(*) > 1
) AS d
UNION ALL
SELECT 'pos_item(PosId,ItemId)', COUNT(*)
FROM (
    SELECT PosId, ItemId
    FROM dbo.pos_item
    GROUP BY PosId, ItemId
    HAVING COUNT(*) > 1
) AS d;

