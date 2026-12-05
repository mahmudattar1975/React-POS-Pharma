# Item read performance test — 2026-12-05

Measured against the running `:4300` server (new build) while the cosmetic bulk load was
still inserting in the background, so rebuild timings are pessimistic vs. idle. Item count
during the test: 23,276 → 23,354 (final catalogue will be ~31,838).

## Results

| Path | Measured (23.3k items) | Phase-1 baseline (6,913 items) |
|---|---|---|
| Catalogue fingerprint (`CHECKSUM_AGG(BINARY_CHECKSUM(*))` over `dbo.items` + `ItemBarcodes`) | **163–190 ms per request** | 47–78 ms CPU, 555 logical reads |
| `GET /api/items` rebuild (no cache) | **3.6–5.6 s**, 15.1 MB JSON plain / 1.46 MB gzip | ~2 s, ~4.6 MB plain |
| `GET /api/items?v=…` revalidation | never 304 during test (fingerprint changed under it); cost = fingerprint alone once idle | fingerprint only |
| Browser-side `JSON.parse` of catalogue | 209 ms | — |
| Browser barcode index build (Map, primary+aliases) | 82 ms / 23,400 entries | — |
| Exact barcode lookup (Map) | <0.01 ms avg | — |
| Item Master substring search (client filter) | 21 ms median ('cream', 823 hits) | O(n) scan |
| ERP `GET /api/erp/items/by-barcode/:code` | **502 in 505 ms** | 502 (known) |

## Interpretation

- **Not the hang:** search, exact barcode lookup, JSON parse. All scale linearly and stay
  in the tens-of-ms range at 32k rows.
- **Terminal sync is the risk:** first sync after the load = server rebuild (~5 s at 32k,
  worse) + ~2 MB gzip download + parse + merge + persist of a ~20 MB JSON string into
  localStorage, which will likely exceed browser storage quota (see Phase-1 report).
  A failed persist leaves the terminal refetching instead of answering 304.
- **Fingerprint tax:** every catalogue read — including 304s — pays a full-table
  `CHECKSUM_AGG(BINARY_CHECKSUM(*))` scan (~170 ms at 23k, ~230 ms projected at 32k,
  ~700 ms at 100k). It also competes with POS reads/writes.
- **Cache invalidation:** any item write changes the fingerprint, so *every* terminal
  pays a full rebuild + full download on its next sync. There is no delta sync.
- **ERP scan path:** by-barcode lookup 502s after ~0.5 s; POS must fall back to the
  local catalogue (local-first would avoid the penalty on a unique local hit).

## Recommended fixes (priority order)

1. **O(1) catalogue version:** maintain a singleton version row (count + checksum,
   updated incrementally) from the existing `dbo.items` triggers instead of
   `CHECKSUM_AGG(*)` per request. 304 cost drops to a single-row seek.
2. **Terminal storage:** move the persisted catalogue from localStorage to IndexedDB
   (or server-side search + delta sync by version) before the 32k catalogue syncs to tills.
3. **Rebuild cost:** clustered PK on `dbo.items(id)` + covering index for the catalogue
   payload ordered by `nameEn` (see `ItemMaster-Performance-Phase1-Proposed-SQL.sql`);
   cache the pre-gzipped body per version instead of compressing 15–20 MB per request.
4. **POS scan:** local catalogue first, ERP only on local miss; fix the ERP 502.

## Re-test after load completes (idle, same day)

Record counts in `dotnet_pos`:

| Table | Rows |
|---|---|
| `dbo.items` total | **31,839** |
| — CategoryID 4 (Cosmetics) | 21,558 |
| — CategoryID 44 (Medicated Cosmetics) | 3,507 |
| — CategoryID 39 (Facial Cream) | 0 |
| `dbo.item` (legacy .NET master) | 31,847 |
| `dbo.ItemBarcodes` (aliases) | 150 |

Read timings at 31,839 items, idle database:

| Path | After load (31.8k, idle) | Mid-load (23.3k) | Baseline (6.9k) |
|---|---|---|---|
| Fingerprint query (paid by every GET) | **215–232 ms** | 163–190 ms | 47–78 ms CPU |
| `GET /api/items` rebuild (first after a change) | **4,614 ms** | 3.6–5.6 s | ~2 s |
| `GET /api/items` cache hit | **1,031–1,050 ms** (20.6 MB plain / 1.94 MB gzip) | n/a (kept invalidating) | — |
| `GET /api/items?v=…` → 304 | **224–227 ms** (= fingerprint cost) | n/a | fingerprint only |
| Browser JSON parse | 274 ms | 209 ms | — |
| Browser barcode index build | 106 ms (31,989 entries) | 82 ms | — |
| Item Master substring search | 28 ms median | 21 ms | — |
| ERP by-barcode | 502 in 37 ms (fast-fail now; still broken) | 502 in 505 ms | 502 |

Conclusions unchanged, now quantified at final size: a terminal boot with an unchanged
catalogue pays ~225 ms of pure fingerprint scan before its 304; any catalogue write makes
the next sync a ~4.6 s server rebuild + ~20 MB browser parse/merge/persist (localStorage
quota risk remains the main terminal-side hazard). Search/lookup/parse stay comfortable.

## After fix #1 — trigger-maintained catalogue version (same day)

Implemented: `dbo.CatalogueVersion` singleton (migration
`20261205140000_catalogue_version`) maintained by AFTER triggers on `dbo.items` and
`dbo.ItemBarcodes`; `catalogueFingerprint()` reads that one row and falls back to the
checksum scan when the table is missing. Re-measured idle at 31,839 items:

| Path | Before fix | After fix |
|---|---|---|
| Version check (single-row read) | 215–232 ms (full scan) | **2 ms median** |
| `GET /api/items?v=…` → 304 | 224–227 ms | **7–15 ms (median 8 ms)** |
| `GET /api/items` cache hit | 1,031–1,050 ms | **847–862 ms** |
| `GET /api/items` rebuild (cold) | 4,614 ms | 5,891 ms (cold-start variance) |
| Invalidation probe | — | no-op UPDATE bumped version `cv37→cv55`; stale `?v=` → 200 rebuild, fresh `?v=` → 304 in 10 ms; counts unchanged |

Bug caught by the first re-measure: Prisma returns PascalCase column keys for the new
raw query, so the token was the constant `cvundefined-…` (304 forever, no invalidation).
Fixed with explicit lowercase column aliases and verified end-to-end above. Note the
version counter jumps by more than 1 per write statement because the pre-existing
`items_sync_master_keys` trigger issues nested updates that also fire the bump trigger;
counts stay exact (UPDATE delta is 0), and the token only needs to change, not count.

Remaining costs are now the rebuild/gzip/send path (cache hit ~0.85 s, rebuild ~5 s) and
the terminal-side ~20 MB persist (localStorage quota) — fixes #2/#3 from the audit.

## Server-side search + exact barcode endpoints (same day)

Implemented against the priority list (SQL indexed search / server-side pagination /
exact barcode index / debounce+cancellation / lookup caching):

- `GET /api/items/search?q=&page=&pageSize=` — TOP/OFFSET-FETCH paginated, `total` included.
  Code-shaped queries resolve via per-branch UNION seeks (barcode, itemCode, GTIN prefixes;
  alias-prefix and ItemNo digit-prefix matches pre-resolved to ID lists — in-OR
  `CAST(itemNo) LIKE` and correlated alias EXISTS both forced heap scans, ~1.4–2.6 s).
  Free text falls back to name-contains branches. Page IDs are resolved first, then only
  those rows are fetched. Responses cached per catalogue version (any write bumps it).
- `GET /api/items/by-barcode/:code` — exact primary/GTIN/alias lookup (GTIN `None`
  placeholder excluded), 404 when unknown.
- Index `IX_items_nameEn_id` (nameEn, id) created live (migration
  `20261205150000_items_name_en_index`, 712 ms) for ordered paging — empty-query page 1
  now serves from the index instead of sorting the heap. Barcode/itemCode/GTIN/ItemNo and
  alias-barcode indexes already existed and are used as-is.
- Client (`catalogApi`): `searchItems` / `searchItemsDebounced` (250 ms + AbortSignal) /
  `getItemByBarcode`, with unit tests. The Item Master grid still reads the local catalogue
  (its stock totals are derived from local batches); switching it to the search endpoint is
  a separate regression-tested change. Grid rendering was already paginated client-side.

Measured through HTTP at 31,839 items (first hit / repeat-cached):

| Endpoint | First hit | Cached |
|---|---|---|
| search `q=6281` page 1/2 | 384 / 353 ms | 13 ms |
| search `q=1085` (ItemNo prefix) | 635 ms | — |
| search `q=cream` (name fallback) | 755 ms | — |
| search empty (browse by name) | 7–141 ms | — |
| by-barcode primary / alias / miss | 33 / 33 / 11 ms | — |
| full `GET /api/items` body hash after refactor | identical to pre-refactor (`4b042f…`) | — |

First-hit search cost is dominated by heap lookups for matched rows + plan compiles for
new literal patterns on this VM; the remaining structural lever is the clustered PK on
`dbo.items(id)` (Phase-1 proposed SQL §3, table rewrite — separate approval).
