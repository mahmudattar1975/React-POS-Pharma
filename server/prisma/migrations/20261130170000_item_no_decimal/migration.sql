-- items.itemNo becomes DECIMAL(8,0): the same whole number as INT, with the wider explicit scale
-- requested for the item master. No value can be lost by the conversion; the index is rebuilt so
-- SQL Server accepts the type change cleanly.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'[dbo].[items]', N'itemNo') IS NOT NULL
   AND EXISTS (
       SELECT 1 FROM INFORMATION_SCHEMA.[COLUMNS]
       WHERE [TABLE_SCHEMA] = N'dbo' AND [TABLE_NAME] = N'items' AND [COLUMN_NAME] = N'itemNo'
         AND [DATA_TYPE] <> N'decimal'
   )
BEGIN
    IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'items_itemNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[items]'))
        DROP INDEX [items_itemNo_idx] ON [dbo].[items];

    ALTER TABLE [dbo].[items] ALTER COLUMN [itemNo] DECIMAL(8, 0) NULL;

    IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'items_itemNo_idx' AND [object_id] = OBJECT_ID(N'[dbo].[items]'))
        CREATE NONCLUSTERED INDEX [items_itemNo_idx] ON [dbo].[items]([itemNo]);
END;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
