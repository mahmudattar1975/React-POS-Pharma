-- Cosmetics may share a printed primary barcode (the same manufacturer often prints one code on
-- several products). Drugs and every other category must stay unique. SQL Server cannot build a
-- filtered index on a computed column, so this migration stores a real isCosmeticBarcode flag and
-- puts the filtered unique index on the non-cosmetic rows only.
--
-- Writers must set isCosmeticBarcode on INSERT/UPDATE because an AFTER trigger runs too late for the
-- unique index; items_sync_cosmetic_barcode then keeps the flag in agreement with category/categoryId.
--
-- SQL Server compiles a batch before executing it, so statements that reference the column added in
-- step 2 must run through sp_executesql. In one plain batch they fail with
-- "Invalid column name 'isCosmeticBarcode'" even though the column is added by the same script.

BEGIN TRY

BEGIN TRAN;

-- 1. The old global unique constraint no longer works: it also blocks a legitimate cosmetic repeat.
IF EXISTS (
    SELECT 1 FROM [sys].[key_constraints]
    WHERE [name] = N'items_barcode_key'
      AND [parent_object_id] = OBJECT_ID(N'[dbo].[items]')
)
    ALTER TABLE [dbo].[items] DROP CONSTRAINT [items_barcode_key];
ELSE IF EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'items_barcode_key'
      AND [object_id] = OBJECT_ID(N'[dbo].[items]')
)
    DROP INDEX [items_barcode_key] ON [dbo].[items];

-- 2. Real flag column (a filtered index cannot reference a computed column).
IF COL_LENGTH(N'dbo.items', N'isCosmeticBarcode') IS NULL
    ALTER TABLE [dbo].[items]
        ADD [isCosmeticBarcode] BIT NOT NULL
            CONSTRAINT [DF_items_isCosmeticBarcode] DEFAULT (0);

-- 3. Backfill existing rows from the category master id or the canonical bilingual label.
EXEC sp_executesql N'
UPDATE [dbo].[items]
SET [isCosmeticBarcode] =
    CASE
        WHEN [categoryId] IN (4, 39, 44) THEN 1
        WHEN LOWER(LTRIM(RTRIM([category]))) IN (
            N''cosmetics'', N''medicated cosmetics'', N''facial cream'',
            N''مستحضرات تجميل'', N''مستحضرات تجميل طبية'', N''كريمات الوجه''
        ) THEN 1
        ELSE 0
    END;
';

-- 4. Exact-match lookup still needs an index now that the old unique constraint is gone.
IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'items_barcode_idx'
      AND [object_id] = OBJECT_ID(N'[dbo].[items]')
)
    CREATE NONCLUSTERED INDEX [items_barcode_idx] ON [dbo].[items]([barcode]);

-- 5. Every non-cosmetic barcode must still resolve to exactly one product.
IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'items_barcode_noncosmetic_key'
      AND [object_id] = OBJECT_ID(N'[dbo].[items]')
)
    EXEC sp_executesql N'
        CREATE UNIQUE NONCLUSTERED INDEX [items_barcode_noncosmetic_key]
            ON [dbo].[items]([barcode])
            WHERE [isCosmeticBarcode] = 0;
    ';

-- 6. Keep the flag in sync for callers that only supply category/categoryId. The recreated trigger
--    is idempotent across re-runs.
IF OBJECT_ID(N'[dbo].[items_sync_cosmetic_barcode]', N'TR') IS NOT NULL
    DROP TRIGGER [dbo].[items_sync_cosmetic_barcode];

EXEC(N'
CREATE TRIGGER [dbo].[items_sync_cosmetic_barcode]
ON [dbo].[items]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE i
       SET [isCosmeticBarcode] =
           CASE
               WHEN i.[categoryId] IN (4, 39, 44) THEN 1
               WHEN LOWER(LTRIM(RTRIM(i.[category]))) IN (
                   N''cosmetics'', N''medicated cosmetics'', N''facial cream'',
                   N''مستحضرات تجميل'', N''مستحضرات تجميل طبية'', N''كريمات الوجه''
               ) THEN 1
               ELSE 0
           END
      FROM [dbo].[items] AS i
      JOIN [inserted] AS ins ON ins.[id] = i.[id]
     WHERE i.[isCosmeticBarcode] <>
           CASE
               WHEN i.[categoryId] IN (4, 39, 44) THEN 1
               WHEN LOWER(LTRIM(RTRIM(i.[category]))) IN (
                   N''cosmetics'', N''medicated cosmetics'', N''facial cream'',
                   N''مستحضرات تجميل'', N''مستحضرات تجميل طبية'', N''كريمات الوجه''
               ) THEN 1
               ELSE 0
           END;
END
');

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
