-- sale_lines.gtin: the GTIN of the sold pack, frozen at sale time from the POS GS1 scan.
-- Additive and nullable; existing rows keep NULL because the browser never sent unit identity to
-- SQL before this change and there is nothing in SQL to backfill it from.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'[dbo].[sale_lines]', N'gtin') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [gtin] NVARCHAR(14) NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
