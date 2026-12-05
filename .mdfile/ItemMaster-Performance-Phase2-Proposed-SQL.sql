/* ============================================================================
   ItemMaster Phase 2 — PROPOSED SQL (NOT EXECUTED)
   Database: dotnet_pos (SQL Server 2017 Enterprise)
   Companion to: ItemMaster-Performance-Phase2-Report.md

   PURPOSE
     Restore the integrity objects the migrations already declare but the live
     table no longer has:
       B. items_pkey          PRIMARY KEY CLUSTERED (id)
       C. batches / offers / ItemBarcodes inbound FKs
       D. items_barcode_noncosmetic_key as a FILTERED unique index
       E. fresh statistics (optional: clear STATISTICS_NORECOMPUTE)

   SAFETY
     - Section 0 is read-only and may be run for review at any time.
     - No DDL runs unless @Apply = 1 (Section A gate).
     - Every structural change is inside a transaction with XACT_ABORT ON.
     - Unsafe data (duplicate id, orphan child, duplicate non-cosmetic
       barcode) makes the script THROW instead of proceeding.
     - No row value, column type, history table, or application query is
       changed. sale_lines / receiving_backup_events are deliberately left
       without FKs so historical documents survive item removal.

   DO NOT RUN until the owner signs off on the specific blocks.
   Take a backup first (or confirm the preflight backup age).
   ============================================================================ */

SET NOCOUNT ON;
SET XACT_ABORT ON;
-- Filtered indexes require these session SET options; sqlcmd defaults QUOTED_IDENTIFIER to OFF.
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;

DECLARE @Apply              BIT = 0;  -- set to 1 ONLY after written approval
DECLARE @AllowCascadeDelete BIT = 1;  -- 1 = match schema.prisma/migration; 0 = NO ACTION
DECLARE @ClearNoRecompute   BIT = 0;  -- 1 = rebuild items indexes with STATISTICS_NORECOMPUTE = OFF

/* ============================================================================
   SECTION 0 — READ-ONLY PREFLIGHT (safe to run now)
   ============================================================================ */

PRINT '=== 0.1 Environment ===';
SELECT
    @@VERSION AS sql_version,
    DB_NAME() AS database_name,
    CONVERT(sysname, DATABASEPROPERTYEX(DB_NAME(), 'Collation')) AS db_collation,
    d.compatibility_level,
    d.is_auto_create_stats_on,
    d.is_auto_update_stats_on,
    d.is_auto_update_stats_async_on
FROM sys.databases AS d
WHERE d.name = DB_NAME();

PRINT '=== 0.2 Table size / row count ===';
SELECT
    OBJECT_NAME(p.object_id) AS table_name,
    SUM(p.rows) AS row_count,
    CAST(SUM(a.total_pages) * 8.0 / 1024 AS DECIMAL(10, 2)) AS total_mb,
    CAST(SUM(a.used_pages) * 8.0 / 1024 AS DECIMAL(10, 2)) AS used_mb
FROM sys.partitions AS p
JOIN sys.allocation_units AS a ON a.container_id = p.partition_id
WHERE p.object_id IN (OBJECT_ID(N'dbo.items'), OBJECT_ID(N'dbo.ItemBarcodes'))
  AND p.index_id IN (0, 1)
GROUP BY p.object_id;

PRINT '=== 0.3 Current shape (PK / indexes / FKs / defaults) ===';
SELECT
    i.name AS index_name,
    i.type_desc,
    i.is_unique,
    i.is_primary_key,
    i.has_filter,
    i.filter_definition
FROM sys.indexes AS i
WHERE i.object_id = OBJECT_ID(N'dbo.items')
ORDER BY i.index_id;

SELECT
    fk.name AS fk_name,
    OBJECT_NAME(fk.parent_object_id) AS child_table,
    fk.delete_referential_action_desc,
    fk.is_disabled,
    fk.is_not_trusted
FROM sys.foreign_keys AS fk
WHERE fk.referenced_object_id = OBJECT_ID(N'dbo.items')
ORDER BY child_table, fk.name;

SELECT
    dc.name AS default_name,
    COL_NAME(dc.parent_object_id, dc.parent_column_id) AS column_name,
    dc.definition
FROM sys.default_constraints AS dc
WHERE dc.parent_object_id = OBJECT_ID(N'dbo.items')
ORDER BY column_name;

PRINT '=== 0.4 Data safety: id / barcode / orphans ===';
SELECT
    COUNT_BIG(*) AS rows_total,
    COUNT(DISTINCT id) AS distinct_id,
    SUM(CASE WHEN id IS NULL THEN 1 ELSE 0 END) AS null_id
FROM dbo.items;

SELECT
    COUNT_BIG(*) AS rows_total,
    COUNT(DISTINCT barcode) AS distinct_barcode,
    SUM(CASE WHEN barcode IS NULL OR LTRIM(RTRIM(barcode)) = N'' THEN 1 ELSE 0 END) AS blank_barcode
FROM dbo.items;

SELECT COUNT_BIG(*) AS duplicate_barcode_groups
FROM (SELECT barcode FROM dbo.items GROUP BY barcode HAVING COUNT_BIG(*) > 1) AS d;

SELECT COUNT_BIG(*) AS duplicate_noncosmetic_barcode_groups
FROM (
    SELECT barcode FROM dbo.items
    WHERE isCosmeticBarcode = 0
    GROUP BY barcode HAVING COUNT_BIG(*) > 1
) AS d;

SELECT 'batches' AS child_table, COUNT_BIG(*) AS orphan_rows
FROM dbo.batches AS b LEFT JOIN dbo.items AS i ON i.id = b.itemId WHERE i.id IS NULL
UNION ALL
SELECT 'offers', COUNT_BIG(*)
FROM dbo.offers AS o LEFT JOIN dbo.items AS i ON i.id = o.itemId WHERE i.id IS NULL
UNION ALL
SELECT 'ItemBarcodes', COUNT_BIG(*)
FROM dbo.ItemBarcodes AS ib LEFT JOIN dbo.items AS i ON i.id = ib.ItemId WHERE i.id IS NULL;

PRINT '=== 0.5 Heap / clustered health (before) ===';
SELECT
    index_type_desc,
    record_count,
    page_count,
    forwarded_record_count,
    avg_fragmentation_in_percent,
    avg_page_space_used_in_percent
FROM sys.dm_db_index_physical_stats(DB_ID(), OBJECT_ID(N'dbo.items'), NULL, NULL, 'SAMPLED')
WHERE index_id IN (0, 1);

PRINT '=== 0.6 Backup freshness (warn if > 24h) and disk free space ===';
SELECT
    bs.database_name,
    MAX(bs.backup_finish_date) AS last_backup_finish,
    DATEDIFF(HOUR, MAX(bs.backup_finish_date), GETDATE()) AS hours_since_backup
FROM msdb.dbo.backupset AS bs
WHERE bs.database_name = DB_NAME()
GROUP BY bs.database_name;

SELECT
    name,
    physical_name,
    CAST(size * 8.0 / 1024 AS DECIMAL(10, 2)) AS size_mb,
    CAST(FILEPROPERTY(name, 'SpaceUsed') * 8.0 / 1024 AS DECIMAL(10, 2)) AS used_mb
FROM sys.database_files;

/* ============================================================================
   SECTION A — APPLY GATE
   ============================================================================ */

IF @Apply = 0
BEGIN
    PRINT '**********************************************************************';
    PRINT '* APPLY GATE CLOSED — no DDL was executed.                            *';
    PRINT '* Review Section 0, then set @Apply = 1 only after written sign-off.  *';
    PRINT '**********************************************************************';
    RETURN;
END;

PRINT '=== A. Apply gate open — starting guarded changes ===';

/* ============================================================================
   SECTION B — RESTORE items_pkey PRIMARY KEY CLUSTERED (id)
   Expected: id lookups 555 -> ~2 reads; MAX(id) 555 -> ~2;
             trigger UPDATE scans -> seeks; forwarded records removed.
   Rollback: ALTER TABLE dbo.items DROP CONSTRAINT items_pkey;
   ============================================================================ */

PRINT '=== B. Restore clustered primary key on dbo.items(id) ===';

IF EXISTS (
    SELECT 1 FROM sys.key_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.items') AND type = 'PK'
)
BEGIN
    PRINT 'B skipped: a PRIMARY KEY already exists on dbo.items.';
END
ELSE IF EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.items') AND name = N'items_pkey'
)
BEGIN
    THROW 51010, N'An index named items_pkey already exists but is not a PRIMARY KEY. Resolve the name collision first.', 1;
END
ELSE
BEGIN
    IF EXISTS (
        SELECT 1 FROM dbo.items GROUP BY id HAVING COUNT_BIG(*) > 1
    )
        THROW 51011, N'Duplicate dbo.items.id values exist; refusing to add the primary key.', 1;

    IF EXISTS (SELECT 1 FROM dbo.items WHERE id IS NULL)
        THROW 51012, N'NULL dbo.items.id values exist; refusing to add the primary key.', 1;

    BEGIN TRAN;

    ALTER TABLE [dbo].[items]
        ADD CONSTRAINT [items_pkey] PRIMARY KEY CLUSTERED ([id])
        WITH (FILLFACTOR = 100, STATISTICS_NORECOMPUTE = OFF);

    COMMIT TRAN;

    PRINT 'B complete: items_pkey created (clustered on id).';
END;

/* ============================================================================
   SECTION C — RESTORE INBOUND FOREIGN KEYS
   CASCADE matches schema.prisma and the migration intent. Set
   @AllowCascadeDelete = 0 for NO ACTION if deleting an item with children
   must fail instead of cascading. The behavior is identical today because
   the app has no item DELETE endpoint; it matters for future code.
   Rollback: ALTER TABLE <child> DROP CONSTRAINT <fk_name>;
   ============================================================================ */

PRINT '=== C. Restore inbound foreign keys ===';

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.items')
      AND is_primary_key = 1
      AND is_unique = 1
)
    THROW 51020, N'items has no primary/unique key on id. Run Section B before Section C.', 1;

/* --- C1. batches.itemId -> items.id --- */
IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'batches_itemId_fkey' AND parent_object_id = OBJECT_ID(N'dbo.batches')
)
BEGIN
    IF EXISTS (
        SELECT 1 FROM dbo.batches AS b
        LEFT JOIN dbo.items AS i ON i.id = b.itemId
        WHERE i.id IS NULL
    )
        THROW 51021, N'batches has orphan itemId rows; refusing to add batches_itemId_fkey.', 1;

    BEGIN TRAN;
    IF @AllowCascadeDelete = 1
        ALTER TABLE [dbo].[batches] WITH CHECK
            ADD CONSTRAINT [batches_itemId_fkey] FOREIGN KEY ([itemId])
            REFERENCES [dbo].[items]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
    ELSE
        ALTER TABLE [dbo].[batches] WITH CHECK
            ADD CONSTRAINT [batches_itemId_fkey] FOREIGN KEY ([itemId])
            REFERENCES [dbo].[items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    COMMIT TRAN;
    PRINT 'C1 complete: batches_itemId_fkey.';
END
ELSE
    PRINT 'C1 skipped: batches_itemId_fkey already exists.';

/* --- C2. offers.itemId -> items.id --- */
IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'offers_itemId_fkey' AND parent_object_id = OBJECT_ID(N'dbo.offers')
)
BEGIN
    IF EXISTS (
        SELECT 1 FROM dbo.offers AS o
        LEFT JOIN dbo.items AS i ON i.id = o.itemId
        WHERE i.id IS NULL
    )
        THROW 51022, N'offers has orphan itemId rows; refusing to add offers_itemId_fkey.', 1;

    BEGIN TRAN;
    IF @AllowCascadeDelete = 1
        ALTER TABLE [dbo].[offers] WITH CHECK
            ADD CONSTRAINT [offers_itemId_fkey] FOREIGN KEY ([itemId])
            REFERENCES [dbo].[items]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
    ELSE
        ALTER TABLE [dbo].[offers] WITH CHECK
            ADD CONSTRAINT [offers_itemId_fkey] FOREIGN KEY ([itemId])
            REFERENCES [dbo].[items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    COMMIT TRAN;
    PRINT 'C2 complete: offers_itemId_fkey.';
END
ELSE
    PRINT 'C2 skipped: offers_itemId_fkey already exists.';

/* --- C3. ItemBarcodes.ItemId -> items.id --- */
IF OBJECT_ID(N'[dbo].[ItemBarcodes]', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'ItemBarcodes_ItemId_fkey' AND parent_object_id = OBJECT_ID(N'dbo.ItemBarcodes')
    )
    BEGIN
        IF EXISTS (
            SELECT 1 FROM dbo.ItemBarcodes AS ib
            LEFT JOIN dbo.items AS i ON i.id = ib.ItemId
            WHERE i.id IS NULL
        )
            THROW 51023, N'ItemBarcodes has orphan ItemId rows; refusing to add ItemBarcodes_ItemId_fkey.', 1;

        BEGIN TRAN;
        ALTER TABLE [dbo].[ItemBarcodes] WITH CHECK
            ADD CONSTRAINT [ItemBarcodes_ItemId_fkey] FOREIGN KEY ([ItemId])
            REFERENCES [dbo].[items]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
        COMMIT TRAN;
        PRINT 'C3 complete: ItemBarcodes_ItemId_fkey.';
    END
    ELSE
        PRINT 'C3 skipped: ItemBarcodes_ItemId_fkey already exists.';
END;

/* ============================================================================
   SECTION D — FILTERED UNIQUE BARCODE INDEX
   The migration intended:
       CREATE UNIQUE NONCLUSTERED INDEX items_barcode_noncosmetic_key
           ON items(barcode) WHERE isCosmeticBarcode = 0;
   The live index is unique but unfiltered. Recreate it so cosmetics may share
   a printed code while every non-cosmetic code stays unique.
   Keep items_barcode_idx (non-unique) as the sargable exact-lookup index.
   Rollback: drop the filtered index and recreate unique unfiltered ONLY if no
             cosmetic duplicate barcodes have been created meanwhile.
   ============================================================================ */

PRINT '=== D. Correct filtered unique barcode index ===';

IF EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.items')
      AND name = N'items_barcode_noncosmetic_key'
      AND has_filter = 0
)
BEGIN
    IF EXISTS (
        SELECT 1 FROM dbo.items
        WHERE isCosmeticBarcode = 0
        GROUP BY barcode HAVING COUNT_BIG(*) > 1
    )
        THROW 51031, N'Duplicate non-cosmetic barcodes exist; refusing to build the filtered unique index.', 1;

    BEGIN TRAN;

    DROP INDEX [items_barcode_noncosmetic_key] ON [dbo].[items];

    CREATE UNIQUE NONCLUSTERED INDEX [items_barcode_noncosmetic_key]
        ON [dbo].[items]([barcode])
        WHERE [isCosmeticBarcode] = 0;

    COMMIT TRAN;

    PRINT 'D complete: items_barcode_noncosmetic_key is now filtered (WHERE isCosmeticBarcode = 0).';
END
ELSE IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.items')
      AND name = N'items_barcode_noncosmetic_key'
)
BEGIN
    IF EXISTS (
        SELECT 1 FROM dbo.items
        WHERE isCosmeticBarcode = 0
        GROUP BY barcode HAVING COUNT_BIG(*) > 1
    )
        THROW 51032, N'Duplicate non-cosmetic barcodes exist; refusing to build the filtered unique index.', 1;

    BEGIN TRAN;

    CREATE UNIQUE NONCLUSTERED INDEX [items_barcode_noncosmetic_key]
        ON [dbo].[items]([barcode])
        WHERE [isCosmeticBarcode] = 0;

    COMMIT TRAN;

    PRINT 'D complete: filtered unique barcode index created.';
END
ELSE
    PRINT 'D skipped: items_barcode_noncosmetic_key is already filtered.';

/* ============================================================================
   SECTION E — STATISTICS
   Update stats with a full scan. Optionally rebuild all items indexes to
   clear the existing STATISTICS_NORECOMPUTE = 1 flag (Enterprise ONLINE).
   ============================================================================ */

PRINT '=== E. Statistics ===';

IF @ClearNoRecompute = 1
BEGIN
    BEGIN TRAN;
    ALTER INDEX ALL ON [dbo].[items]
        REBUILD WITH (ONLINE = ON, STATISTICS_NORECOMPUTE = OFF);
    COMMIT TRAN;
    PRINT 'E1 complete: items indexes rebuilt with STATISTICS_NORECOMPUTE = OFF.';
END
ELSE
    PRINT 'E1 skipped: @ClearNoRecompute = 0 (statistics will still be refreshed below).';

BEGIN TRAN;
UPDATE STATISTICS [dbo].[items] WITH FULLSCAN;
COMMIT TRAN;

IF OBJECT_ID(N'[dbo].[ItemBarcodes]', N'U') IS NOT NULL
BEGIN
    BEGIN TRAN;
    UPDATE STATISTICS [dbo].[ItemBarcodes] WITH FULLSCAN;
    COMMIT TRAN;
END;

PRINT 'E complete: statistics updated.';

/* ============================================================================
   SECTION F — OPTIONAL (COMMENTED): remove the id DEFAULT (0)
   With the PK restored, a duplicate id cannot be inserted, but a single
   insert that forgets id can still create id 0. The app supplies id
   explicitly (nextItemId -> MAX(id)+1), so this default is now a foot-gun.
   Remove ONLY after confirming every writer supplies id.
   ============================================================================ */
/*
BEGIN TRAN;
ALTER TABLE [dbo].[items] DROP CONSTRAINT [DF_items_id];
COMMIT TRAN;
*/

/* ============================================================================
   SECTION G — OPTIONAL (COMMENTED): drop four write-only indexes
   After a representative workload window, confirm still 0 seeks:
       items_manufacturerId_idx, items_manufacturerNo_idx,
       items_vendorId_idx, items_vendorNo_idx
   Keep them if master-row deletes must be checked quickly, because the
   child-side FK check uses these indexes. Measure first.
   ============================================================================ */
/*
-- Recreate statements for rollback:
-- CREATE NONCLUSTERED INDEX [items_manufacturerId_idx] ON [dbo].[items]([manufacturerId]);
-- CREATE NONCLUSTERED INDEX [items_manufacturerNo_idx] ON [dbo].[items]([manufacturerNo]);
-- CREATE NONCLUSTERED INDEX [items_vendorId_idx]       ON [dbo].[items]([vendorId]);
-- CREATE NONCLUSTERED INDEX [items_vendorNo_idx]       ON [dbo].[items]([vendorNo]);

-- DROP INDEX [items_manufacturerId_idx] ON [dbo].[items];
-- DROP INDEX [items_manufacturerNo_idx] ON [dbo].[items];
-- DROP INDEX [items_vendorId_idx]       ON [dbo].[items];
-- DROP INDEX [items_vendorNo_idx]       ON [dbo].[items];
*/

/* ============================================================================
   SECTION H — POST-CHANGE VERIFICATION (read-only)
   ============================================================================ */

PRINT '=== H.1 Constraint state after apply ===';

SELECT
    i.name AS index_name,
    i.type_desc,
    i.is_unique,
    i.is_primary_key,
    i.has_filter,
    i.filter_definition
FROM sys.indexes AS i
WHERE i.object_id = OBJECT_ID(N'dbo.items')
ORDER BY i.index_id;

SELECT
    fk.name AS fk_name,
    OBJECT_NAME(fk.parent_object_id) AS child_table,
    fk.delete_referential_action_desc,
    fk.is_disabled,
    fk.is_not_trusted
FROM sys.foreign_keys AS fk
WHERE fk.referenced_object_id = OBJECT_ID(N'dbo.items')
ORDER BY child_table, fk.name;

PRINT '=== H.2 Heap -> clustered check ===';
SELECT
    index_type_desc,
    record_count,
    page_count,
    forwarded_record_count,
    avg_fragmentation_in_percent
FROM sys.dm_db_index_physical_stats(DB_ID(), OBJECT_ID(N'dbo.items'), NULL, NULL, 'SAMPLED')
WHERE index_id IN (0, 1);

PRINT '=== H.3 Actual IO after apply ===';
SET STATISTICS IO ON;

PRINT '-- id lookup';
SELECT [id], [barcode], [itemNo], [nameEn]
INTO #h_id
FROM [dbo].[items]
WHERE [id] = CAST(664 AS decimal(8, 0));
DROP TABLE #h_id;

PRINT '-- MAX(id)';
SELECT MAX([id]) AS m INTO #h_max FROM [dbo].[items];
DROP TABLE #h_max;

PRINT '-- full catalogue shape';
SELECT
    [id],[legacyId],[barcode],[itemNo],[itemCode],[gtin],[nameAr],[nameEn],[unit],[unitId],
    [category],[categoryId],[brandId],[basePrice],[costPrice],[vatRate],[controlledStatus],
    [requiresBatchTracking],[requiresExpiryDate],[reorderLevel],[requiresPrescription],
    [isControlledDrug],[isTaxable],[isTemperatureSensitive],[requiresSerialNumber],[isNarcotic],
    [sfdaRegistrationNo],[vendorNo],[manufacturerNo]
INTO #h_cat
FROM [dbo].[items]
ORDER BY [nameEn] ASC;
DROP TABLE #h_cat;

PRINT '-- exact barcode';
SELECT [id], [barcode], [itemNo], [nameEn]
INTO #h_bc
FROM [dbo].[items]
WHERE [barcode] = N'06297000720241';
DROP TABLE #h_bc;

SET STATISTICS IO OFF;

PRINT '=== H.4 Missing-index demand for id (should be gone) ===';
SELECT TOP 10
    OBJECT_NAME(d.object_id) AS tbl,
    d.equality_columns,
    d.inequality_columns,
    d.included_columns,
    gs.user_seeks,
    gs.avg_user_impact
FROM sys.dm_db_missing_index_details AS d
JOIN sys.dm_db_missing_index_groups AS g ON g.index_handle = d.index_handle
JOIN sys.dm_db_missing_index_group_stats AS gs ON gs.group_handle = g.index_group_handle
WHERE d.database_id = DB_ID()
  AND d.object_id = OBJECT_ID(N'dbo.items')
ORDER BY gs.avg_user_impact DESC;

PRINT '=== Done. Re-run the Phase 1/2 API timings for the before/after table. ===';
