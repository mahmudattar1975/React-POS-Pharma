SET PARSEONLY ON;
-- SEC-07 staging preflight: PharmaDB. READ ONLY. No DDL, no DML, no business rows printed.
-- Run against the STAGING PharmaDB only, before any migration.
-- Example: sqlcmd -E -S <staging-server> -d <staging-pharmadb-name> -b -i .mdfile\SEC07-Staging-Preflight-PharmaDB.sql
-- Do not paste connection strings, passwords or secret values into chat.

SET NOCOUNT ON;

-- 1. Expected companyId column presence.
SELECT
    e.table_name,
    CASE WHEN c.name IS NULL THEN N'absent' ELSE N'present' END AS companyId_column
FROM (VALUES
    (N'branches'),
    (N'sales'),
    (N'return_records'),
    (N'batches'),
    (N'receiving_backup_events')
) AS e(table_name)
OUTER APPLY (
    SELECT TOP (1) c.name
    FROM sys.columns c
    WHERE c.object_id = OBJECT_ID(N'dbo.' + e.table_name)
      AND c.name = N'companyId'
) AS c
ORDER BY e.table_name;

-- 2. Expected composite index presence.
SELECT
    e.table_name,
    e.index_name,
    CASE WHEN i.name IS NULL THEN N'absent' ELSE N'present' END AS index_status
FROM (VALUES
    (N'branches',                 N'branches_companyId_idx'),
    (N'sales',                    N'sales_companyId_branchId_idx'),
    (N'return_records',           N'return_records_companyId_branchId_idx'),
    (N'batches',                  N'batches_companyId_branchId_itemId_batchNo_idx'),
    (N'receiving_backup_events',  N'receiving_backup_events_companyId_branchId_itemId_batchNo_idx')
) AS e(table_name, index_name)
OUTER APPLY (
    SELECT TOP (1) i.name
    FROM sys.indexes i
    WHERE i.object_id = OBJECT_ID(N'dbo.' + e.table_name)
      AND i.name = e.index_name
) AS i
ORDER BY e.table_name, e.index_name;

