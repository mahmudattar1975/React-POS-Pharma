-- Phase 2/2 of the items.id conversion. Uses the [legacyId] and [itemId_new] columns created by the
-- previous migration, so every permanent-table reference is valid when SQL Server compiles the
-- batch. The new numeric [id] is added and populated through dynamic SQL because the outer batch
-- cannot bind a column that did not exist at compile time.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

-- If a legacyId column pre-existed the rename, copy the old string id across. Dynamic SQL keeps the
-- reference to [id] out of this batch's compile step on installs where it was already renamed away.
IF COL_LENGTH(N'[dbo].[items]', N'id') IS NOT NULL
    EXEC sp_executesql N'UPDATE [i] SET [legacyId] = [i].[id] FROM [dbo].[items] AS [i] WHERE [legacyId] IS NULL OR LEN([legacyId]) = 0;';

IF EXISTS (SELECT 1 FROM [dbo].[items] WHERE [legacyId] IS NULL OR LEN([legacyId]) = 0)
BEGIN
    THROW 50031, N'Cannot convert item ids: an item has no legacy id to preserve.', 1;
END;

IF EXISTS (SELECT 1 FROM [dbo].[items] GROUP BY [legacyId] HAVING COUNT(*) > 1)
BEGIN
    THROW 50032, N'Cannot convert item ids: duplicate legacy ids found.', 1;
END;

SELECT [legacyId], ROW_NUMBER() OVER (ORDER BY [legacyId]) AS [newId]
INTO #ItemIdMap FROM [dbo].[items];

-- Unmatched rows are a hard error: a stock or document line must never be detached from its item.
UPDATE [b] SET [itemId_new] = [m].[newId]
FROM [dbo].[batches] AS [b] JOIN #ItemIdMap AS [m] ON [m].[legacyId] = [b].[itemId];
IF EXISTS (SELECT 1 FROM [dbo].[batches] WHERE [itemId_new] IS NULL)
    THROW 50033, N'Cannot convert item ids: a batch points at an unknown item.', 1;

IF OBJECT_ID(N'[dbo].[ItemBarcodes]', N'U') IS NOT NULL
BEGIN
    UPDATE [b] SET [ItemId_new] = [m].[newId]
    FROM [dbo].[ItemBarcodes] AS [b] JOIN #ItemIdMap AS [m] ON [m].[legacyId] = [b].[ItemId];
    IF EXISTS (SELECT 1 FROM [dbo].[ItemBarcodes] WHERE [ItemId_new] IS NULL)
        THROW 50034, N'Cannot convert item ids: an alias barcode points at an unknown item.', 1;
END;

UPDATE [o] SET [itemId_new] = [m].[newId]
FROM [dbo].[offers] AS [o] JOIN #ItemIdMap AS [m] ON [m].[legacyId] = [o].[itemId];
IF EXISTS (SELECT 1 FROM [dbo].[offers] WHERE [itemId_new] IS NULL)
    THROW 50035, N'Cannot convert item ids: an offer points at an unknown item.', 1;

UPDATE [s] SET [itemId_new] = [m].[newId]
FROM [dbo].[sale_lines] AS [s] JOIN #ItemIdMap AS [m] ON [m].[legacyId] = [s].[itemId];
IF EXISTS (SELECT 1 FROM [dbo].[sale_lines] WHERE [itemId_new] IS NULL)
    THROW 50036, N'Cannot convert item ids: a sale line points at an unknown item.', 1;

UPDATE [r] SET [itemId_new] = [m].[newId]
FROM [dbo].[receiving_backup_events] AS [r] JOIN #ItemIdMap AS [m] ON [m].[legacyId] = [r].[itemId];
IF EXISTS (SELECT 1 FROM [dbo].[receiving_backup_events] WHERE [itemId_new] IS NULL)
    THROW 50037, N'Cannot convert item ids: a receiving event points at an unknown item.', 1;

IF OBJECT_ID(N'[dbo].[incentive_items]', N'U') IS NOT NULL AND COL_LENGTH(N'[dbo].[incentive_items]', N'itemId_new') IS NOT NULL
BEGIN
    UPDATE [n] SET [itemId_new] = [m].[newId]
    FROM [dbo].[incentive_items] AS [n] JOIN #ItemIdMap AS [m] ON [m].[legacyId] = [n].[itemId];
    IF EXISTS (SELECT 1 FROM [dbo].[incentive_items] WHERE [itemId_new] IS NULL)
        THROW 50039, N'Cannot convert item ids: an incentive rule points at an unknown item.', 1;
END;

-- Replace each old child column with the numeric one.
ALTER TABLE [dbo].[batches] DROP COLUMN [itemId];
EXEC sp_rename N'dbo.batches.itemId_new', N'itemId', N'COLUMN';
ALTER TABLE [dbo].[batches] ALTER COLUMN [itemId] DECIMAL(8,0) NOT NULL;

IF OBJECT_ID(N'[dbo].[ItemBarcodes]', N'U') IS NOT NULL
BEGIN
    ALTER TABLE [dbo].[ItemBarcodes] DROP COLUMN [ItemId];
    EXEC sp_rename N'dbo.ItemBarcodes.ItemId_new', N'ItemId', N'COLUMN';
    ALTER TABLE [dbo].[ItemBarcodes] ALTER COLUMN [ItemId] DECIMAL(8,0) NOT NULL;
END;

ALTER TABLE [dbo].[offers] DROP COLUMN [itemId];
EXEC sp_rename N'dbo.offers.itemId_new', N'itemId', N'COLUMN';
ALTER TABLE [dbo].[offers] ALTER COLUMN [itemId] DECIMAL(8,0) NOT NULL;

ALTER TABLE [dbo].[sale_lines] DROP COLUMN [itemId];
EXEC sp_rename N'dbo.sale_lines.itemId_new', N'itemId', N'COLUMN';
ALTER TABLE [dbo].[sale_lines] ALTER COLUMN [itemId] DECIMAL(8,0) NOT NULL;

ALTER TABLE [dbo].[receiving_backup_events] DROP COLUMN [itemId];
EXEC sp_rename N'dbo.receiving_backup_events.itemId_new', N'itemId', N'COLUMN';
ALTER TABLE [dbo].[receiving_backup_events] ALTER COLUMN [itemId] DECIMAL(8,0) NOT NULL;

IF OBJECT_ID(N'[dbo].[incentive_items]', N'U') IS NOT NULL AND COL_LENGTH(N'[dbo].[incentive_items]', N'itemId_new') IS NOT NULL
BEGIN
    ALTER TABLE [dbo].[incentive_items] DROP COLUMN [itemId];
    EXEC sp_rename N'dbo.incentive_items.itemId_new', N'itemId', N'COLUMN';
    ALTER TABLE [dbo].[incentive_items] ALTER COLUMN [itemId] DECIMAL(8,0) NOT NULL;
END;

-- The primary key currently sits on the renamed string key; release it before adding the row number.
IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'items_pkey' AND [object_id] = OBJECT_ID(N'[dbo].[items]'))
    ALTER TABLE [dbo].[items] DROP CONSTRAINT [items_pkey];

-- Drop the old string id only when a pre-existing legacyId made the rename unnecessary.
IF COL_LENGTH(N'[dbo].[items]', N'id') IS NOT NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[items] DROP COLUMN [id];';

-- Add the numeric key first; the UPDATE that fills it is a separate dynamic batch so SQL Server can
-- bind [id] when that batch is compiled.
EXEC sp_executesql N'ALTER TABLE [dbo].[items] ADD [id] DECIMAL(8,0) NOT NULL CONSTRAINT [DF_items_id] DEFAULT (0);';

EXEC sp_executesql N'
UPDATE [i] SET [id] = [m].[newId]
FROM [dbo].[items] AS [i] JOIN #ItemIdMap AS [m] ON [m].[legacyId] = [i].[legacyId];

IF EXISTS (SELECT 1 FROM [dbo].[items] WHERE [id] = 0)
BEGIN
    THROW 50038, N''Cannot convert item ids: a row number was not assigned.'', 1;
END;

ALTER TABLE [dbo].[items] ADD CONSTRAINT [items_pkey] PRIMARY KEY CLUSTERED ([id]);

IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N''items_legacyId_key'' AND [object_id] = OBJECT_ID(N''[dbo].[items]'')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [items_legacyId_key] ON [dbo].[items]([legacyId]);
END;

ALTER TABLE [dbo].[batches] ADD CONSTRAINT [batches_itemId_fkey]
    FOREIGN KEY ([itemId]) REFERENCES [dbo].[items]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE [dbo].[offers] ADD CONSTRAINT [offers_itemId_fkey]
    FOREIGN KEY ([itemId]) REFERENCES [dbo].[items]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

IF OBJECT_ID(N''[dbo].[ItemBarcodes]'', N''U'') IS NOT NULL
BEGIN
    ALTER TABLE [dbo].[ItemBarcodes] ADD CONSTRAINT [ItemBarcodes_ItemId_fkey]
        FOREIGN KEY ([ItemId]) REFERENCES [dbo].[items]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
    CREATE NONCLUSTERED INDEX [ItemBarcodes_ItemId_idx] ON [dbo].[ItemBarcodes]([ItemId] ASC);
END;

IF OBJECT_ID(N''[dbo].[incentive_items]'', N''U'') IS NOT NULL
BEGIN
    ALTER TABLE [dbo].[incentive_items] ADD CONSTRAINT [incentive_items_itemId_fkey]
        FOREIGN KEY ([itemId]) REFERENCES [dbo].[items]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
END;

CREATE NONCLUSTERED INDEX [batches_branchId_itemId_batchNo_idx]
    ON [dbo].[batches]([branchId], [itemId], [batchNo]);
CREATE NONCLUSTERED INDEX [batches_companyId_branchId_itemId_batchNo_idx]
    ON [dbo].[batches]([companyId], [branchId], [itemId], [batchNo]);
CREATE NONCLUSTERED INDEX [receiving_backup_events_branch_item_batch_idx]
    ON [dbo].[receiving_backup_events]([branchId], [itemId], [batchNo]);
CREATE NONCLUSTERED INDEX [receiving_backup_events_companyId_branchId_itemId_batchNo_idx]
    ON [dbo].[receiving_backup_events]([companyId], [branchId], [itemId], [batchNo]);
';

-- Recreate the vendor/manufacturer sync trigger after the key type change. The original definition
-- is preserved verbatim; it still joins INSERTED.[id] to dbo.items.[id], now a DECIMAL row number.
IF OBJECT_ID(N'dbo.items_sync_master_keys', N'TR') IS NOT NULL
    DROP TRIGGER [dbo].[items_sync_master_keys];

-- CREATE TRIGGER must be the first statement in its batch, so give it its own dynamic batch.
EXEC sp_executesql N'
CREATE TRIGGER [dbo].[items_sync_master_keys] ON [dbo].[items]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF TRIGGER_NESTLEVEL() > 1 RETURN;

    UPDATE i
       SET [vendorId] = v.[VendorID]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[CustVendor] AS v ON v.[VendorNo] = LTRIM(RTRIM(ins.[vendorNo]))
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[vendorNo]))), 0) > 0
       AND (i.[vendorId] IS NULL OR i.[vendorId] <> v.[VendorID]);

    UPDATE i
       SET [vendorId] = NULL
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[vendorNo]))), 0) > 0
       AND i.[vendorId] IS NOT NULL
       AND NOT EXISTS (
            SELECT 1 FROM [dbo].[CustVendor] AS v
             WHERE v.[VendorNo] = LTRIM(RTRIM(ins.[vendorNo])) AND v.[VendorID] = i.[vendorId]
       );

    UPDATE i
       SET [vendorNo] = v.[VendorNo]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[CustVendor] AS v ON v.[VendorID] = ins.[vendorId]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[vendorNo]))), 0) = 0
       AND (i.[vendorNo] IS NULL OR i.[vendorNo] <> v.[VendorNo]);

    UPDATE i
       SET [vendorNo] = LTRIM(RTRIM(i.[vendorNo]))
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE i.[vendorNo] IS NOT NULL AND i.[vendorNo] <> LTRIM(RTRIM(i.[vendorNo]));

    UPDATE i
       SET [manufacturerId] = m.[ManufacturerID]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[Manufacturers] AS m
        ON m.[CompanyNo] = LTRIM(RTRIM(ins.[manufacturerNo]))
        OR EXISTS (
            SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS ml
            WHERE ml.[ManufacturerID] = m.[ManufacturerID]
              AND ml.[LegacyCode] = LTRIM(RTRIM(ins.[manufacturerNo]))
        )
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[manufacturerNo]))), 0) > 0
       AND (i.[manufacturerId] IS NULL OR i.[manufacturerId] <> m.[ManufacturerID]);

    UPDATE i
       SET [manufacturerId] = NULL
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[manufacturerNo]))), 0) > 0
       AND i.[manufacturerId] IS NOT NULL
       AND NOT EXISTS (
            SELECT 1 FROM [dbo].[Manufacturers] AS m
             WHERE m.[ManufacturerID] = i.[manufacturerId]
               AND (
                    m.[CompanyNo] = LTRIM(RTRIM(ins.[manufacturerNo]))
                    OR EXISTS (
                        SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS ml
                          WHERE ml.[ManufacturerID] = m.[ManufacturerID]
                            AND ml.[LegacyCode] = LTRIM(RTRIM(ins.[manufacturerNo]))
                    )
               )
       );

    UPDATE i
       SET [manufacturerNo] = m.[CompanyNo]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[Manufacturers] AS m ON m.[ManufacturerID] = ins.[manufacturerId]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[manufacturerNo]))), 0) = 0
       AND (i.[manufacturerNo] IS NULL OR i.[manufacturerNo] <> m.[CompanyNo]);

    UPDATE i
       SET [manufacturerNo] = LTRIM(RTRIM(i.[manufacturerNo]))
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE i.[manufacturerNo] IS NOT NULL
       AND i.[manufacturerNo] <> LTRIM(RTRIM(i.[manufacturerNo]));
END;
';

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
