-- Backfill items.categoryId from the legacy category labels carried by the RATEEL item
-- sheet. The import writes the file's free-text label into items.category ("Drug",
-- "Cosmatic", ...), while dbo.Categories stores the bilingual master names ("Medicines",
-- "Cosmetics", ...). Exact equality between the two never matches, so this migration maps
-- the known legacy labels to their master category by name.
--
-- Only the unambiguous labels are mapped. "Other", "Bottle", "Tube", "Accessries 555" and
-- "Rtr" stay without a categoryId so an operator can classify them deliberately instead of
-- the migration guessing.
--
-- The categoryId is resolved through Categories.CategoryNameEn rather than hard-coded ids,
-- and rows that already carry a different categoryId are left alone (idempotent re-run and
-- safe around later manual classification). The items_sync_cosmetic_barcode trigger then
-- re-derives isCosmeticBarcode for the affected rows.

BEGIN TRY

BEGIN TRAN;

UPDATE i
   SET i.[categoryId] = c.[CategoryID]
  FROM [dbo].[items] AS i
 INNER JOIN (VALUES
        (N'Drug', N'Medicines'),
        (N'Cosmatic', N'Cosmetics'),
        (N'Disposabel', N'Disposable Medical Supplies'),
        (N'Analgesics', N'Painkillers')
     ) AS map ([LegacyLabel], [MasterNameEn])
    ON i.[category] = map.[LegacyLabel]
 INNER JOIN [dbo].[Categories] AS c
    ON c.[CategoryNameEn] = map.[MasterNameEn]
 WHERE i.[categoryId] IS NULL
    OR i.[categoryId] <> c.[CategoryID];

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
