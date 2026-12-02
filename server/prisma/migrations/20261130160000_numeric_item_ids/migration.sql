-- Phase 1/2 of the items.id conversion: preserve the old string key, drop the constraints that pin
-- NVARCHAR child ids, and add the numeric staging columns. This file deliberately does NOT read any
-- of the new columns: SQL Server binds permanent-table references when the batch is compiled, so
-- the conversion that uses [legacyId]/[itemId_new] runs in the next migration.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

-- The trigger joins INSERTED.[id] to dbo.items.[id]. Dropping it here and recreating it after the
-- numeric key exists avoids a module left pointing at a renamed column.
IF OBJECT_ID(N'dbo.items_sync_master_keys', N'TR') IS NOT NULL
    DROP TRIGGER [dbo].[items_sync_master_keys];

-- 1. Preserve the old identity. Renaming keeps its value and every FK row that still points at it
--    readable while the mapping is built. If a legacyId column already exists, leave the old id in
--    place; the next migration copies it across.
IF COL_LENGTH(N'[dbo].[items]', N'legacyId') IS NULL
    EXEC sp_rename N'dbo.items.id', N'legacyId', N'COLUMN';

-- 2. Drop the FKs and indexes that pin the old NVARCHAR itemId columns.
IF EXISTS (SELECT 1 FROM [sys].[foreign_keys] WHERE [name] = N'batches_itemId_fkey' AND [parent_object_id] = OBJECT_ID(N'[dbo].[batches]'))
    ALTER TABLE [dbo].[batches] DROP CONSTRAINT [batches_itemId_fkey];
IF EXISTS (SELECT 1 FROM [sys].[foreign_keys] WHERE [name] = N'ItemBarcodes_ItemId_fkey' AND [parent_object_id] = OBJECT_ID(N'[dbo].[ItemBarcodes]'))
    ALTER TABLE [dbo].[ItemBarcodes] DROP CONSTRAINT [ItemBarcodes_ItemId_fkey];
IF EXISTS (SELECT 1 FROM [sys].[foreign_keys] WHERE [name] = N'offers_itemId_fkey' AND [parent_object_id] = OBJECT_ID(N'[dbo].[offers]'))
    ALTER TABLE [dbo].[offers] DROP CONSTRAINT [offers_itemId_fkey];
IF EXISTS (SELECT 1 FROM [sys].[foreign_keys] WHERE [name] = N'incentive_items_itemId_fkey' AND [parent_object_id] = OBJECT_ID(N'[dbo].[incentive_items]'))
    ALTER TABLE [dbo].[incentive_items] DROP CONSTRAINT [incentive_items_itemId_fkey];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'ItemBarcodes_ItemId_idx' AND [object_id] = OBJECT_ID(N'[dbo].[ItemBarcodes]'))
    DROP INDEX [ItemBarcodes_ItemId_idx] ON [dbo].[ItemBarcodes];
IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'batches_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[batches]'))
    DROP INDEX [batches_branchId_itemId_batchNo_idx] ON [dbo].[batches];
IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'batches_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[batches]'))
    DROP INDEX [batches_companyId_branchId_itemId_batchNo_idx] ON [dbo].[batches];
IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'receiving_backup_events_branch_item_batch_idx' AND [object_id] = OBJECT_ID(N'[dbo].[receiving_backup_events]'))
    DROP INDEX [receiving_backup_events_branch_item_batch_idx] ON [dbo].[receiving_backup_events];
IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'receiving_backup_events_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[receiving_backup_events]'))
    DROP INDEX [receiving_backup_events_companyId_branchId_itemId_batchNo_idx] ON [dbo].[receiving_backup_events];

-- 3. Add numeric staging columns only. Reading them is deferred to the next migration.
IF COL_LENGTH(N'[dbo].[batches]', N'itemId_new') IS NULL
    ALTER TABLE [dbo].[batches] ADD [itemId_new] DECIMAL(8,0) NULL;
IF OBJECT_ID(N'[dbo].[ItemBarcodes]', N'U') IS NOT NULL AND COL_LENGTH(N'[dbo].[ItemBarcodes]', N'ItemId_new') IS NULL
    ALTER TABLE [dbo].[ItemBarcodes] ADD [ItemId_new] DECIMAL(8,0) NULL;
IF COL_LENGTH(N'[dbo].[offers]', N'itemId_new') IS NULL
    ALTER TABLE [dbo].[offers] ADD [itemId_new] DECIMAL(8,0) NULL;
IF COL_LENGTH(N'[dbo].[sale_lines]', N'itemId_new') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [itemId_new] DECIMAL(8,0) NULL;
IF COL_LENGTH(N'[dbo].[receiving_backup_events]', N'itemId_new') IS NULL
    ALTER TABLE [dbo].[receiving_backup_events] ADD [itemId_new] DECIMAL(8,0) NULL;
IF OBJECT_ID(N'[dbo].[incentive_items]', N'U') IS NOT NULL AND COL_LENGTH(N'[dbo].[incentive_items]', N'itemId') IS NOT NULL
   AND COL_LENGTH(N'[dbo].[incentive_items]', N'itemId_new') IS NULL
    ALTER TABLE [dbo].[incentive_items] ADD [itemId_new] DECIMAL(8,0) NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
