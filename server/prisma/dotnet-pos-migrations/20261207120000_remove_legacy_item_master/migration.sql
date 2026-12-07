-- External dotnet_pos database: remove dbo.item and key the commission ledger by barcode.
-- DESIGN / STAGED ONLY: this file has NOT been applied to any database.
--
-- This is the reviewed, idempotent equivalent of dotnet-pos's EF migration
-- Migrations/20261207111413_RemoveLegacyItemMaster. Apply EITHER the EF migration OR this script,
-- never both (EF tracks its own __EFMigrationsHistory).
--
-- Why: dbo.items (owned by the React app) is the only item master. The .NET POS used a second
-- minimal table, dbo.item, solely to give CommissionItem/PosItem an ItemId to join on. Barcode is
-- already the stable key both sides agree on, and the databases may be separate, so commissions
-- now snapshot Barcode (and CommissionItem also snapshots ItemName).
--
-- Safety: every existing pos_item/commission_item row is backfilled from dbo.item.Code first; the
-- script THROWs and rolls back before dropping anything if a blank/NULL barcode remains. No ledger
-- row is deleted and no rate/history is recalculated.

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

BEGIN TRANSACTION;
GO

-- 1. Add the new key columns nullable so existing rows can be backfilled.
IF COL_LENGTH(N'dbo.pos_item', N'Barcode') IS NULL
    ALTER TABLE [dbo].[pos_item] ADD [Barcode] NVARCHAR(100) NULL;
GO

IF COL_LENGTH(N'dbo.commission_item', N'Barcode') IS NULL
    ALTER TABLE [dbo].[commission_item] ADD [Barcode] NVARCHAR(100) NULL;
GO

IF COL_LENGTH(N'dbo.commission_item', N'ItemName') IS NULL
    ALTER TABLE [dbo].[commission_item] ADD [ItemName] NVARCHAR(150) NULL;
GO

-- 2. Backfill from the legacy item master. pos_item already snapshots ItemName; commission_item
--    only had ItemId, so copy both Code and Name.
IF COL_LENGTH(N'dbo.pos_item', N'ItemId') IS NOT NULL AND OBJECT_ID(N'dbo.item', N'U') IS NOT NULL
    UPDATE pi
    SET pi.[Barcode] = i.[Code]
    FROM [dbo].[pos_item] AS pi
    JOIN [dbo].[item] AS i ON i.[Id] = pi.[ItemId]
    WHERE pi.[Barcode] IS NULL OR LTRIM(RTRIM(pi.[Barcode])) = N'';
GO

IF COL_LENGTH(N'dbo.commission_item', N'ItemId') IS NOT NULL AND OBJECT_ID(N'dbo.item', N'U') IS NOT NULL
    UPDATE c
    SET c.[Barcode] = i.[Code], c.[ItemName] = i.[Name]
    FROM [dbo].[commission_item] AS c
    JOIN [dbo].[item] AS i ON i.[Id] = c.[ItemId]
    WHERE c.[Barcode] IS NULL OR LTRIM(RTRIM(c.[Barcode])) = N'';
GO

-- 3. Refuse to drop the master while any ledger row still has no usable barcode.
IF EXISTS (SELECT 1 FROM [dbo].[pos_item] WHERE [Barcode] IS NULL OR LTRIM(RTRIM([Barcode])) = N'')
BEGIN
    ;THROW 50021, N'pos_item contains rows with no barcode; fix them before removing dbo.item.', 1;
END
GO

IF EXISTS (SELECT 1 FROM [dbo].[commission_item] WHERE [Barcode] IS NULL OR LTRIM(RTRIM([Barcode])) = N'')
BEGIN
    ;THROW 50022, N'commission_item contains rows with no barcode; fix them before removing dbo.item.', 1;
END
GO

-- 4. Drop every foreign key that still points at dbo.item (names may differ from EF's defaults).
IF OBJECT_ID(N'dbo.item', N'U') IS NOT NULL
BEGIN
    DECLARE @dropFks NVARCHAR(MAX) = N'';
    SELECT @dropFks = @dropFks
        + N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id))
        + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id))
        + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';'
    FROM [sys].[foreign_keys]
    WHERE referenced_object_id = OBJECT_ID(N'dbo.item');

    IF @dropFks <> N'' EXEC sp_executesql @dropFks;
END
GO

-- 5. Drop the old ItemId indexes/columns before dropping the table.
DECLARE @dropIndexes NVARCHAR(MAX) = N'';
SELECT @dropIndexes = @dropIndexes
    + N'DROP INDEX ' + QUOTENAME(i.name)
    + N' ON ' + QUOTENAME(OBJECT_SCHEMA_NAME(i.object_id)) + N'.' + QUOTENAME(OBJECT_NAME(i.object_id)) + N';'
FROM [sys].[indexes] AS i
JOIN [sys].[index_columns] AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN [sys].[columns] AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE c.name = N'ItemId'
  AND OBJECT_NAME(i.object_id) IN (N'pos_item', N'commission_item')
  AND i.is_primary_key = 0
  AND i.is_unique_constraint = 0;

IF @dropIndexes <> N'' EXEC sp_executesql @dropIndexes;
GO

IF COL_LENGTH(N'dbo.pos_item', N'ItemId') IS NOT NULL
    ALTER TABLE [dbo].[pos_item] DROP COLUMN [ItemId];
GO

IF COL_LENGTH(N'dbo.commission_item', N'ItemId') IS NOT NULL
    ALTER TABLE [dbo].[commission_item] DROP COLUMN [ItemId];
GO

IF OBJECT_ID(N'dbo.item', N'U') IS NOT NULL
    DROP TABLE [dbo].[item];
GO

-- 6. Tighten the backfilled columns and index them for commission/report lookups.
IF EXISTS (
    SELECT 1 FROM [INFORMATION_SCHEMA].[COLUMNS]
    WHERE [TABLE_SCHEMA] = N'dbo' AND [TABLE_NAME] = N'pos_item'
      AND [COLUMN_NAME] = N'Barcode' AND [IS_NULLABLE] = N'YES'
)
    ALTER TABLE [dbo].[pos_item] ALTER COLUMN [Barcode] NVARCHAR(100) NOT NULL;
GO

IF EXISTS (
    SELECT 1 FROM [INFORMATION_SCHEMA].[COLUMNS]
    WHERE [TABLE_SCHEMA] = N'dbo' AND [TABLE_NAME] = N'commission_item'
      AND [COLUMN_NAME] = N'Barcode' AND [IS_NULLABLE] = N'YES'
)
    ALTER TABLE [dbo].[commission_item] ALTER COLUMN [Barcode] NVARCHAR(100) NOT NULL;
GO

IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'IX_pos_item_Barcode' AND [object_id] = OBJECT_ID(N'dbo.pos_item')
)
    CREATE INDEX [IX_pos_item_Barcode] ON [dbo].[pos_item]([Barcode]);
GO

IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'IX_commission_item_Barcode' AND [object_id] = OBJECT_ID(N'dbo.commission_item')
)
    CREATE INDEX [IX_commission_item_Barcode] ON [dbo].[commission_item]([Barcode]);
GO

COMMIT TRANSACTION;
GO
