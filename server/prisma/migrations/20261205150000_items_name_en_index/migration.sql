-- Supports ORDER BY nameEn with OFFSET/FETCH pagination (GET /api/items/search) and
-- name-prefix search without a Sort over the heap on every catalogue rebuild.
-- Barcode/itemCode/gtin/itemNo exact and prefix lookups already have indexes
-- (items_barcode_idx, items_itemCode_key, items_gtin_idx, items_itemNo_idx) and
-- ItemBarcodes has the unique Barcode key, so only the name ordering was unindexed.
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.items') AND name = N'IX_items_nameEn_id'
)
    CREATE NONCLUSTERED INDEX [IX_items_nameEn_id]
    ON [dbo].[items] ([nameEn] ASC, [id] ASC)
    WITH (ONLINE = ON, DATA_COMPRESSION = PAGE);
GO
-- Rollback: DROP INDEX [IX_items_nameEn_id] ON [dbo].[items];
