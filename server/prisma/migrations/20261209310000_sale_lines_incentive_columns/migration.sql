-- Drift fix (found during POS Sync Phase 6 live verification): SaleLine.incentiveType /
-- incentiveRate / incentiveAmount exist in schema.prisma (incentive Phase A snapshot fields)
-- but no migration ever added the columns to dbo.sale_lines. Any saleLine.update (e.g. the
-- return restock path) therefore fails with "column does not exist" and rolls back the return.
-- All three columns are nullable snapshots; existing rows keep NULL (= no incentive granted).

BEGIN TRY
BEGIN TRAN;

IF COL_LENGTH('dbo.sale_lines', 'incentiveType') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [incentiveType] NVARCHAR(100) NULL;

IF COL_LENGTH('dbo.sale_lines', 'incentiveRate') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [incentiveRate] DECIMAL(12,4) NULL;

IF COL_LENGTH('dbo.sale_lines', 'incentiveAmount') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [incentiveAmount] DECIMAL(12,3) NULL;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
