-- Add a stable text code column (ITM-001, ITM-002, ...) to dbo.items.
-- This file only ADDS the column. SQL Server binds permanent-table column references when the batch
-- is compiled, so the backfill/index that use [itemCode] live in the next migration. That keeps the
-- change safe to deploy with `prisma migrate deploy` (no GO batch separator is needed).
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'[dbo].[items]', N'itemCode') IS NULL
    ALTER TABLE [dbo].[items] ADD [itemCode] NVARCHAR(50) NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
