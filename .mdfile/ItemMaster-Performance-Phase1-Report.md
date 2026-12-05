# ItemMaster End-to-End Performance Audit — Phase 1 (Read-Only)

**Date:** 2026-12-05  
**Status:** Phase 1 complete. No source, schema, or data changes made. No SQL script executed.  
**Baseline commit:** `104aadd` (prior performance pass)  
**Scope:** React Item Master + POS scan path, the API that serves the catalogue, and the SQL Server tables/plans behind it.

---

## 1. Executive summary

The module is not limited by React rendering any more. After `104aadd`, the Item Master list is paginated to 50 DOM rows, the filter is deferred, and per-row movement totals are precomputed. Those changes removed the obvious UI jank at 6,913 rows.

The remaining ceiling is **architectural**: every terminal still downloads, parses, indexes, and persists the entire item catalogue in the browser. At the current 6,913 rows that is **4.27 MB of localStorage** (~617 bytes/row). A 100,000-row catalogue therefore projects to **~61.7 MB**, far beyond the ~5 MB localStorage quota and far beyond what should be parsed on a till at boot.

On the server, the read path is also doing more work than it needs to:

- Every `/api/items` request runs a full-table `CHECKSUM_AGG(BINARY_CHECKSUM(*))` fingerprint before it can answer **304** — 555 logical reads and 47–78 ms CPU at only 6,913 rows.
- `dbo.items` is a **heap with no clustered index/PK**. The catalogue query is a `Sort` over a `Table Scan`; it cannot seek by name and every nonclustered lookup needs a RID lookup.
- 17 nonclustered indexes are maintained on every write, including two overlapping barcode indexes and four indexes with **zero seeks but 7,616 updates each**.

At 100,000 rows the client-side algorithms measured in the synthetic benchmark become cashier-visible: exact scan lookup 56 ms, barcode-prefix suggestions 81 ms per keystroke, search-text rebuild 259 ms, filter 35 ms — before React renders anything.

**Conclusion:** Phase 1 recommends changing the catalogue delivery model (server pagination/search/exact-barcode lookup, with the full offline copy only as an explicit bounded sync) before adding more indexes or memoisation. Index and query fixes are still worthwhile, but they cannot remove the browser memory/persistence ceiling.

---

## 2. Stack reconciliation (important)

The request described the stack as React + ASP.NET Core + EF Core + SQL Server. The implemented paths are:

| Layer | Actual implementation | Role in ItemMaster |
|---|---|---|
| Browser | React 18 + Vite + Zustand + MUI | Item Master list/form, POS scan and suggestions |
| ItemMaster API | **Express 4 + Prisma** (`Pharmacy-App/server`) | `GET /api/items`, `POST /api/items/import`, masters APIs |
| Database | SQL Server 2017, `dotnet_pos` | `dbo.items`, `dbo.ItemBarcodes`, `dbo.item` |
| ASP.NET Core | `F:\SOURCE\React\dotnet-pos` (.NET/EF Core) | POS checkout (`/Pos`), commission and shift; **no ItemMaster endpoints** |

So the ItemMaster read/write path is **Express + Prisma**, not ASP.NET Core/EF Core. The ASP.NET Core service is audited only where the POS scan/checkout path touches items (`PosController`). This matters because recommendations for EF Core (`AsNoTracking`, compiled queries) do not apply to `/api/items`; the Prisma path needs different changes.

Authentication is enforced in Express: `requireAuth` is mounted on `/api` before every router (`server/src/index.ts:52`), `requireTenant` follows (`:54`), and `POST /api/items/import` additionally uses `requireAdmin` (`server/src/routes/items.ts:304`).

**Measurement limitation:** the open browser tab was logged out (`localStorage` empty, no session token), so a fresh live browser/API measurement was not possible in this session without credentials. The API and browser figures below are the prior measured values from `104aadd` plus SQL Server measurements and clearly labelled synthetic projections. They are sufficient to rank root causes; Phase 6 will re-measure with a logged-in terminal.

---

## 3. Measured baseline

### 3.1 SQL Server facts

| Item | Value |
|---|---|
| Version | SQL Server 2017 (RTM) 14.0.1000.169, Enterprise 64-bit |
| Database | `dotnet_pos` |
| Collation | `Arabic_CI_AS` (case-insensitive, accent-sensitive) |
| `dbo.items` rows | 6,913 |
| `dbo.item` rows | 6,922 |
| `dbo.ItemBarcodes` rows | **0** |
| `dbo.pos` rows | 36 |
| `dbo.items` storage | 3 MB |
| `dbo.items` physical shape | **HEAP** — no clustered index, no primary key |
| Nonclustered indexes on `dbo.items` | **17** |
| Triggers on `dbo.items` | 2 (`items_sync_master_keys`, `items_sync_cosmetic_barcode`) |

### 3.2 SQL logical reads and time

| Query | Logical reads | CPU | Elapsed |
|---|---:|---:|---:|
| Catalogue fingerprint (`COUNT_BIG` + `CHECKSUM_AGG(BINARY_CHECKSUM(*))` on `items`) | **555** | **47–78 ms** | **51 ms** |
| Fingerprint on `ItemBarcodes` (empty) | 2 | 0 ms | 0 ms |
| Full catalogue SELECT (30 columns, `ORDER BY nameEn`) | **555** | **78 ms** | **~455 ms** (via `sqlcmd`) |
| Exact barcode lookup (`WHERE barcode = @b`) | **3** | 0 ms | 0 ms |
| Three-code `IN` lookup | 9 | 0 ms | 0 ms |

Plan for the full catalogue (`SET SHOWPLAN_TEXT`):

```text
|--Sort(ORDER BY:([dotnet_pos].[dbo].[items].[nameEn] ASC))
     |--Table Scan(OBJECT:([dotnet_pos].[dbo].[items]))
```

Plan for exact barcode: index seek on `items_barcode_idx` (or the duplicate unique barcode index), 3 logical reads. Barcode lookup itself is currently fine.

### 3.3 API and browser figures (from `104aadd` measurement)

| Scenario | Result |
|---|---:|
| Unchanged catalogue (`?v=` matches) | **304 in ~36–49 ms, 0 bytes** |
| Cached 200 (rows unchanged in process cache) | **~140–170 ms, 537 KB gzip** |
| Cold terminal sync (download + parse + merge + persist) | **430 ms** |
| Items localStorage key | **4,269,279 bytes / 6,922 rows ≈ 617 B/row** |
| Unauthenticated `/api/items` | 401 in ~214 ms (cold; not a DB baseline) |

### 3.4 Synthetic client benchmark — current algorithms

Script: `C:\Users\User\AppData\Local\Temp\opencode\bench-itemmaster.mjs`  
These are clearly labelled projections. The 6,913-row case mirrors the real algorithms; the 100,000-row case is the same code with synthetic rows.

| Operation | 6,913 rows | 100,000 rows | Scales |
|---|---:|---:|---|
| `findItemsByBarcode` (exact scan, primary) | 5.6 ms | **56.0 ms** | linear |
| `findItemsByBarcode` (exact scan, alias) | 4.4 ms | **48.2 ms** | linear |
| POS suggestions (name query) | 1.9 ms | **22.5 ms** | linear |
| POS suggestions (barcode-prefix query) | 9.4 ms | **81.5 ms** | linear |
| Item Master `buildSearchText` (once per catalogue change) | 18.9 ms | **258.6 ms** | linear |
| Item Master filter (name query over search text) | 2.4 ms | **34.6 ms** | linear |
| Synthetic JSON (minimal fields only) | 1.31 MB | 19.25 MB | linear |

The real persisted row is ~617 bytes, not the minimal synthetic ~190 bytes, so the production-sized projection at 100k is **~61.7 MB**, not 19.25 MB. The benchmark is valid for algorithm scaling, not for payload size.

---

## 4. Root causes ranked by impact

### R1 — The browser owns the whole catalogue (dominant, architectural)

**Evidence**

- `GET /api/items` returns every row with no pagination, search, status filter, or sort parameter (`server/src/routes/items.ts:225-302`). It selects 29 columns (`:245-255`) and stringifies the entire response (`:259-298`).
- The client maps every row and calls `upsertImportedItems` (`src/utils/catalogSync.ts:54-58`).
- The catalogue is persisted in localStorage under a tenant-scoped `:items` key; measured size 4.27 MB / 6,922 rows.
- `src/utils/tenantStorage.ts` has a quota guard, so at 100k the write fails rather than crashing, but the terminal is then stranded on the old copy.

**Impact**

- First boot and every catalogue change: download + JSON.parse + merge + re-stringify + localStorage write.
- Memory: the whole catalogue and a search index exist in every tab.
- At 100k: ~61.7 MB payload projection; a ~5 MB quota makes persistence impossible. This cannot be fixed by indexes or memoisation.
- POS suggestion and scan algorithms are O(n) over the same array (R4).
- Every terminal must hold all barcodes in memory, which directly conflicts with the Phase 5 requirement.

**Rank:** #1. Fix by changing the delivery contract.

---

### R2 — Full-table fingerprint runs before every 304

**Evidence**

`catalogueVersion()` (`server/src/routes/items.ts:205-220`) runs:

```sql
SELECT COUNT_BIG(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM [dbo].[items]
SELECT COUNT_BIG(*), CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM [dbo].[ItemBarcodes]
```

before the version comparison (`:227-239`). Even when the response is a 304, this scan has already happened.

Measured: 555 logical reads, 47–78 ms CPU at 6,913 rows.

**Impact**

- Linear in row count and column count. At 100k rows: **~8,000 logical reads and ~0.7–1.1 s CPU** before a 304 can be sent.
- It defeats part of the purpose of the 304 optimisation: the terminal saves the download but the server still reads the whole table.
- Any change to any column changes the checksum, which is correct but expensive.

**Rank:** #2. Fix with a cheap revision token (dedicated version row updated by trigger, or a narrow `rowversion`/`updatedAt`-style column) or a bounded TTL cache.

---

### R3 — `dbo.items` is a heap; catalogue query is Scan + Sort

**Evidence**

- `sys.indexes` shows `NULL / HEAP`, no clustered index or PK.
- Plan: `Sort` over `Table Scan` for `ORDER BY nameEn`.
- No index on `nameEn`; the only name-related access is a full scan.
- 555 logical reads for the catalogue select, plus a sort of all rows.
- Every nonclustered lookup on a heap needs a RID lookup to fetch the remaining columns.

**Impact**

- At 100k: ~8,000 logical reads and a sort of 100k rows per full catalogue request.
- Insert/update cannot use a stable clustering key; fragmentation and forwarded records are possible (not measured but a known heap risk).
- `ORDER BY nameEn` is the default catalogue order, so this is on the hot path.

**Rank:** #3. Fix with a clustered key plus a covering/name index, after deciding the paginated query shape.

---

### R4 — O(n) client lookups on every scan, keystroke, and form change

**Evidence**

- `findItemsByBarcode` filters every item and calls `itemCodes()` for each (`src/store/catalogStore.ts:246-252`); `itemCodes` allocates and de-duplicates an array (`src/utils/itemMaster.ts:239-243`).
- `itemById` is `items.find(...)` (`catalogStore.ts:262`).
- POS suggestions filter the whole catalogue on every keystroke (`src/components/POS/POSPage.tsx:99-110`).
- Item Master filter loops all items (`ItemMasterPage.tsx:181-200`), after a full search-text rebuild (`:123-152`).
- `validateItemForm` runs `codeOwners` over all items on each form change (`ItemMasterFormDialog.tsx:103-105`, `itemMaster.ts:382-416`).
- Movement totals loop all items (`ItemMasterPage.tsx:165-179`), and the list sorts the full matched set (`:194-198`).

**Impact (benchmark)**

- Exact scan: 5.6 → 56 ms.
- Barcode-prefix suggestions: 9.4 → 81.5 ms per keystroke.
- Search-text rebuild: 18.9 → 259 ms whenever items/masters change.
- Filter: 2.4 → 34.6 ms per deferred keystroke.
- On a low-end till CPU, multiply by roughly 2–4×.

**Rank:** #4. Fix with a `Map<barcode, Item[]>` and `Map<id, Item>` built once per catalogue change, and a server-side search for large catalogues.

---

### R5 — POS scan waits for the ERP request before the local lookup

**Evidence**

`cartStore.scan` (`src/store/cartStore.ts:280-340`):

- Loops `lookupCodes` and `await erpApi.getErpItemByBarcode(code)` first (`:304-317`).
- Only after that does it call the local `findItemsByBarcode` (`:319-325`).

**Impact**

- Every scan pays a network round trip (and potentially a server ERP lookup) before a local item can be added.
- If the ERP is slow, the till is slow even though the item is already in the local catalogue.
- Keyboard-wedge scanners feel this directly.

**Rank:** #5. Fix with local-first resolution, then background ERP reconciliation. Preserve the existing fallback and barcode/alias semantics.

---

### R6 — Import writes are sequential per row, with triggers and index maintenance

**Evidence**

- First loop upserts each app row: `prisma.item.update/create` per row (`server/src/routes/items.ts:597-666`).
- Alias replacement is `DELETE` + one `INSERT` per code (`replaceAliases`, `:119-131`), called per row (`:663-665`).
- Second loop upserts each `.NET item` row (`:668-689`).
- Manual cross-database snapshots and reverse-order rollback (`:588-594`, `:690-724`).
- Every write fires both triggers and maintains 17 nonclustered indexes.

**Impact**

- Import time grows linearly with row count and is dominated by round trips and per-row index/trigger work.
- No set-based `MERGE`/`CREATE TABLE` staging path; the snapshot/rollback approach is safe but expensive.
- At 100k rows this becomes a long-running, all-or-nothing operation.

**Rank:** #6. Fix with bounded batches, set-based alias replacement, and a staging/`MERGE` path; keep rollback semantics.

---

### R7 — Index bloat: duplicate barcode indexes and write-only indexes

**Evidence (usage since last SQL restart)**

| Index | Seeks | Updates |
|---|---:|---:|
| `items_itemNo_idx` | 3,808 | 0 |
| `items_barcode_idx` | 3 | 0 |
| `items_barcode_noncosmetic_key` (unique) | 3 | 0 |
| `items_manufacturerId_idx` | 0 | **7,616** |
| `items_manufacturerNo_idx` | 0 | **7,616** |
| `items_vendorId_idx` | 0 | **7,616** |
| `items_vendorNo_idx` | 0 | **7,616** |
| `items_atcCode_idx`, `brandId`, `categoryId`, `gtin`, `isActive`, `sfdaRegistrationNo`, `subCategoryId`, `unitId` | 0 | 0 |
| `items_itemCode_key`, `items_legacyId_key` | 2 / 1 | 0 |

- `items_barcode_idx` and `items_barcode_noncosmetic_key` are both plain indexes on `barcode`; one is redundant.
- `items_barcode_noncosmetic_key` is **not filtered**, despite the schema comment claiming a filtered unique index for non-cosmetic rows (`server/prisma/schema.prisma:200-207`).
- Four master-key indexes have zero seeks and 7,616 updates — pure write overhead in this workload window.

**Impact**

- Every import/update maintains 17 indexes, including four that are never read.
- Duplicate barcode indexes double barcode write cost and confuse plan choice.
- The unfiltered unique barcode index may not match the intended cosmetic-sharing rule.

**Rank:** #7. Fix only after a representative workload window and an index dependency check; dropping indexes is destructive and needs approval/backup.

---

### R8 — Non-sargable alias lookup (`LOWER([Barcode])`)

**Evidence**

`aliasOwners` builds `WHERE LOWER([Barcode]) IN (...)` (`server/src/routes/items.ts:107-117`). The column collation is `Arabic_CI_AS`, so the comparison is already case-insensitive; `LOWER` prevents an index seek on `ItemBarcodes_Barcode_key`.

**Impact**

- Currently harmless because `ItemBarcodes` is empty (0 rows).
- If aliases grow to tens of thousands, every import conflict check scans the alias table per 500-code chunk.

**Rank:** #8. Fix by removing `LOWER` (safe under the current CI collation) or adding a persisted normalized column if a CS collation is ever used.

---

### R9 — Persistence cost and quota ceiling

**Evidence**

- The catalogue is stored as one JSON string; measured 4.27 MB / 6,922 rows.
- Every catalogue merge re-stringifies the whole array and writes it.
- `tenantStorage` has a quota guard; at 100k the write cannot succeed.

**Impact**

- Boot and import are dominated by JSON serialization and localStorage I/O.
- At 100k, offline persistence fails; the terminal can still run in memory for the session but loses the catalogue on reload.
- This is a consequence of R1, not an independent fix.

**Rank:** #9. Solved by R1 (server pagination or bounded offline slice).

---

### R10 — Adjacent: ASP.NET Core POS checkout is N+1 per line

**Evidence**

`PosController.Create` (`F:\SOURCE\React\dotnet-pos\Controllers\PosController.cs:182-209`):

- `_db.Items.FirstOrDefaultAsync(i => i.Code == line.Barcode)` per line (`:190`).
- `ComputeCommission(item.Id, ...)` per line (`:197`).
- No `AsNoTracking` on reads; `Include` on sales list (`:100-113`) without pagination.

**Impact**

- A 50-line sale issues at least 100 queries before `SaveChangesAsync`.
- Not on the ItemMaster page, but it is the same item domain and will scale with basket size.

**Rank:** #10 (adjacent). Fix with a batched item lookup and a batched commission query.

---

## 5. Scaling analysis to 100,000 items

These are projections from the measured linear behaviour, not live 100k measurements.

| Dimension | 6,913 rows (measured) | 100,000 rows (projected) | Notes |
|---|---:|---:|---|
| Persisted catalogue (617 B/row) | 4.27 MB | **~61.7 MB** | Exceeds ~5 MB localStorage quota |
| Catalogue payload (minimal synthetic) | 1.31 MB | 19.25 MB | Real payload larger; gzip helps transfer, not parse/memory |
| Checksum fingerprint logical reads | 555 | **~8,000** | Linear in rows × columns |
| Checksum CPU | 47–78 ms | **~0.7–1.1 s** | Before a 304 can be sent |
| Full catalogue select logical reads | 555 | **~8,000** | Plus sort of all rows |
| Full catalogue CPU | 78 ms | **~1.1 s** | Excludes transfer/render |
| Exact scan lookup (client) | 5.6 ms | **56 ms** | O(n) + `itemCodes` allocation |
| Barcode-prefix suggestions | 9.4 ms | **81.5 ms** | Per keystroke |
| Search-text rebuild | 18.9 ms | **258.6 ms** | Per catalogue/master change |
| Master filter | 2.4 ms | **34.6 ms** | Per deferred keystroke |

**Implication:** at 100k, even a perfect SQL index cannot make the current browser model acceptable, because the terminal must still parse and hold ~62 MB. The delivery model must change first.

---

## 6. What is already good (keep it)

- Item Master paginates the DOM to 50 rows with selectable 25/50/100/250 (`ItemMasterPage.tsx:98`, `:202-207`). This removed the 6,900-row render cost.
- Search is deferred with `useDeferredValue` (`:86-87`), so typing stays responsive while filtering runs.
- Search text is precomputed once per catalogue change (`:123-152`); movement totals are grouped once (`:154-179`).
- Manufacturer/vendor/dosage maps are memoised (`:104-119`).
- Server returns a DTO projection, not `SELECT *` (`items.ts:245-255`).
- ETag + `X-Catalogue-Version` + `?v=` produce a true 0-byte 304 (`items.ts:227-239`, `catalogApi.ts:56-66`).
- In-process body cache avoids re-stringifying an unchanged catalogue (`items.ts:203`, `:240-243`, `:297`).
- gzip is enabled (`server/src/index.ts:46`).
- The items persistence key was split from the rest of the store, so catalogue writes do not rewrite every other store.
- Exact barcode SQL lookup is an index seek (3 logical reads).
- The Item Masters (categories/units/brands/locations) screen is small: max ~297 rows, filter memoised (`ItemMastersPage.tsx:85-119`). Not a bottleneck.

---

## 7. Proposed SQL for Phase 2 (delivered separately, not executed)

The companion file is:

`F:\SOURCE\React\Pharmacy-App\.mdfile\ItemMaster-Performance-Phase1-Proposed-SQL.sql`

It contains, as commented proposals with pre-checks and rollback notes:

1. **Read-only validation queries** (row counts, index usage, duplicate barcode pre-check, filtered-index pre-check, plan capture).
2. **Catalogue covering index** on `nameEn` with the 29 selected columns included, to remove the Sort/Table Scan. Caveat: wide index, real write cost; best applied only after the paginated query shape is chosen.
3. **Narrow `nameEn` alternative** (`nameEn, id`) for a paginated endpoint, with key lookups only for the requested page.
4. **Clustered-key decision** (PK/clustered `id`) to remove RID lookups and give the heap a stable order. This rewrites the table and must be a separate, approved migration.
5. **Duplicate barcode index cleanup** — drop `items_barcode_idx` after confirming no dependency, keeping one barcode index.
6. **Filtered unique barcode index correction** — recreate `items_barcode_noncosmetic_key` with `WHERE isCosmeticBarcode = 0`, after a duplicate pre-check. This aligns SQL with the documented cosmetic-sharing rule.
7. **Write-only index cleanup** — drop/consolidate `manufacturerId`, `manufacturerNo`, `vendorId`, `vendorNo` indexes only after a representative workload window and dependency check.
8. **Trigger/index review queries** for `items_sync_master_keys` and its `CustVendor`/`Manufacturers` joins.
9. **Post-change measurement queries** (`STATISTICS IO/TIME`, plan capture) for before/after evidence.

No script in that file has been run. Index drops and table rewrites are destructive and require explicit approval, a backup, and a maintenance window.

---

## 8. Phase 2–6 recommendations

### Phase 2 — SQL and relationships (highest-value first)

1. **Decide the catalogue access contract before indexing.** Add:
   - `GET /api/items?page=&pageSize=&q=&status=&sort=` (server-filtered, server-paginated, stable order).
   - `GET /api/items/by-barcode/:code` (exact match, primary + aliases).
   - `GET /api/items/:id` (single item detail).
   Keep the full export only for an explicit offline/sync action with a hard row cap.
2. **Replace the full-table checksum with a cheap revision token.** Options, in order of preference:
   - A one-row `catalog_revision` table updated by the existing triggers.
   - A narrow `rowversion`/`updatedAt`-style column and `MAX(...)`/`CHECKSUM_AGG` over it.
   - A bounded TTL cache if a small staleness window is acceptable.
3. **Index for the chosen query shape**, not for the current full scan. A paginated `nameEn` query needs `(nameEn, id)` plus key lookups; a full export needs the covering index.
4. **Add a clustered key to `items`** (PK on `id` if safe) or explicitly keep the heap and document why. A heap with 17 nonclustered indexes is the worst of both worlds.
5. **Remove duplicate/unused indexes** after measurement. Do not drop based on a short window alone.
6. **Fix the filtered unique barcode index** so cosmetic sharing and non-cosmetic uniqueness match the documented rule.
7. **Review the two triggers.** They are set-based, but they run on every row write and join `CustVendor`/`Manufacturers` with `LTRIM/RTRIM` and `OR EXISTS`. Ensure the join keys are indexed and the trigger does not update rows unnecessarily.
8. **Check all FK/relationship indexes** used by joins (brand, category, manufacturer, unit, vendor) and confirm the app actually queries them.

### Phase 3 — API/query layer

1. Express/Prisma:
   - Add server-side pagination/search/status/sort and exact-barcode lookup.
   - Keep DTO projection; never return all columns.
   - Add `CancellationToken`-equivalent abort handling (the client already passes `AbortSignal`; the server should stop work when the request is aborted).
   - Cache masters (categories, units, brands, vendors, manufacturers) with a short TTL and invalidate on write.
   - Replace import N+1 with batched upserts and set-based alias replacement.
2. ASP.NET Core (`dotnet-pos`):
   - `AsNoTracking()` on read paths.
   - Batch the per-line item lookup (`WHERE Code IN (...)`) and the per-line commission lookup.
   - Paginate the sales list.
3. Avoid N+1 everywhere; measure round trips, not just CPU.

### Phase 4 — React

1. Move Item Master to server-side pagination/filtering once the API exists; keep the 50-row DOM window.
2. Build `Map<barcode, Item[]>` and `Map<id, Item>` once per catalogue change; use them in `findItemsByBarcode`, `itemById`, and POS suggestions.
3. Keep `useDeferredValue` and the precomputed search text; add a debounce only if measurements show it helps on top of deferral.
4. Lazy-load item detail (dialog) instead of passing the whole catalogue; pass only the fields the dialog needs.
5. Keep `React.memo`/`useMemo` only where profiling proves a win; do not add them speculatively.
6. Add explicit loading/empty/error states for the new async endpoints.

### Phase 5 — 100k barcode performance

1. Exact-match endpoint with a unique index; no full-catalogue scan.
2. Local-first scan: resolve from the in-memory `Map` immediately, then reconcile with ERP in the background.
3. Keep multiple barcodes per item and multiple units; do not change business rules.
4. Keyboard-wedge scanners: handle Enter without waiting for a network call; keep the existing dropdown for manual search.
5. Do **not** load all barcodes into the browser for the server-paginated mode; load aliases only for the visible page or on demand.
6. If an offline mode is still required, cap it (e.g. a defined subset) and make the cap explicit in the UI.

### Phase 6 — Before/after measurement

Use realistic 100k data in a staging copy, never production. Measure:

- Initial boot: cold sync time, 304 time, parsed rows, localStorage bytes, JS heap.
- Search: keystroke-to-rows latency at 1, 2, 4, 8 characters.
- Barcode: scan-to-cart latency, exact-match SQL reads, alias-match reads.
- API: 304, cached 200, cold 200, paginated page, search, barcode; p50/p95.
- SQL: `STATISTICS IO/TIME`, logical reads, CPU, elapsed for each query.
- Browser rendering: React commit time, long tasks, dropped frames during typing/scan.

Publish a single before/after table with the same hardware, same data, and the same queries.

---

## 9. Approval gate

No code, schema, or data change will be made until Phase 1 is approved.

Please confirm:

1. **Catalogue delivery model** — is the target a server-paginated/hybrid catalogue, or must every terminal keep the full catalogue offline? This decides whether R1 is fixed by pagination or by a bounded offline slice.
2. **100k target** — is 100,000 items the real production target for this deployment, or a design ceiling?
3. **Schema changes** — approve in principle the clustered key and filtered barcode index, or keep the heap and only add indexes?
4. **Maintenance window** — when can destructive index/table changes be applied (backup + rollback plan required)?
5. **Measurement access** — provide a logged-in terminal (or a safe test account) for live browser/API before/after numbers.

After approval, Phase 2 starts with the read-only validation queries and a proposed migration, still without applying anything until you sign off on the specific script.
