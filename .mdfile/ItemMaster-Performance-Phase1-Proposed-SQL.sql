/* ============================================================================
   ItemMaster Performance — Phase 2 Proposed SQL (FOR REVIEW ONLY)
   Database: dotnet_pos (SQL Server 2017 Enterprise)
   Date: 2026-12-05

   !!! DO NOT EXECUTE THIS FILE AS-IS !!!
   - Nothing here has been run.
   - Destructive statements are commented out on purpose.
   - Run one numbered block at a time, only after written approval, a verified
     backup, and a maintenance window.
   - Read Section 0 first; it validates the assumptions each later block makes.
   - Rollback notes are included per block.
   ============================================================================ */


/* ============================================================================
   SECTION 0 — READ-ONLY VALIDATION (safe; still review before running)
   ============================================================================ */

/* 0.1 Environment and size ------------------------------------------------- */
SELECT
    @@VERSION AS sql_version,
    DB_NAME() AS database_name,
    DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS db_collation;

SELECT
    t.name AS table_name,
    p.rows AS row_count,
    SUM(a.total_pages) * 8 / 1024 AS total_mb,
    SUM(a.used_pages)  * 8 / 1024 AS used_mb
FROM sys.tables t
JOIN sys.partitions p
  ON p.object_id = t.object_id AND p.index_id IN (0, 1)
JOIN sys.allocation_units a
  ON a.container_id = p.partition_id
WHERE t.name IN ('items', 'ItemBarcodes', 'item')
GROUP BY t.name, p.rows
ORDER BY p.rows DESC;

/* 0.2 Physical shape: heap vs clustered, all indexes ----------------------- */
SELECT
    i.index_id,
    i.name,
    i.type_desc,
    i.is_unique,
    i.is_primary_key,
    i.is_unique_constraint,
    i.has_filter,
    i.filter_definition,
    ISNULL(s.user_seeks, 0)   AS seeks,
    ISNULL(s.user_scans, 0)   AS scans,
    ISNULL(s.user_lookups, 0) AS lookups,
    ISNULL(s.user_updates, 0) AS updates
FROM sys.indexes i
LEFT JOIN sys.dm_db_index_usage_stats s
  ON s.object_id = i.object_id
 AND s.index_id  = i.index_id
 AND s.database_id = DB_ID()
WHERE i.object_id = OBJECT_ID('dbo.items')
ORDER BY i.index_id;

/* 0.3 Index usage is reset by restart / index rebuild. Confirm the window. */
SELECT
    sqlserver_start_time,
    DATEDIFF(HOUR, sqlserver_start_time, GETDATE()) AS hours_since_start
FROM sys.dm_os_sys_info;

/* 0.4 Current catalogue query plan (capture BEFORE any change) ------------- */
-- Run this batch on its own:
--   SET SHOWPLAN_TEXT ON;
--   GO
--   SELECT id, legacyId, barcode, itemNo, itemCode, gtin, nameAr, nameEn,
--          unit, unitId, category, categoryId, brandId, basePrice, costPrice,
--          vatRate, controlledStatus, requiresBatchTracking, requiresExpiryDate,
--          reorderLevel, requiresPrescription, isControlledDrug, isTaxable,
--          isTemperatureSensitive, requiresSerialNumber, isNarcotic,
--          sfdaRegistrationNo, vendorNo, manufacturerNo
--   FROM dbo.items
--   ORDER BY nameEn ASC;
--   GO
--   SET SHOWPLAN_TEXT OFF;
--   GO

/* 0.5 Verify candidate clustered key is unique ---------------------------- */
SELECT id, COUNT(*) AS copies
FROM dbo.items
GROUP BY id
HAVING COUNT(*) > 1;

/* 0.6 Duplicate barcode pre-check ----------------------------------------- */
-- Any row returned blocks a UNIQUE barcode index change.
SELECT barcode, COUNT(*) AS copies
FROM dbo.items
GROUP BY barcode
HAVING COUNT(*) > 1;

/* 0.7 Non-cosmetic duplicate pre-check (for the filtered unique index) ---- */
-- Any row returned blocks Section 5 until the data is corrected.
SELECT barcode, COUNT(*) AS copies
FROM dbo.items
WHERE isCosmeticBarcode = 0
GROUP BY barcode
HAVING COUNT(*) > 1;

/* 0.8 Current trigger definitions and target index coverage --------------- */
SELECT
    tr.name AS trigger_name,
    OBJECT_NAME(tr.parent_id) AS table_name,
    tr.is_disabled,
    m.definition
FROM sys.triggers tr
JOIN sys.sql_modules m ON m.object_id = tr.object_id
WHERE tr.parent_id = OBJECT_ID('dbo.items');

-- Indexes on the tables the master-key trigger joins.
SELECT
    OBJECT_NAME(i.object_id) AS table_name,
    i.name,
    i.type_desc,
    STUFF((
        SELECT ',' + c.name
        FROM sys.index_columns ic
        JOIN sys.columns c
          ON c.object_id = ic.object_id AND c.column_id = ic.column_id
        WHERE ic.object_id = i.object_id
          AND ic.index_id  = i.index_id
          AND ic.key_ordinal > 0
        ORDER BY ic.key_ordinal
        FOR XML PATH('')
    ), 1, 1, '') AS key_columns
FROM sys.indexes i
WHERE i.object_id IN (
    OBJECT_ID('dbo.CustVendor'),
    OBJECT_ID('dbo.Manufacturers'),
    OBJECT_ID('dbo.ManufacturerLegacyCodes')
)
ORDER BY table_name, i.name;

/* 0.9 Baseline measurements (same queries used before/after) ------------- */
-- Run each batch with STATISTICS IO/TIME ON.
-- SET STATISTICS IO ON; SET STATISTICS TIME ON;
-- SELECT COUNT_BIG(*) AS n, CHECKSUM_AGG(BINARY_CHECKSUM(*)) AS v FROM dbo.items;
-- SELECT COUNT_BIG(*) AS n, CHECKSUM_AGG(BINARY_CHECKSUM(*)) AS v FROM dbo.ItemBarcodes;
-- SET STATISTICS IO OFF; SET STATISTICS TIME OFF;

-- SET STATISTICS IO ON; SET STATISTICS TIME ON;
-- SELECT id, barcode, nameEn FROM dbo.items WHERE barcode = N'6281007320014';
-- SET STATISTICS IO OFF; SET STATISTICS TIME OFF;


/* ============================================================================
   SECTION 1 — CATALOGUE COVERING INDEX (full export shape)
   ============================================================================
   Purpose: remove Sort + Table Scan for the current full-catalogue GET.
   Trade-off: very wide index (~30 columns). Real write cost on import/update.
   Recommendation: only if the full export remains a supported operation.
   Pre-check: Section 0.4.
   ---------------------------------------------------------------------------- */

/*
CREATE NONCLUSTERED INDEX IX_items_catalogue_cover
ON dbo.items (nameEn ASC)
INCLUDE (
    id, legacyId, barcode, itemNo, itemCode, gtin, nameAr,
    unit, unitId, category, categoryId, brandId, basePrice, costPrice,
    vatRate, controlledStatus, requiresBatchTracking, requiresExpiryDate,
    reorderLevel, requiresPrescription, isControlledDrug, isTaxable,
    isTemperatureSensitive, requiresSerialNumber, isNarcotic,
    sfdaRegistrationNo, vendorNo, manufacturerNo
)
WITH (ONLINE = ON, DATA_COMPRESSION = PAGE);

-- Rollback:
-- DROP INDEX IX_items_catalogue_cover ON dbo.items;
*/


/* ============================================================================
   SECTION 2 — NARROW nameEn INDEX (paginated endpoint shape)
   ============================================================================
   Purpose: support ORDER BY nameEn, id with a page size of e.g. 50.
   The page rows then need a key lookup for the remaining columns; only 50
   lookups per request, not 100,000.
   Pre-check: Sections 0.2 and 0.4.
   ---------------------------------------------------------------------------- */

/*
CREATE NONCLUSTERED INDEX IX_items_nameEn_id
ON dbo.items (nameEn ASC, id ASC)
WITH (ONLINE = ON, DATA_COMPRESSION = PAGE);

-- If the endpoint also filters by status:
-- CREATE NONCLUSTERED INDEX IX_items_isActive_nameEn_id
-- ON dbo.items (isActive ASC, nameEn ASC, id ASC)
-- WITH (ONLINE = ON, DATA_COMPRESSION = PAGE);

-- Rollback:
-- DROP INDEX IX_items_nameEn_id ON dbo.items;
*/


/* ============================================================================
   SECTION 3 — CLUSTERED KEY DECISION (table rewrite; separate approval)
   ============================================================================
   Purpose: replace the heap with a stable clustered order, remove RID
   lookups, and make nonclustered indexes carry the clustered key.
   Pre-check: Section 0.5 must return zero rows.
   Risk: rewrites the table; locks/size growth; run in a maintenance window.
   ---------------------------------------------------------------------------- */

/*
ALTER TABLE dbo.items
ADD CONSTRAINT PK_items PRIMARY KEY CLUSTERED (id)
WITH (ONLINE = ON, DATA_COMPRESSION = PAGE);

-- Rollback (only if no other object depends on the clustered key):
-- ALTER TABLE dbo.items DROP CONSTRAINT PK_items;
*/


/* ============================================================================
   SECTION 4 — DUPLICATE BARCODE INDEX CLEANUP
   ============================================================================
   Current state:
     items_barcode_idx                NONCLUSTERED (non-unique) on barcode
     items_barcode_noncosmetic_key    NONCLUSTERED UNIQUE on barcode
   Both serve the same lookup. Keep one.
   Pre-check: Section 0.2; confirm no query hint or FK depends on the name.
   Recommendation: drop the non-unique duplicate, keep the unique index.
   ---------------------------------------------------------------------------- */

/*
DROP INDEX items_barcode_idx ON dbo.items;

-- Rollback:
-- CREATE NONCLUSTERED INDEX items_barcode_idx
-- ON dbo.items (barcode);
*/


/* ============================================================================
   SECTION 5 — FILTERED UNIQUE BARCODE INDEX (align with documented rule)
   ============================================================================
   The schema comment says cosmetics may share a printed primary code and the
   unique index should be filtered on non-cosmetic rows. The live index is a
   plain unique index, not filtered.
   Pre-check: Section 0.7 must return zero rows.
   Risk: import code and the AFTER trigger must keep isCosmeticBarcode correct.
   ---------------------------------------------------------------------------- */

/*
DROP INDEX items_barcode_noncosmetic_key ON dbo.items;

CREATE UNIQUE NONCLUSTERED INDEX items_barcode_noncosmetic_key
ON dbo.items (barcode)
WHERE isCosmeticBarcode = 0
WITH (ONLINE = ON, DATA_COMPRESSION = PAGE);

-- Rollback (recreates the current plain unique index):
-- DROP INDEX items_barcode_noncosmetic_key ON dbo.items;
-- CREATE UNIQUE NONCLUSTERED INDEX items_barcode_noncosmetic_key
-- ON dbo.items (barcode);
*/


/* ============================================================================
   SECTION 6 — WRITE-ONLY INDEX CLEANUP (requires a representative window)
   ============================================================================
   The four indexes below had 0 seeks and 7,616 updates each in the current
   usage window. Do NOT drop them based on a short or post-restart window.
   Confirm:
     - at least one full import + normal POS/browse workload since restart;
     - no query plan depends on them;
     - no FK/constraint requires them (SQL Server does not auto-create child
       indexes for FKs, but verify the app's join plans).
   ---------------------------------------------------------------------------- */

/*
-- One at a time, measure import time and plans after each.
DROP INDEX items_manufacturerId_idx ON dbo.items;
DROP INDEX items_manufacturerNo_idx ON dbo.items;
DROP INDEX items_vendorId_idx       ON dbo.items;
DROP INDEX items_vendorNo_idx       ON dbo.items;

-- Rollback (recreate exactly):
-- CREATE NONCLUSTERED INDEX items_manufacturerId_idx ON dbo.items (manufacturerId);
-- CREATE NONCLUSTERED INDEX items_manufacturerNo_idx ON dbo.items (manufacturerNo);
-- CREATE NONCLUSTERED INDEX items_vendorId_idx       ON dbo.items (vendorId);
-- CREATE NONCLUSTERED INDEX items_vendorNo_idx       ON dbo.items (vendorNo);
*/


/* ============================================================================
   SECTION 7 — MASTER-KEY TRIGGER REVIEW
   ============================================================================
   items_sync_master_keys performs three UPDATE statements per statement and
   joins CustVendor on LTRIM(RTRIM(ins.vendorNo)). Verify the join keys are
   indexed and that the trigger is not updating rows that did not change.
   Use Section 0.8 output plus the plans below.
   ---------------------------------------------------------------------------- */

/*
SET SHOWPLAN_TEXT ON;
GO
-- Representative trigger body queries (adapt to the current definition):
SELECT i.id
FROM dbo.items AS i
JOIN inserted AS ins ON ins.id = i.id
JOIN dbo.CustVendor AS v ON v.VendorNo = LTRIM(RTRIM(ins.vendorNo))
WHERE COALESCE(LEN(LTRIM(RTRIM(ins.vendorNo))), 0) > 0;
GO
SET SHOWPLAN_TEXT OFF;
GO

-- Candidate support index (only if the plan shows a scan):
-- CREATE NONCLUSTERED INDEX IX_CustVendor_VendorNo
-- ON dbo.CustVendor (VendorNo);
*/


/* ============================================================================
   SECTION 8 — POST-CHANGE MEASUREMENT
   ============================================================================
   Run the exact same queries as Section 0.9 and record:
     - logical reads, CPU time, elapsed time;
     - plan shape (seek vs scan, presence/absence of Sort);
     - import duration and index update counts.
   Compare against the Phase 1 baseline:
     fingerprint: 555 logical reads, 47-78 ms CPU
     full select: 555 logical reads, 78 ms CPU, ~455 ms elapsed (sqlcmd)
     barcode:     3 logical reads
   ============================================================================ */
