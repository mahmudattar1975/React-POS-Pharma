SET PARSEONLY ON;
-- SEC-07 tenant/company scope. Single company (cc-co-001), four branches. Existing rows are
-- backfilled by the column defaults; no business data is changed. The pre-existing branch indexes
-- are deliberately retained so older branch-only queries keep their Index Seek path.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'[dbo].[branches]', N'companyId') IS NULL
    ALTER TABLE [dbo].[branches] ADD [companyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_branches_companyId] DEFAULT N'cc-co-001';

IF COL_LENGTH(N'[dbo].[sales]', N'companyId') IS NULL
    ALTER TABLE [dbo].[sales] ADD [companyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_sales_companyId] DEFAULT N'cc-co-001';

IF COL_LENGTH(N'[dbo].[return_records]', N'companyId') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [companyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_return_records_companyId] DEFAULT N'cc-co-001';

IF COL_LENGTH(N'[dbo].[batches]', N'companyId') IS NULL
    ALTER TABLE [dbo].[batches] ADD [companyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_batches_companyId] DEFAULT N'cc-co-001';

IF COL_LENGTH(N'[dbo].[receiving_backup_events]', N'companyId') IS NULL
    ALTER TABLE [dbo].[receiving_backup_events] ADD [companyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_receiving_backup_events_companyId] DEFAULT N'cc-co-001';

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'branches_companyId_idx' AND [object_id] = OBJECT_ID(N'[dbo].[branches]'))
    CREATE INDEX [branches_companyId_idx] ON [dbo].[branches]([companyId]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'sales_companyId_branchId_idx' AND [object_id] = OBJECT_ID(N'[dbo].[sales]'))
    CREATE INDEX [sales_companyId_branchId_idx] ON [dbo].[sales]([companyId], [branchId]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'return_records_companyId_branchId_idx' AND [object_id] = OBJECT_ID(N'[dbo].[return_records]'))
    CREATE INDEX [return_records_companyId_branchId_idx] ON [dbo].[return_records]([companyId], [branchId]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'batches_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[batches]'))
    CREATE INDEX [batches_companyId_branchId_itemId_batchNo_idx]
        ON [dbo].[batches]([companyId], [branchId], [itemId], [batchNo]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'receiving_backup_events_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[receiving_backup_events]'))
    CREATE INDEX [receiving_backup_events_companyId_branchId_itemId_batchNo_idx]
        ON [dbo].[receiving_backup_events]([companyId], [branchId], [itemId], [batchNo]);

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;

