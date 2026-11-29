-- Normalise every TEXT column whose name ends with No or Code (including barcode) to NVARCHAR(50)
-- in the main (PharmaDB / dotnet_pos.dbo.*) schema. Numeric ordinals (items.itemNo, branchNo,
-- BonusDiscountSetNo, LimitationSetNo) stay INT: they are identifiers used in joins and arithmetic,
-- not text codes. A preflight guard fails the whole migration if any stored value is longer than 50
-- characters, so no code is silently truncated. Dependent indexes/unique constraints are dropped
-- and recreated around the ALTER statements; their definitions come from the existing migrations.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

DECLARE @Targets TABLE ([TableName] SYSNAME NOT NULL, [ColumnName] SYSNAME NOT NULL);
INSERT INTO @Targets ([TableName], [ColumnName]) VALUES
    (N'sales', N'invoiceNo'),
    (N'sales', N'prescriptionWasfatyRefNo'),
    (N'sale_lines', N'batchNo'),
    (N'payments', N'insuranceApprovalCode'),
    (N'return_records', N'returnNo'),
    (N'return_records', N'originalInvoiceNo'),
    (N'branches', N'code'),
    (N'branches', N'glnNo'),
    (N'items', N'atcCode'),
    (N'items', N'barcode'),
    (N'ItemBarcodes', N'Barcode'),
    (N'batches', N'batchNo'),
    (N'receiving_backup_events', N'batchNo'),
    (N'incentive_records', N'invoiceNo');

DECLARE @table SYSNAME, @column SYSNAME, @sql NVARCHAR(MAX), @tooLong INT, @message NVARCHAR(2048);
DECLARE targetCursor CURSOR LOCAL FAST_FORWARD FOR
    SELECT [t].[TableName], [t].[ColumnName]
      FROM @Targets AS [t]
      JOIN INFORMATION_SCHEMA.[COLUMNS] AS [c]
        ON [c].[TABLE_SCHEMA] = N'dbo'
       AND [c].[TABLE_NAME] = [t].[TableName]
       AND [c].[COLUMN_NAME] = [t].[ColumnName]
     WHERE [c].[DATA_TYPE] IN (N'nvarchar', N'varchar', N'nchar', N'char')
       AND ([c].[CHARACTER_MAXIMUM_LENGTH] > 50 OR [c].[CHARACTER_MAXIMUM_LENGTH] = -1);

OPEN targetCursor;
FETCH NEXT FROM targetCursor INTO @table, @column;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'SELECT @bad = COUNT(*) FROM [dbo].' + QUOTENAME(@table)
             + N' WHERE DATALENGTH(' + QUOTENAME(@column) + N') > 100;';
    EXEC sp_executesql @sql, N'@bad INT OUTPUT', @bad = @tooLong OUTPUT;
    IF @tooLong > 0
    BEGIN
        SET @message = N'Cannot shrink ' + @table + N'.' + @column + N' to NVARCHAR(50): '
                     + CONVERT(NVARCHAR(20), @tooLong) + N' rows exceed 50 characters.';
        THROW 50010, @message, 1;
    END;
    FETCH NEXT FROM targetCursor INTO @table, @column;
END;
CLOSE targetCursor;
DEALLOCATE targetCursor;

-- Drop dependent unique constraints and indexes so SQL Server accepts the type change.
IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'sales_invoiceNo_key' AND [object_id] = OBJECT_ID(N'[dbo].[sales]'))
    ALTER TABLE [dbo].[sales] DROP CONSTRAINT [sales_invoiceNo_key];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'return_records_returnNo_key' AND [object_id] = OBJECT_ID(N'[dbo].[return_records]'))
    ALTER TABLE [dbo].[return_records] DROP CONSTRAINT [return_records_returnNo_key];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'branches_code_key' AND [object_id] = OBJECT_ID(N'[dbo].[branches]'))
    ALTER TABLE [dbo].[branches] DROP CONSTRAINT [branches_code_key];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'items_atcCode_idx' AND [object_id] = OBJECT_ID(N'[dbo].[items]'))
    DROP INDEX [items_atcCode_idx] ON [dbo].[items];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'items_barcode_key' AND [object_id] = OBJECT_ID(N'[dbo].[items]'))
    ALTER TABLE [dbo].[items] DROP CONSTRAINT [items_barcode_key];

IF OBJECT_ID(N'[dbo].[ItemBarcodes]', N'U') IS NOT NULL
   AND EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'ItemBarcodes_Barcode_key' AND [object_id] = OBJECT_ID(N'[dbo].[ItemBarcodes]'))
    ALTER TABLE [dbo].[ItemBarcodes] DROP CONSTRAINT [ItemBarcodes_Barcode_key];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'batches_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[batches]'))
    DROP INDEX [batches_branchId_itemId_batchNo_idx] ON [dbo].[batches];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'batches_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[batches]'))
    DROP INDEX [batches_companyId_branchId_itemId_batchNo_idx] ON [dbo].[batches];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'receiving_backup_events_branch_item_batch_idx' AND [object_id] = OBJECT_ID(N'[dbo].[receiving_backup_events]'))
    DROP INDEX [receiving_backup_events_branch_item_batch_idx] ON [dbo].[receiving_backup_events];

IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'receiving_backup_events_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[receiving_backup_events]'))
    DROP INDEX [receiving_backup_events_companyId_branchId_itemId_batchNo_idx] ON [dbo].[receiving_backup_events];

IF COL_LENGTH(N'[dbo].[sales]', N'invoiceNo') IS NOT NULL
    ALTER TABLE [dbo].[sales] ALTER COLUMN [invoiceNo] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[sales]', N'prescriptionWasfatyRefNo') IS NOT NULL
    ALTER TABLE [dbo].[sales] ALTER COLUMN [prescriptionWasfatyRefNo] NVARCHAR(50) NULL;
IF COL_LENGTH(N'[dbo].[sale_lines]', N'batchNo') IS NOT NULL
    ALTER TABLE [dbo].[sale_lines] ALTER COLUMN [batchNo] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[payments]', N'insuranceApprovalCode') IS NOT NULL
    ALTER TABLE [dbo].[payments] ALTER COLUMN [insuranceApprovalCode] NVARCHAR(50) NULL;
IF COL_LENGTH(N'[dbo].[return_records]', N'returnNo') IS NOT NULL
    ALTER TABLE [dbo].[return_records] ALTER COLUMN [returnNo] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[return_records]', N'originalInvoiceNo') IS NOT NULL
    ALTER TABLE [dbo].[return_records] ALTER COLUMN [originalInvoiceNo] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[branches]', N'code') IS NOT NULL
    ALTER TABLE [dbo].[branches] ALTER COLUMN [code] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[branches]', N'glnNo') IS NOT NULL
    ALTER TABLE [dbo].[branches] ALTER COLUMN [glnNo] NVARCHAR(50) NULL;
IF COL_LENGTH(N'[dbo].[items]', N'atcCode') IS NOT NULL
    ALTER TABLE [dbo].[items] ALTER COLUMN [atcCode] NVARCHAR(50) NULL;
IF COL_LENGTH(N'[dbo].[items]', N'barcode') IS NOT NULL
    ALTER TABLE [dbo].[items] ALTER COLUMN [barcode] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[ItemBarcodes]', N'Barcode') IS NOT NULL
    ALTER TABLE [dbo].[ItemBarcodes] ALTER COLUMN [Barcode] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[batches]', N'batchNo') IS NOT NULL
    ALTER TABLE [dbo].[batches] ALTER COLUMN [batchNo] NVARCHAR(50) NOT NULL;
IF COL_LENGTH(N'[dbo].[receiving_backup_events]', N'batchNo') IS NOT NULL
    ALTER TABLE [dbo].[receiving_backup_events] ALTER COLUMN [batchNo] NVARCHAR(50) NOT NULL;
-- incentive_records is not present in every environment; keep the rule idempotent.
IF COL_LENGTH(N'[dbo].[incentive_records]', N'invoiceNo') IS NOT NULL
    ALTER TABLE [dbo].[incentive_records] ALTER COLUMN [invoiceNo] NVARCHAR(50) NOT NULL;

-- Recreate the same indexes and unique constraints.
IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'sales_invoiceNo_key' AND [object_id] = OBJECT_ID(N'[dbo].[sales]'))
    ALTER TABLE [dbo].[sales] ADD CONSTRAINT [sales_invoiceNo_key] UNIQUE NONCLUSTERED ([invoiceNo] ASC);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'return_records_returnNo_key' AND [object_id] = OBJECT_ID(N'[dbo].[return_records]'))
    ALTER TABLE [dbo].[return_records] ADD CONSTRAINT [return_records_returnNo_key] UNIQUE NONCLUSTERED ([returnNo] ASC);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'branches_code_key' AND [object_id] = OBJECT_ID(N'[dbo].[branches]'))
    ALTER TABLE [dbo].[branches] ADD CONSTRAINT [branches_code_key] UNIQUE NONCLUSTERED ([code] ASC);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'items_atcCode_idx' AND [object_id] = OBJECT_ID(N'[dbo].[items]'))
    CREATE INDEX [items_atcCode_idx] ON [dbo].[items]([atcCode]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'items_barcode_key' AND [object_id] = OBJECT_ID(N'[dbo].[items]'))
    ALTER TABLE [dbo].[items] ADD CONSTRAINT [items_barcode_key] UNIQUE NONCLUSTERED ([barcode] ASC);

IF OBJECT_ID(N'[dbo].[ItemBarcodes]', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'ItemBarcodes_Barcode_key' AND [object_id] = OBJECT_ID(N'[dbo].[ItemBarcodes]'))
    ALTER TABLE [dbo].[ItemBarcodes] ADD CONSTRAINT [ItemBarcodes_Barcode_key] UNIQUE NONCLUSTERED ([Barcode] ASC);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'batches_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[batches]'))
    CREATE INDEX [batches_branchId_itemId_batchNo_idx] ON [dbo].[batches]([branchId], [itemId], [batchNo]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'batches_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[batches]'))
    CREATE INDEX [batches_companyId_branchId_itemId_batchNo_idx] ON [dbo].[batches]([companyId], [branchId], [itemId], [batchNo]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'receiving_backup_events_branch_item_batch_idx' AND [object_id] = OBJECT_ID(N'[dbo].[receiving_backup_events]'))
    CREATE INDEX [receiving_backup_events_branch_item_batch_idx] ON [dbo].[receiving_backup_events]([branchId], [itemId], [batchNo]);

IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'receiving_backup_events_companyId_branchId_itemId_batchNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[receiving_backup_events]'))
    CREATE INDEX [receiving_backup_events_companyId_branchId_itemId_batchNo_idx] ON [dbo].[receiving_backup_events]([companyId], [branchId], [itemId], [batchNo]);

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
