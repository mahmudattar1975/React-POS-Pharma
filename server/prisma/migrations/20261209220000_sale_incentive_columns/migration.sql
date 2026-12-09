-- Drift fix: dbo.sales was missing the incentive totals Prisma's Sale model writes
-- (totalIncentive / totalIncentiveClawedBack), so every sale-mirror insert failed with
-- "column does not exist" on databases created before Phase A. Nullable: historical rows keep NULL.

BEGIN TRY
BEGIN TRAN;

IF COL_LENGTH('dbo.sales', 'totalIncentive') IS NULL
BEGIN
    ALTER TABLE [dbo].[sales] ADD [totalIncentive] DECIMAL(12,3) NULL;
END;

IF COL_LENGTH('dbo.sales', 'totalIncentiveClawedBack') IS NULL
BEGIN
    ALTER TABLE [dbo].[sales] ADD [totalIncentiveClawedBack] DECIMAL(12,3) NULL;
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
