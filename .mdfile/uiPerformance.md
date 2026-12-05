 # TASK: Optimize ItemMaster Search Performance
## React Data Grid + ASP.NET Core + EF Core + SQL Server

Act as a Senior React Performance Engineer, ASP.NET Core Architect and SQL Server DBA.

My primary issue is slow searching in the ItemMaster screen.

### Existing architecture
- Frontend: React
- Grid: React Data Grid
- Backend: ASP.NET Core Web API
- ORM: Entity Framework Core
- Database: SQL Server
- Item volume: 100,000+ items
- Multiple barcodes per item: YES
- Barcode scanner: Keyboard input
- ERP application: Multi-company / multi-branch architecture

IMPORTANT: Inspect the existing project and identify actual table names, column names, API endpoints, DTOs, indexes and React Data Grid package before making assumptions.

## PHASE 1 — Trace the search pipeline

Inspect the complete search flow:

1. React search input.
2. Search event handlers.
3. React Data Grid row loading.
4. API request and response.
5. Controller and service.
6. EF Core LINQ queries.
7. SQL Server execution plans.
8. Item barcode lookup.
9. Company and branch filtering.

Identify why searches are slow.

Measure:
- Browser search-to-result time.
- API response time.
- SQL execution time.
- Number of SQL queries per search.
- Rows returned.
- Database logical reads.

Do not modify files yet. Provide findings first.

## PHASE 2 — React search optimization

Implement the following after approval:

1. Debounce text search between 250–350 milliseconds.
2. Do not send API requests for every keystroke.
3. Cancel previous requests using AbortController.
4. Prevent stale responses from replacing newer search results.
5. Implement server-side filtering.
6. Implement server-side pagination.
7. Keep only the current result page in React state.
8. Use stable rowKeyGetter.
9. Keep column definitions stable.
10. Prevent unnecessary component rendering.
11. Avoid unnecessary useEffect dependencies.
12. Avoid repeatedly fetching lookup data.
13. Display loading and error states correctly.

Do not rely on React Data Grid virtualization as a replacement for server-side pagination.

## PHASE 3 — ASP.NET Core optimization

Create or optimize a dedicated ItemMaster search endpoint.

Suggested contract:

GET /api/items/search?q=paracetamol&pageSize=50

Requirements:

- Async database operations.
- CancellationToken propagation.
- AsNoTracking().
- DTO projection.
- Parameterized SQL.
- Server-side filtering and pagination.
- Avoid SELECT *.
- Avoid unnecessary Include().
- Avoid N+1 queries.
- Avoid unnecessary COUNT queries on every keystroke.
- Apply existing authentication and company/branch authorization filters.

Return only fields needed by the search grid.

Suggested response:

{
  "items": [],
  "hasMore": false,
  "nextCursor": null
}

Adapt the response to existing project conventions.

## PHASE 4 — SQL Server search optimization

Inspect actual ItemMaster schema and existing indexes.

Optimize searches for:

1. Item number.
2. Item name.
3. Arabic item name.
4. Barcode.
5. Category.
6. Active/inactive status.

Requirements:

- Use index seeks where appropriate.
- Avoid unnecessary table scans.
- Avoid leading wildcard searches when possible.
- Use prefix matching for item number and name where compatible with existing search requirements.
- Investigate Full-Text Search if true substring or linguistic search is required.
- Create covering indexes only where justified by execution plans.
- Avoid duplicate indexes.
- Preserve existing SQL collation and Arabic search behavior.

Generate index scripts separately. Do not execute schema changes without approval.

## PHASE 5 — Barcode optimization

Barcode lookup must support:

- Exact barcode matching.
- Multiple barcodes per item.
- Multiple units per item.
- Keyboard scanner input.
- Immediate response.
- No downloading all barcodes into browser memory.

Use an indexed exact-match query.

Barcode scanning should not wait for the normal text-search debounce if a complete barcode has already been recognized.

Preserve existing barcode-to-unit and price business rules.

## PHASE 6 — Pagination strategy

Prefer keyset pagination for large datasets where the current sort order permits it.

Example:

WHERE ItemID > @LastItemID
ORDER BY ItemID
OFFSET/FETCH only where page-number navigation is required.

Ensure filtering and ordering are consistent.

Do not implement keyset pagination blindly if it changes existing sorting behavior.

## PHASE 7 — Performance testing

Test with realistic data volumes:

- 100,000 items.
- 300,000 items.
- Multiple barcodes per item.
- Concurrent users.

Compare before and after:

| Metric | Before | After |
|---|---|---|
| Search response time | Measure | Measure |
| SQL execution time | Measure | Measure |
| Logical reads | Measure | Measure |
| API requests per search | Measure | Measure |
| Returned records | Measure | Measure |
| Browser rendering time | Measure | Measure |

Proposed targets:
- Search API: p95 under 300 ms.
- Exact barcode lookup: p95 under 100 ms.
- Debounce: 300 ms.
- Result page: 50 records maximum by default.

These are targets, not guaranteed results.

## SECURITY AND ERP RESTRICTIONS

1. Preserve multi-tenant isolation.
2. Never remove companyId or branch authorization filters.
3. Do not expose other companies' items.
4. Do not bypass authentication.
5. Use parameterized SQL.
6. Do not modify production databases.
7. Do not delete existing features.
8. Do not change pricing, tax, stock or unit conversion logic.
9. Do not modify unrelated modules.
10. Keep all changes reversible.

## FINAL DELIVERABLES

Provide:
1. Root cause analysis.
2. Existing search flow diagram.
3. Optimized search implementation.
4. SQL index recommendations.
5. React changes.
6. API changes.
7. Before/after benchmark report.
8. Regression test results.

Start with PHASE 1 only. Wait for my approval before modifying any code or database schema.

Item number prefix search:
SELECT TOP (50)
    ItemID,
    ItemNo,
    ItemName,
    SalePrice
FROM Items
WHERE ItemNo LIKE @Search + '%'
ORDER BY ItemNo;


Exact barcode lookup:
SELECT
    ItemID,
    Barcode,
    UnitID
FROM ItemBarcodes
WHERE Barcode = @Barcode;


Potential indexes:
CREATE NONCLUSTERED INDEX IX_Items_ItemNo
ON Items(ItemNo)
INCLUDE (ItemID, ItemName, SalePrice);


Do not execute these examples until Claude verifies the actual schema, existing indexes, selectivity and execution plans.
4. Performance priorities
Priority	Optimization	Expected impact
Critical	SQL indexed search	Very high
Critical	Server-side pagination	Very high
High	Debounce + cancellation	High
High	Exact barcode index	Very high for barcode
Medium	React rendering optimization	Depends on grid workload
Medium	Lookup caching	Depends on lookup frequency

5. One additional recommendation
For your pharmacy ERP, I would implement three separate search modes rather than one complicated SQL query:
1. Item Number Search

Exact match first, then prefix match.



2. Barcode Search

Exact indexed lookup, including unit barcode.



3. Item Name Search

Debounced Arabic/English search with server-side pagination.



My advice: Start with Phase 1 of the prompt. Ask Claude Code to identify the slowest SQL query and provide its actual execution plan. This will tell us whether the real problem is SQL Server, EF Core, API communication, or React Data Grid.