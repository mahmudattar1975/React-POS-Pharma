-- Phase 8 read-path indexes (measured before/after inside transactions, Maindeign §1):
--   * IX_items_catalogue_cover: catalogue ORDER BY nameEn full read 3658 -> 1744 logical reads.
--   * IX_sale_lines_sale_item: daily-sales rebuild line scan 2748 -> 873 logical reads.
--   * IX_return_lines_sale_line: rebuild returns join by saleLineId (was a scan).
--   * IX_batches_stock: shortage/allocation batch aggregates covering (qty/expiry/cost).
--   * IX_ids_branch_date rebuilt INCLUDE revenue: window agg 826 -> 579 logical reads
--     (Phase 4 added SUM(revenue)+STDEV to the window; revenue was not covered).
-- Idempotent; safe to re-run. Prisma schema declarations carry the key columns (INCLUDE is
-- inexpressible in the DSL, noted in schema.prisma like the Phase 0 indexes).

BEGIN TRY
BEGIN TRAN;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_items_catalogue_cover' AND object_id = OBJECT_ID(N'dbo.items'))
BEGIN
    CREATE INDEX [IX_items_catalogue_cover] ON [dbo].[items] ([nameEn], [id]) INCLUDE (
      [legacyId],[barcode],[itemNo],[itemCode],[gtin],[nameAr],[unit],[unitId],[category],[categoryId],[brandId],
      [basePrice],[costPrice],[vatRate],[controlledStatus],[requiresBatchTracking],[requiresExpiryDate],
      [reorderLevel],[requiresPrescription],[isControlledDrug],[isTaxable],[isTemperatureSensitive],
      [requiresSerialNumber],[isNarcotic],[sfdaRegistrationNo],[vendorNo],[manufacturerNo]);
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_sale_lines_sale_item' AND object_id = OBJECT_ID(N'dbo.sale_lines'))
BEGIN
    CREATE INDEX [IX_sale_lines_sale_item] ON [dbo].[sale_lines] ([saleId], [itemId])
      INCLUDE ([qty], [returnedQty], [netExclVat]);
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_return_lines_sale_line' AND object_id = OBJECT_ID(N'dbo.return_lines'))
BEGIN
    CREATE INDEX [IX_return_lines_sale_line] ON [dbo].[return_lines] ([saleLineId]) INCLUDE ([qty]);
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_batches_stock' AND object_id = OBJECT_ID(N'dbo.batches'))
BEGIN
    CREATE INDEX [IX_batches_stock] ON [dbo].[batches] ([companyId], [branchId], [itemId])
      INCLUDE ([qtyOnHand], [expiryDate], [costPrice]);
END;

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_ids_branch_date' AND object_id = OBJECT_ID(N'dbo.item_daily_sales'))
BEGIN
    DROP INDEX [IX_ids_branch_date] ON [dbo].[item_daily_sales];
END;
CREATE INDEX [IX_ids_branch_date] ON [dbo].[item_daily_sales] ([companyId], [branchId], [salesDate])
  INCLUDE ([itemId], [qtySold], [qtyReturned], [netQty], [revenue]);

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
