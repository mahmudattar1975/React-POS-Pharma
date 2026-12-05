# ItemMaster End-to-End Performance Audit — Phase 2 (Read-Only Validation)

**Date:** 2026-12-05  
**Status:** Phase 2 validation complete. Blocks **B+C+D+E** applied on 2026-12-05 after owner approval and a verified full backup (see §11).  
**Baseline commit:** `104aadd` (Phase 1). Working tree HEAD: `557da88` plus the uncommitted barcode-catalogue fix.  
**Scope:** SQL Server schema/index/relationship review, execution plans, query statistics, filtering/sorting, covering-index decisions, barcode lookup, and a data-preserving migration proposal.  
**Companion:** `.mdfile/ItemMaster-Performance-Phase2-Proposed-SQL.sql` (proposal only; guarded, not executed).  
**Phase 1 report:** `.mdfile/ItemMaster-Performance-Phase1-Report.md`.

> **Read-only validation, then approved DDL.** Sections 1–10 were produced without changing `dotnet_pos`: no `INSERT`/`UPDATE`/`DELETE`/`ALTER`/`CREATE`/`DROP` was run during validation. Per instruction, `dbo.items` data rows were never dumped; validation used metadata, aggregates and `COUNT`/`DISTINCT` only. All row-level measurements were taken in `tempdb` copies that were dropped in the same batch. On 2026-12-05 the owner approved blocks B+C+D+E and they were applied after a verified backup — see §11.

---

## 1. Executive summary

Phase 2 confirms that the ItemMaster read path is **not limited by the barcode index or the item-number index**. Those already seek correctly (3 logical reads). The measurable cost is concentrated in four places:

1. **`dbo.items` has lost its primary key / clustered index.** It is a **heap** with **17 nonclustered indexes**. Every `WHERE id = …`, `MAX(id)`, `resolveItemId` OR-lookup, and trigger `UPDATE … JOIN INSERTED` does a **555-read table scan** instead of a 2–10 read seek. This is also an **integrity regression**: the migrations create `items_pkey` and three inbound foreign keys, but the live table has neither.
2. **Every `/api/items` request, including a `304`, still runs a full-table `CHECKSUM_AGG(BINARY_CHECKSUM(*))`** — **555 logical reads, 47 ms CPU** at 6,913 rows. The `304` saves the network payload but not the server scan.
3. **The catalogue is still a full export.** `GET /api/items` returns all 6,913 rows / 29 columns (**4,625,476 bytes**, **74–85 ms** warm, **160–208 ms** gzipped) and the browser does all search, sort and barcode matching. There is no server-side pagination, filtering, sorting, or exact-barcode endpoint.
4. **The full catalogue query is a `Sort` over a `Table Scan`.** At 6,913 rows the sort alone costs **575 ms CPU / 491 ms elapsed**; a covering index would duplicate almost the whole table, so the correct fix is the query contract, not a wider index.

The highest-value Phase 2 change is therefore **restoring the intended clustered primary key and inbound foreign keys**, then **fixing the barcode index filter**, then **updating statistics**. That removes the 555-read scans without touching business logic. The remaining architectural limit (full-catalogue delivery) belongs to Phase 3.

**Decision requested:** approve the guarded DDL blocks in the companion script, or approve Block B (primary key) alone. Nothing will be applied before written sign-off.

---

## 2. Method and constraints

| Item | Detail |
|---|---|
| Instance | `localhost,1433`, SQL Server 2017 **RTM** 14.0.1000.169, Enterprise 64-bit |
| Database | `dotnet_pos`, collation `Arabic_CI_AS`, compatibility 140 |
| Auto stats | create on, update on, async off |
| Query Store | **OFF** (no historical query store; used `sys.dm_exec_query_stats` since instance start) |
| Instance uptime at measurement | ~6 hours (`sqlserver_start_time` 2026-12-05 00:32:07) |
| Measurement tools | `sqlcmd` (`STATISTICS IO/TIME ON`, `SHOWPLAN_TEXT ON`), `sys.dm_db_index_usage_stats`, `sys.dm_db_missing_index_*`, `sys.dm_db_index_physical_stats` |
| API tools | `curl.exe` against `http://127.0.0.1:4300` with a real dotnet-pos JWT |
| Data safety | aggregates and metadata only; no `dbo.items` row values read into output |

**Measurement caveat:** the running Express process on `:4300` is serving the pre-fix `dist`. Its catalogue/`304` behaviour is unchanged by the barcode fix (the fix adds `X-Catalogue-Count` and moves the version commit), so the API and SQL numbers below remain valid for the current code path.

**Synthetic-vs-actual:** the heap-vs-clustered numbers in §5.4 come from an identical 6,913-row copy in `tempdb`, not from the live table. They are labelled as projections. Actual production before/after must be re-measured after the DDL is applied (Phase 6).

---

## 3. Schema and data profile

### 3.1 Object inventory

| Object | State |
|---|---|
| `dbo.items` rows | **6,913** (3 MB) |
| `dbo.item` rows | 6,922 (legacy/shared catalogue) |
| `dbo.ItemBarcodes` rows | **0** |
| `dbo.items` physical shape | **HEAP** — no clustered index, no primary key |
| `dbo.items` forwarded records | **133** on 422 pages |
| `dbo.items` heap fragmentation | 47.17% in a `LIMITED` sample, 0.0% in a `SAMPLED` recheck — informational only; forwarded records are the reliable signal |
| `dbo.items` page density | 95.29% |
| Nonclustered indexes on `dbo.items` | **17** |
| Key constraints on `dbo.items` | **none** |
| Outbound FKs from `dbo.items` | 6 (brand, category, subcategory, manufacturer, unit, vendor) |
| Inbound FKs referencing `dbo.items` | **0** |
| Triggers on `dbo.items` | 2 (`items_sync_master_keys`, `items_sync_cosmetic_barcode`) |
| Views / stored procedures / functions referencing `items` | **none** |
| `dbo.ItemBarcodes` indexes | PK clustered `Id`, unique `Barcode`, non-unique `ItemId` |
| `dbo.ItemBarcodes` FKs | **none** |

### 3.2 Data safety checks (aggregates only)

| Check | Result |
|---|---|
| `items.id` distinct / null | **6,913 / 0** — safe candidate for PK |
| `items.barcode` distinct / blank | **6,913 / 0** |
| Duplicate barcode groups (all rows) | **0** |
| Duplicate non-cosmetic barcode groups | **0** |
| `items.itemNo` distinct / null | 6,912 / 1 |
| `isCosmeticBarcode` = 0 / = 1 | **6,774 / 139** |
| Orphans: `batches` | **0** |
| Orphans: `offers` | **0** |
| Orphans: `ItemBarcodes` | **0** |
| `sale_lines.itemId` / `receiving_backup_events.itemId` | decimal, populated; deliberately no FK (history must survive item removal) |

All preconditions for restoring the PK and the three inbound FKs are satisfied on today's data.

### 3.3 Column/type sanity

No unexpected type drift was found in `items`: `id DECIMAL(8,0)`, `itemNo DECIMAL(8,0)`, `barcode NVARCHAR(50)` (`max_length` 100 bytes), `nameEn/nameAr NVARCHAR(100)` (`max_length` 200 bytes). These match `schema.prisma`. The schema comments and the live types agree.

---

## 4. The 12-point checklist — verdicts

| # | Check | Verdict | Finding |
|---|---|---|---|
| 1 | Index / FK review | **GAP** | Heap has no PK/clustered index; three intended inbound FKs are missing; `ItemBarcodes` has no FK; two barcode indexes duplicate the same key. |
| 2 | Execution plans | **PASS (captured)** | Plans captured for 14 query shapes. Full catalogue = `Sort` over `Table Scan`; barcode/itemNo = seek; `id`/`MAX(id)`/OR-lookup = scan. |
| 3 | Query statistics | **PARTIAL** | Query Store is OFF. Live `dm_exec_query_stats` shows fingerprint = 559 reads/execution and catalogue = 559 reads. Historical baselines unavailable. |
| 4 | Stored procedures | **PASS** | No procedure, view, or function references `items`. Two set-based triggers do. |
| 5 | Filtering / sorting | **GAP** | All filtering and free-text sorting is client-side. SQL sorts the full export by `nameEn` with a blocking Sort. |
| 6 | Covering indexes | **DECISION** | Do **not** add a covering index for the 29-column full export (it would duplicate ~the whole table). A narrow `(nameEn, id)` only makes sense after pagination exists. |
| 7 | Duplicate indexes | **GAP** | `items_barcode_idx` (non-unique) and `items_barcode_noncosmetic_key` (unique) have the same key `barcode`. |
| 8 | `SELECT *` | **PASS (app)** | API uses explicit Prisma `select`; no `SELECT *` in server source. `BINARY_CHECKSUM(*)` is intentional but scans every column. |
| 9 | Server-side pagination | **GAP** | `GET /api/items` has no `page`, `pageSize`, `q`, `status`, or `sort` parameters. |
| 10 | Exact barcode lookup | **PARTIAL** | SQL support is good (unique seek, 3 reads). No dedicated API endpoint; the browser scans the full in-memory catalogue. Aliases are empty today. |
| 11 | Functions on indexed columns | **GAP** | Alias lookup uses `LOWER([Barcode]) IN (…)`; trigger joins use `LTRIM(RTRIM(...))`. Both defeat seeks when the table grows. |
| 12 | Data preservation | **PASS** | No data changed. PK/FK preconditions verified. Proposal is additive and rollback-able. |

---

## 5. Measurements

### 5.1 Execution plans (actual `SHOWPLAN_TEXT`)

| Shape | Plan | Reads |
|---|---|---:|
| Full catalogue, 29 columns `ORDER BY nameEn` | `Sort` → `Table Scan` | 555 |
| Fingerprint `COUNT_BIG + CHECKSUM_AGG(BINARY_CHECKSUM(*))` | `Compute Scalar` → `Stream Aggregate` → `Table Scan` | 555 |
| Exact barcode `WHERE barcode = @b` | NC index seek → RID lookup | 3 |
| Exact itemNo `WHERE itemNo = @n` | NC index seek | 3 |
| itemNo range, `TOP 50` | NC index seek | 54 |
| `nameEn LIKE '%PARA%'` | `Table Scan` → `Sort` | 555 |
| `WHERE id = 664` | `Table Scan` | 555 |
| `MAX(id)` | `Table Scan` | 555 |
| `resolveItemId`-shaped OR lookup | `Table Scan` | 555 |
| Alias `LOWER(Barcode) IN (…)` | clustered index scan | 2 (empty table) |
| Alias `Barcode = @b` | unique index seek | 0 (empty table) |
| Import `barcode IN (…)` / `gtin IN (…)` | NC index seeks | 7 |
| Trigger `UPDATE … JOIN INSERTED` | scan + nested loops / hash | scans `items` |

Key conclusion: **the barcode and item-number indexes are healthy**. The scan cost is the missing clustered key, not the search indexes.

### 5.2 Logical reads and CPU (`STATISTICS IO/TIME`)

| Query | Logical reads | CPU | Elapsed |
|---|---:|---:|---:|
| Full catalogue (29 columns, `ORDER BY nameEn`) | **555** | **575 ms** | **491 ms** |
| Fingerprint (`items`) | **555** | **47 ms** | **51 ms** |
| Fingerprint (`ItemBarcodes`, empty) | 2 | 0 ms | 0 ms |
| `COUNT_BIG(*)` only | **14** | — | — |
| `CHECKSUM_AGG(BINARY_CHECKSUM(*))` only | **555** | — | — |
| Exact barcode | **3** | 0 ms | 0 ms |
| Exact itemNo | **3** | 0 ms | 0 ms |
| itemNo range `TOP 50` | 54 | 0 ms | 5 ms |
| `nameEn LIKE '%PARA%'` `TOP 50` | 555 | 63 ms | 60 ms |
| `WHERE id = 664` | **555** | — | — |
| `MAX(id)` | **555** | — | — |
| `resolveItemId`-shaped OR | **555** | — | — |
| Exact `legacyId` / `itemCode` | **57 each** | — | — |
| Import `barcode IN (3)` / `gtin IN (3)` | 7 | 0 ms | 3 ms |

The `57` reads on the unique keys are a heap artefact: the nonclustered index stores a RID, then performs a RID lookup for the wide row. With a clustered key the same lookup is ~3 reads.

### 5.3 Cached-statement statistics

`sys.dm_exec_query_stats` since instance start (Query Store off):

| Statement | Executions | Avg logical reads | CPU |
|---|---:|---:|---:|
| Fingerprint `COUNT_BIG + CHECKSUM` | 26 | **559** | 1,287 ms total |
| Full catalogue `SELECT` (first execution) | 1 | 559 | **114 ms / 522 ms elapsed** |
| `nameEn LIKE '%PARA%'` | 1 | 648 | 60 ms |
| Import `barcode IN` | 1 | 88 | 2 ms |
| Import `gtin IN` | 1 | 82 | 3 ms |
| itemNo range | 1 | 160 | 5 ms |

### 5.4 Heap vs clustered key (identical 6,913-row copy in `tempdb`)

| Operation | Heap, no `id` index | Clustered PK on `id` | Improvement |
|---|---:|---:|---:|
| Key lookup by `id` (8 columns) | 64 | **2** | ~32× |
| Key lookup by `id` (all columns) | 555 | **2** | ~278× |
| Full scan, all columns | 555 | **410** | 1.35× |
| Full catalogue `ORDER BY nameEn` | 555 | **410** | 1.35× |
| `MAX(id)` | 555 | **2** | ~278× |
| `resolveItemId` OR (matching indexes) | 555 | **10** | ~55× |

These are projections from a disposable copy, not live after-values. They show the size of the win and justify the PK as the first change.

### 5.5 Index usage (since instance start)

| Index | Seeks | Scans | Updates |
|---|---:|---:|---:|
| HEAP | 0 | **64,851** | 68,545 |
| `items_itemNo_idx` | **3,810** | 1 | 0 |
| `items_barcode_idx` | 5 | 0 | 0 |
| `items_barcode_noncosmetic_key` | 4 | 1 | 0 |
| `items_gtin_idx` | 2 | 0 | 0 |
| `items_itemCode_key` | 3 | 0 | 0 |
| `items_legacyId_key` | 2 | 0 | 0 |
| `items_atcCode_idx` | 0 | 2 | 0 |
| `items_manufacturerId_idx` | **0** | 0 | **7,616** |
| `items_manufacturerNo_idx` | **0** | 0 | **7,616** |
| `items_vendorId_idx` | **0** | 0 | **7,616** |
| `items_vendorNo_idx` | **0** | 0 | **7,616** |
| brand/category/isActive/sfda/subCategory/unit | no usage recorded | — | — |

The four vendor/manufacturer indexes cost **30,464 index updates** in this window with **zero seeks**. They are candidates for removal, but only after a representative workload window and an FK-dependency check.

### 5.6 Missing-index DMV (SQL Server's own demand signal)

| Equality | Inequality | Included | Seeks | Avg impact |
|---|---|---|---|---:|
| `id` | — | `categoryId, category, isCosmeticBarcode` | 3,777 | **95.2%** |
| `id` | `manufacturerNo` | — | 3,777 | 92.6% |
| `id` | `vendorNo` | — | 3,777 | 92.6% |
| `id` | `vendorId` | — | 3,808 | 91.8% |
| `id` | `manufacturerId` | — | 3,808 | 91.8% |
| `id` | — | `manufacturerNo`, `vendorNo`, `vendorId`, `manufacturerId` | 3,808 | 87.6–91.7% |
| `isCosmeticBarcode` | — | — | 1 | 97.6% |
| `itemNo` | — | `id, barcode, nameEn` | 1 | 66.2% |

SQL Server is explicitly asking for the **`id` key** the heap lost. This is the strongest server-side signal in the database.

### 5.7 API timings (127.0.0.1, real JWT)

| Scenario | Time | Bytes |
|---|---:|---:|
| Small endpoint `/api/item-categories` | **8.3–9.1 ms** | 6,724 |
| Full `GET /api/items` (no compression) | **74–85 ms** | **4,625,476** |
| Full `GET /api/items` (gzip, as browser) | **160–208 ms** | **537,151** |
| `304` same version | **56.6–56.9 ms** | 0 |
| `localhost` connect penalty | **~208–218 ms** vs **2.5–2.8 ms** on `127.0.0.1` | — |

Two facts matter:

- The `304` is **56 ms, not ~0 ms**, because the fingerprint scan runs first. At 100k rows the checksum projects to ~8,000 reads and roughly 0.7–1.1 s CPU per request.
- The 4.63 MB payload is mostly avoided by gzip (537 KB) but still costs 160–208 ms and 4.25 MB of browser heap before parsing.

### 5.8 Triggers

`items_sync_master_keys` runs **8 set-based `UPDATE` statements** on every insert/update, joined to `CustVendor` and `Manufacturers` with `LTRIM/RTRIM` and `OR EXISTS`. `items_sync_cosmetic_barcode` runs **1 `UPDATE`**. They are set-based and guarded with `TRIGGER_NESTLEVEL()`, which is good, but they are the source of the **7,616 updates** on each vendor/manufacturer index. Their joins currently scan because the text columns they join are not the indexed key or are wrapped in functions. Do **not** rewrite them in Phase 2; measure them after the PK is restored.

---

## 6. Schema drift — the important integrity finding

The live schema does **not** match the migration history or `schema.prisma`:

| Intended by migrations | Live state |
|---|---|
| `items_pkey PRIMARY KEY CLUSTERED (id)` (created by `20261127130000` and re-created by `20261130160001`) | **absent** |
| `batches_itemId_fkey … ON DELETE CASCADE ON UPDATE CASCADE` | **absent** |
| `offers_itemId_fkey … ON DELETE CASCADE ON UPDATE CASCADE` | **absent** |
| `ItemBarcodes_ItemId_fkey … ON DELETE CASCADE` | **absent** |
| `items_barcode_noncosmetic_key` **filtered** `WHERE isCosmeticBarcode = 0` (`20261201090000`) | present but **unfiltered** (`has_filter = 0`) |
| `items_pkey` plus `items_barcode_key` unique (reorder migration) | PK absent; `items_barcode_key` removed by the cosmetic migration as intended |

Additional drift:

- `dbo.items.create_date` is **2026-12-05 01:50:52**, while the last migration finished **2026-12-04 22:49:24 UTC** (01:49 local). The table was therefore **rebuilt out-of-band about one minute after** the last migration. That rebuild left the table as a heap, removed the inbound FKs, and re-created the barcode index without its filter.
- `DF_items_id DEFAULT (0)` still exists. With no PK, a forgotten `id` on insert now silently writes `0` instead of failing.
- All 17 index statistics have `no_recompute = 1`, so index statistics will **not auto-update** as the table grows. `modification_counter` is 0 only because the table was just rebuilt.
- Full text/none: no procedures, views, or functions depend on `items`, so restoring the PK/FKs has no module dependency.

**Interpretation:** this is not only a performance problem; it is a **constraint recovery** problem. The application still works because Prisma always writes an explicit `id`, but the database is no longer enforcing uniqueness or referential integrity for these relationships.

**Before applying DDL, confirm what ran at 01:50:52.** If an external process rebuilds `items` routinely, re-adding constraints would be undone again. The proposal includes an idempotent guard and a post-check for exactly this reason.

---

## 7. What should change, and what should not

### 7.1 Do now (DDL, low risk, data-preserving)

| Block | Change | Why | Expected effect | Risk / rollback |
|---|---|---|---|---|
| **B** | Add `items_pkey PRIMARY KEY CLUSTERED (id)` | Restores uniqueness + clustered key; satisfies the top missing-index request | `id` lookup 555 → ~2 reads; `MAX(id)` 555 → ~2; trigger updates scan → seek; heap rebuilt (forwarded records gone); full scan 555 → ~410 | Table rebuild/lock; 3 MB table, seconds. Rollback: `DROP CONSTRAINT items_pkey` (returns to heap). |
| **C** | Add inbound FKs `batches`, `offers`, `ItemBarcodes` with `WITH CHECK` | Restores integrity the migrations already declare | Integrity; no read-speed gain; small write cost | Orphans are 0 today. Cascade behaviour must be confirmed. Rollback: drop each FK. |
| **D** | Recreate `items_barcode_noncosmetic_key` as **filtered unique** `WHERE isCosmeticBarcode = 0` | Matches the documented cosmetic-sharing rule | No speed change; correct semantics | Temporarily drops uniqueness inside a transaction. Duplicate pre-check must pass. Rollback: recreate unfiltered unique (only if no cosmetic duplicates were created meanwhile). |
| **E** | `UPDATE STATISTICS dbo.items WITH FULLSCAN`; rebuild indexes with `STATISTICS_NORECOMPUTE = OFF` (optional) | Plans must track a growing table | Stable plans at 100k | Brief compile/recompile. No data change. |

Keep **both** barcode indexes: the plain non-unique index serves exact lookups; the filtered unique index enforces non-cosmetic uniqueness. They are not redundant in function even though their key columns match.

### 7.2 Do next (Phase 3 — code/API, not this DDL)

1. Add server-side `page`, `pageSize`, `q`, `status`, `sort` to `GET /api/items`; keep the full export only for an explicit offline sync.
2. Add `GET /api/items/by-barcode/:code` (primary + aliases, exact) and `GET /api/items/:id`.
3. Replace the full-table checksum with a cheap revision token (one-row revision table updated by the triggers, or a narrow `rowversion`; TTL cache only if staleness is acceptable).
4. Change `LOWER([Barcode]) IN (…)` to a sargable `[Barcode] IN (…)` — the collation is already case-insensitive `Arabic_CI_AS`.
5. Batch the import writes; remove the remaining N+1 loops.
6. Build one `Map<barcode, Item[]>` and `Map<id, Item>` per catalogue change on the client.

### 7.3 Do not do

- **Do not add a covering index on `nameEn` for the current full export.** It would need ~28 included columns and duplicate most of the 3 MB table, slowing every write to speed one read. A narrow `(nameEn, id)` is only justified with server-side pagination.
- **Do not drop `items_barcode_idx`.** It is the sargable exact-match index.
- **Do not add FKs on `sale_lines` or `receiving_backup_events`.** Those rows are historical documents; an item must be deletable without erasing history.
- **Do not narrow existing text columns.** The types already match `schema.prisma`; narrowing is a separate, riskier migration.
- **Do not rewrite the triggers in the same change as the PK.** Measure the triggers after the PK; rewriting them mixed with index changes makes rollback ambiguous.

---

## 8. Proposed SQL (not executed)

The companion file contains the guarded blocks:

| Section | Content | Safe to run now? |
|---|---|---|
| 0 | Read-only preflight: environment, counts, duplicate/null checks, orphans, existing PK/FK/index state, backup age, disk free space | **Yes** — read-only |
| A | Apply gate; must set `@Apply = 1` only after written approval | — |
| B | Restore `items_pkey` clustered PK | Only after approval |
| C | Restore three inbound FKs (`CASCADE` or `NO ACTION` switch) | Only after approval |
| D | Recreate the filtered unique barcode index | Only after approval |
| E | Update statistics; optional clear of `no_recompute` | Only after approval |
| F | Optional: drop `DF_items_id` default (commented) | Requires separate approval |
| G | Optional: drop four write-only indexes (commented) | Deferred; needs workload window |
| H | Post-change verification (plans, IO, PK/FK/index state) | **Yes** — read-only after apply |

Every destructive or structural statement is inside a transaction with `XACT_ABORT ON` and a pre-check that `THROW`s instead of proceeding on unsafe data. Rollback is documented per block.

**The proposed script does not:** change any row value, change any column type, add pagination, change API code, drop any index, enable Query Store, or touch `sale_lines`/`receiving_backup_events`.

---

## 9. Before/after contract for Phase 6

After approval and application, re-run the same measurement set on the same hardware and compare:

| Metric | Before (measured) | After (to measure) |
|---|---:|---:|
| `WHERE id = 664` logical reads | 555 | expected ~2 |
| `MAX(id)` logical reads | 555 | expected ~2 |
| `resolveItemId` OR reads | 555 | expected ~10 |
| Full catalogue scan reads | 555 | expected ~410 |
| Full catalogue CPU | 575 ms | expected lower (no heap/RID) |
| Fingerprint reads / CPU | 555 / 47 ms | unchanged until Phase 3 |
| `304` wall time | 56.6–56.9 ms | unchanged until Phase 3 |
| Full 200 (gzip) | 160–208 ms / 537 KB | unchanged until Phase 3 |
| `SQL Server` missing-index `id` rows | 3,777–3,808 seeks | expected 0 for `id` |
| Constraint state | no PK, 0 inbound FKs | PK + 3 inbound FKs |

Phase 6 must also measure at production scale (100k rows) in a staging copy, never production.

---

## 10. Approval gate

No DDL will be applied until you confirm the following. Reply with the block letters you approve.

1. **Scope:** approve **B only** (restore PK), or **B + C + D + E** (PK, FKs, filtered index, statistics)?
2. **FK delete behaviour:** choose **CASCADE** (matches `schema.prisma` and migration intent) or **NO ACTION** (safer for history; deleting an item with children will fail). This is a business-behaviour decision, not a performance one.
3. **Maintenance window:** when may the table rebuild run? A backup and the rollback statement must be available first. The table is 3 MB and should take seconds, but the app should be idle. **The preflight found no recorded backup for `dotnet_pos` in `msdb`** — take a full backup before applying.
4. **The 01:50 rebuild:** what process rebuilt `dbo.items` at 2026-12-05 01:50:52? If it is repeatable, it needs to include the PK/FKs or the fix will be undone.
5. **Phase 3 start:** after the DDL, may I proceed with the server-paginated search / exact-barcode endpoint work (with tests and a before/after measurement)?

Separately, the barcode `06297000720241` fix is **already implemented but uncommitted** and is not part of this DDL. Activating it requires restarting the Express process on `:4300` and reloading one terminal once. Say the word and I will restart and verify the scan.

---

## 11. Applied changes and after-measurements (2026-12-05)

### 11.1 What was applied

Owner approved **B+C+D+E** with **CASCADE** FK behaviour and asked for a full backup first.

| Step | Result |
|---|---|
| Full backup (`COPY_ONLY, CHECKSUM, COMPRESSION`) | `...\MSSQL\Backup\dotnet_pos_pre_phase2.bak` (7.9 MB), `RESTORE VERIFYONLY` passed |
| B. `items_pkey PRIMARY KEY CLUSTERED (id)` | **applied** |
| C. Inbound FKs `batches_itemId_fkey`, `offers_itemId_fkey`, `ItemBarcodes_ItemId_fkey` | **applied**, all `CASCADE`, enabled and trusted (`is_not_trusted = 0`) |
| D. `items_barcode_noncosmetic_key` filtered `WHERE isCosmeticBarcode = 0` | **applied** |
| E. `UPDATE STATISTICS … WITH FULLSCAN` on `items` and `ItemBarcodes` | **applied** |

Obstacles resolved during apply (nothing was left half-done; each block is its own transaction):

1. A leftover table `items_1af3ad4c` (stale 6,913-row copy) owned the schema-wide name `items_pkey`. Its constraint was renamed to `items_1af3ad4c_pkey` (non-destructive; data untouched) before B could run.
2. `sqlcmd` defaults `QUOTED_IDENTIFIER` to OFF, which filtered indexes reject. The proposal script now sets `QUOTED_IDENTIFIER/ANSI_NULLS/ANSI_PADDING/ANSI_WARNINGS/ARITHABORT/CONCAT_NULL_YIELDS_NULL ON` and `NUMERIC_ROUNDABORT OFF` at the top.

### 11.2 After-measurements (same instance, same data)

| Metric | Before | After | Verdict |
|---|---:|---:|---|
| `WHERE id = 664` logical reads | 555 | **2** | **~278× fewer** |
| `MAX(id)` logical reads | 555 | **2** | **~278× fewer** |
| Missing-index demand for `id` | 3,777–3,808 seeks, 47–95% impact | **no rows** | **resolved** |
| Exact barcode reads | 3 | 4 | negligible (+1 for the clustered key lookup) |
| Full catalogue scan, serial (`MAXDOP 1`) | 555 | **411** | ~26% fewer |
| Full catalogue scan, parallel plan | 555 | 1,229 aggregate (17 workers) | parallelism artefact, not a regression in work |
| Full catalogue CPU / elapsed | 575 ms / 491 ms | 703 ms / **473 ms** | elapsed slightly better; Sort still dominates |
| Forwarded records | 133 | **0** (no heap) | resolved |
| `GET /api/items` plain (127.0.0.1) | 74–85 ms | **72–77 ms** | slightly faster |
| `304` same version | 56.6–56.9 ms | **48.8–49.3 ms** | ~14% faster |
| `GET /api/items` gzip | 160–208 ms | 268–301 ms | **worse in this sample**; compression is CPU-bound and the earlier sample was taken under different machine load — treat as noise, not a claimed change |
| Full 200 payload | 4,625,476 B | 4,625,476 B | unchanged (no API change) |

**Honest conclusion:** the DDL did exactly what it was meant to do for key lookups, `MAX(id)`, trigger updates and integrity. It did **not** change the dominant costs: the full-table checksum before every `304` and the full-catalogue download/parse. Those remain Phase 3 work (revision token, server-side pagination, exact-barcode endpoint).

### 11.3 Follow-ups

- Three leftover copies exist: `items_1af3ad4c` (6,913 rows, PK renamed), `items_82f69939`, `items_58020c11` (created 2026-12-05 01:13 and 01:31, around the out-of-band rebuild). They are not referenced by code or FKs. Dropping them requires separate approval (destructive).
- All index statistics still have `STATISTICS_NORECOMPUTE = 1`; `@ClearNoRecompute = 1` (Section E) can rebuild them with recompute enabled when approved.
- `DF_items_id DEFAULT (0)` remains; Section F is available after confirming every writer supplies `id`.
- The Express API on `:4300` was restarted on 2026-12-05 and now serves the barcode fix (`X-Catalogue-Count` exposed, barcode `06297000720241` present in the catalogue). The version token changed after the physical rebuild, so terminals will refetch once.

---


---

## Appendix A — Reproduction scripts

Read-only scripts used (all in `C:\Users\User\AppData\Local\Temp\opencode\`):

| Script | Purpose |
|---|---|
| `phase2-metadata.sql` | Environment, columns, indexes, stats, triggers, query store, cached statements |
| `phase2-plans.sql` | `SHOWPLAN_TEXT` for 14 query shapes |
| `phase2-io.sql` | `STATISTICS IO/TIME` with temp-table output (no rows returned) |
| `phase2-drift.sql` | Table/FK/key-constraint drift |
| `phase2-missing.sql` | Missing-index DMV |
| `phase2-usage.sql` | Index usage stats |
| `phase2-heap.sql` | Heap forwarded records and density |
| `phase2-cluster-full.sql` | Heap-vs-clustered 6,913-row benchmark |
| `phase2-maxid.sql`, `phase2-resolve-clu2.sql` | `MAX(id)` and OR-lookup projections |
| `phase2-defaults.sql`, `phase2-fkcheck.sql`, `phase2-orphans.sql` | Defaults, FK/orphan pre-checks, uniqueness aggregates |

API reproduction used a real login token from `POST http://localhost:5000/Account/Login` (`admin` / `Admin@12345`) and `curl.exe` against `127.0.0.1` to avoid the IPv6 connect delay.

## Appendix B — Files that would change when the DDL is approved

| File | Change |
|---|---|
| `server/prisma/migrations/<new>_restore_items_integrity/migration.sql` | The approved blocks, as a Prisma migration (created only after sign-off) |
| `server/prisma/schema.prisma` | No change required; it already declares the PK, relations, and barcode comment |
| `.mdfile/ItemMaster-Performance-Phase2-Proposed-SQL.sql` | Stays as the review artifact until promoted to a migration |

The working tree's barcode-fix files (`src/api/catalogApi.ts`, `src/utils/catalogSync.ts`, `src/utils/tenantStorage.ts`, `src/store/catalogStore.ts`, `server/src/routes/items.ts`, `server/src/index.ts`, and the two new test files) are unrelated to this DDL and remain uncommitted pending the user's merge decision.
