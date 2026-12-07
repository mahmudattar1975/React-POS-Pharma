# SEC-07 residual isolation design — dotnet-pos ledger and JSON stores

Status: **local implementation complete; staging validation pending — no production operation performed**
Decision: **DO NOT approve production until the ledger and JSON/file stores below are resolved.**

## Implementation progress (2026-11-28, local only)

- dotnet-pos Prisma client schema and staged (unapplied) DDL now include `CompanyId`/`BranchId` on `cashier`, `commission_item`, `pos` and `pos_item`; `dbo.item` was removed on 2026-12-07 and both ledger tables now key items by `Barcode` (`commission_item` also snapshots `ItemName`), leaving `dbo.items` as the single item master.
- `/api/incentives` is tenant-scoped in code with 8 passing regression tests in `server/tests/incentives/tenantScope.test.ts`.
- Frontend business stores are namespaced by the JWT company claim via `src/utils/tenantStorage.ts`; legacy untagged keys are adopted once for `cc-co-001` only. 31 targeted frontend tests pass and `npx tsc -b` is clean.
- Local/dev read-only preflight of `dotnet_pos` found **3 duplicate `pos.InvoiceNo` groups** and **2 duplicate `pos_item (PosId, ItemId)` groups** before the barcode migration; unique constraints are therefore deferred in the staged DDL. This was a localhost database check, **not staging validation**.
- Server-side JSON/file stores and their routes are now tenant-scoped locally: `server/data/<companyId>/<filename>` by default, with branch-scoped ZATCA state, one-time `cc-co-001` legacy adoption, fail-closed mixed/unknown tags, and composite idempotency (`companyId+branchId+invoiceNo`, `companyId+saleId`, `companyId+kind+GTIN+serialNo`). 9 targeted files / 58 tests and the full 18-file / 134-test server suite pass; `npx tsc -b` is clean. No migration has been applied and no deployment/push/commit has been performed.
- Final integrated verification: root `npm test` **666 passed / 62 files**; root `npm run build` pass; `npm run lint` pass with pre-existing warnings only; server `npm run build` clean; both Prisma schemas validate; both staged SQL files parse with `SET PARSEONLY ON` **exit 0**. Staging validation remains outstanding.

Adding `companyId = 1` to relational tables alone is not enough. It creates a false sense of isolation if:

- lookups still use global `Id`, `InvoiceNo`, `Code`, `Username`, `saleId` or `GTIN + serialNo`;
- unique keys are still global;
- reports/export endpoints have no tenant filter;
- JSON/file stores remain process-global and unkeyed.

Use the existing stable tenant key `cc-co-001`, not a magic integer `1`.

---

## 0. Recommended shape

### Add

1. `dbo.company` — tenant registry.
2. `dbo.company_branch` — only if the live .NET database does not already have a branch/store master.
3. `CompanyId` on tenant-owned .NET tables.
4. `BranchId` on sale/line/identity tables where branch matters.
5. Tenant keys/versions in JSON records and tenant-scoped access functions.

### Do not add

- Do **not** create a parallel sales/commission ledger. `dbo.pos` / `dbo.pos_item` remain the financial system of record.
- Do **not** hard-code `companyId = 1` or rely on request-body `companyId`.
- Do **not** delete or rewrite legacy duplicate business rows to make a unique index succeed.

---

## 1. Inventory

### 1.1 dotnet-pos SQL tables

External client: `server/prisma/dotnet-pos-schema.prisma`; wrapper: `server/src/db/dotnetPosPrisma.ts`.
No migration SQL exists for this schema in `server/prisma/migrations`; changes require coordinated SQL Server DDL with the .NET application.

| Table | PK | Contains | Current tenant fields | Isolation decision |
|---|---|---|---|---|
| `dbo.cashier` | `Id` | Cashier identity/login | none; lookups by global `Username` / `FullName` | Add `CompanyId`; preferably `BranchId`. Resolve from verified claim, not client name alone. |
| `dbo.item` | `Id` | **Removed 2026-12-07.** Legacy barcode/commission catalogue. | none | Do not recreate. `dbo.items` is the single master; ledger rows key by `Barcode`. |
| `dbo.commission_item` | `Id` | Incentive/commission rules | none; duplicate guard by global `Barcode` | Add `CompanyId`; possibly `BranchId`. Financial config — must isolate. |
| `dbo.pos` | `Id` | Sale header, totals, shift, cashier | none | Add `CompanyId` + `BranchId`. Critical financial ledger. |
| `dbo.pos_item` | `Id` | Sale lines, returned qty, commission grant/clawback | none | Add `CompanyId` + `BranchId` and tenant predicates on every `Id` / `(posId, barcode)` lookup. |

Local PharmaDB legacy tables `incentive_items` / `incentive_records` still exist in `server/prisma/schema.prisma` with `branchNo` but no `companyId`. `/api/incentives` no longer uses them; they must not be reactivated without the same company-scope treatment.

### 1.2 Current dotnet-pos call sites

- `server/src/routes/incentives.ts`
  - barcode lookups against the app item master (`prisma.item`) for display-name snapshots: `:84-90`
  - `commission_item` reads/writes: `:123-127`, `:142-146`, `:176`, `:184-194`, `:209`, `:242-246`, `:260`, `:476`
  - `cashier` global name lookup: `:303`
  - `pos` resolver/fallback create: `:293-322`, `:430`
  - `pos_item` validation/grant/clawback/report: `:335-366`, `:431-436`, `:451-471`
  - local-only tenant checks: `:401-405`, `:413-416`
- `server/src/routes/items.ts`
  - duplicate global `Code` guard: `:124-136`
  - import lookup/update/insert/rollback: `:243-247`, `:361-364`, `:369-373`, `:397`, `:400-403`
- `server/src/branch.ts:5-8,16-51` loads `server/config/branch.json` once and falls back to `cc-br-001`.
- `server/src/auth/tenant.ts:34-48` compares JWT company/branch to configured process values.
- `server/src/tenant.ts:23-24` `tenantOf(req)` fallback is config-based.
- Dotnet routes currently do **not** apply `req.tenant` to any dotnetPos query.

### 1.3 Server JSON/file stores

| Path | Env override | Format / encryption | Scope today |
|---|---|---|---|
| `server/data/zatca-state.json` | `ZATCA_STATE_FILE` | SEC-09 AES-256-GCM when key set | Global device/process CSID, ICV, PIH, identity. No `companyId`. |
| `server/data/zatca-invoices.json` | none | Plaintext JSON array | Tenant business archive. No `companyId`/`branchId`. |
| `server/data/security-audit.jsonl` | `SECURITY_AUDIT_FILE` | Plaintext JSONL | Shared append-only file; actor already carries company/branch. |
| `server/config/branch.json` | none | Plaintext JSON | Global terminal branch selection. |
| `server/data/wasfaty.json` | `WASFATY_DATA_FILE` | Plaintext JSON `{dispenses, claims, counters}` | Tenant dispenses/claims; no `companyId`. Idempotency by global `saleId`. |
| `server/data/wasfaty-contract.json` | `WASFATY_CONTRACT_FILE` | Plaintext optional config | Global contract/config. |
| `server/data/rsd-ledger.json` | `RSD_DATA_FILE` | Plaintext JSON `{records,counters}` | Tenant sale/cancel records; no `companyId`. Idempotency by global `kind + GTIN + serialNo`. |
| `server/data/rsd-settings.json` | `RSD_SETTINGS_FILE` | SEC-09 envelope or plaintext legacy | Global credentials/environment; mutated into `process.env`. |
| `server/data/rsd-mock.json` | `RSD_MOCK_FILE` | Plaintext JSON `{inventory,sales,counters}` | Global mock inventory/sales; process-wide reset. |
| `server/data/rsd-trial-*.json`, `rsd-wsdl-*.xml`, `rsd-xsd-*.xsd` | `--out` for trial only | Plaintext diagnostics | Global; no tenant key. |
| CSR temp dirs | none | Transient plaintext keys/CSRs | Deleted in `finally`; still process-wide while alive. |

### 1.4 Frontend persisted stores

No persisted key or row in `src/store` contains `companyId`.

Tenant/business data needing isolation:

| Storage key | Records |
|---|---|
| `pharmacy-sales` | Sales/returns with customer and line data; branch-scoped rows only. |
| `pharmacy-purchasing` | Purchasing invoices/returns; branch-scoped rows only. |
| `pharmacy-catalog` | Items/batches/offers; batches branch-scoped, seed stock shared. |
| `pharmacy-controlled-register` | Masked national ID register; branch via batch ownership. |
| `pharmacy-customers` | Customer records; full `nationalId` allowed. |
| `pharmacy-prescriptions` | Full `patientNationalId`. |
| `pharmacy-pending-sync` | Full sale/return/receiving/Wasfaty payload queue. |
| `pharmacy-rsd-outbox` | GTIN/serial/invoice outbox queue. |

Global/config stores: `pharmacy-auth`, `pharmacy-auth-token` (sessionStorage), `pharmacy-settings`, masters (`pharmacy-brands`, `pharmacy-item-categories`, `pharmacy-units`, `pharmacy-locations`, `pharmacy-manufacturers`, `pharmacy-dosages`, `pharmacy-cost-centers`), `pharmacy-locale`.

Branch helpers: `src/utils/branchScope.ts:13-47`; legacy `cc-br-001` and `shared-seed` visibility can expose untagged records broadly.

---

## 2. Records requiring companyId isolation

### Must be company-scoped

- `dbo.cashier`, `dbo.commission_item`, `dbo.pos`, `dbo.pos_item`.
- `dbo.items` remains the app-wide master catalogue; still scope all writing/admin paths by role.
- Legacy `incentive_items` / `incentive_records` if ever used.
- ZATCA invoice archive rows.
- Wasfaty dispenses and claims.
- RSD sale/cancel records.
- RSD mock inventory/sales if mock data can be used by more than one tenant.
- Frontend sales/returns, purchasing, catalog batches, controlled register, customers, prescriptions, pending sync and RSD outbox.
- Audit query/export access: tags exist; partition or enforce access control so one tenant cannot read another tenant's entries.

### Company-scoped only if multi-tenant process is allowed

- ZATCA state/CSID/ICV/PIH and identity — one chain per company/branch/device is required if one process serves multiple companies.
- RSD settings/credentials and URL/environment mode — one tenant must not change another tenant's endpoint or mode.
- Wasfaty contract — per-company if contracts differ.

### Can remain global

- `SECURE_STORE_KEY` / key management.
- Terminal `branch.json` if one process = one terminal = one branch.
- Deployment-wide schema/config files that never contain tenant business records.
- Masters explicitly declared global by the owner.

---

## 3. Proposed migration and backward compatibility — not executed

### Phase 0 — read-only preflight (requires approval)

1. Confirm live `dotnet_pos` tables/columns and absence/presence of branch/store master.
2. Count duplicate `Username`, `Barcode`, `InvoiceNo` and `(posId, barcode)` rows.
3. Inspect JSON schemas/versions and whether legacy files contain mixed tenants.
4. Confirm `dbo.item` has been removed and every ledger row has a non-blank `Barcode`.

No `DATABASE_URL` value will be printed. No data changed.

### Phase 1 — add tenant master tables

```sql
CREATE TABLE dbo.company (
    [Id]       NVARCHAR(100) NOT NULL CONSTRAINT [PK_company] PRIMARY KEY CLUSTERED,
    [Name]     NVARCHAR(100) NOT NULL,
    [IsActive] BIT NOT NULL CONSTRAINT [DF_company_IsActive] DEFAULT 1,
    [CreatedOn] DATETIME2 NOT NULL CONSTRAINT [DF_company_CreatedOn] DEFAULT SYSUTCDATETIME()
);
-- Seed only after owner confirmation:
-- INSERT dbo.company ([Id], [Name]) VALUES (N'cc-co-001', N'Default company');

CREATE TABLE dbo.company_branch (
    [CompanyId] NVARCHAR(100) NOT NULL,
    [BranchId]  NVARCHAR(100) NOT NULL,
    [Name]      NVARCHAR(100) NOT NULL,
    [IsActive]  BIT NOT NULL CONSTRAINT [DF_company_branch_IsActive] DEFAULT 1,
    CONSTRAINT [PK_company_branch] PRIMARY KEY CLUSTERED ([CompanyId], [BranchId]),
    CONSTRAINT [FK_company_branch_company] FOREIGN KEY ([CompanyId])
        REFERENCES dbo.company([Id])
);
-- Seed only after verifying the live branch keys:
-- INSERT dbo.company_branch ([CompanyId], [BranchId], [Name]) VALUES (N'cc-co-001', N'cc-br-001', N'Default branch');
```

`dbo.company_branch` is unnecessary if the .NET database already has an authoritative store/branch table; map to it instead.

If .NET requires an internal integer surrogate, add it as `CompanyKey INT` resolved from `dbo.company.Code = 'cc-co-001'`. Do **not** expose raw `1` as the tenant identity and do not accept it from the token/body.

### Phase 2 — add columns with legacy backfill

```sql
ALTER TABLE dbo.cashier
    ADD [CompanyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_cashier_CompanyId] DEFAULT N'cc-co-001',
        [BranchId] NVARCHAR(100) NULL;

ALTER TABLE dbo.commission_item
    ADD [CompanyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_commission_item_CompanyId] DEFAULT N'cc-co-001';

ALTER TABLE dbo.pos
    ADD [CompanyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_pos_CompanyId] DEFAULT N'cc-co-001',
        [BranchId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_pos_BranchId] DEFAULT N'cc-br-001';

ALTER TABLE dbo.pos_item
    ADD [CompanyId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_pos_item_CompanyId] DEFAULT N'cc-co-001',
        [BranchId] NVARCHAR(100) NOT NULL
        CONSTRAINT [DF_pos_item_BranchId] DEFAULT N'cc-br-001';
```

The default is for legacy backfill only. New writes must always supply values from verified tenant context. `pos.BranchId` backfill needs an explicit invoice-prefix → branch map; do not guess.

### Phase 3 — deploy code that writes both keys

- .NET and Express set `CompanyId` / `BranchId` from authenticated tenant context.
- Request-body `companyId`, `branchId`, `cashierId` are ignored for authorization.
- `cashier` is resolved by `(CompanyId, BranchId?, Username)`, never by global name alone.

### Phase 4 — add tenant predicates everywhere

Examples:

- `findUnique({ id })` → `findFirst({ id, companyId, branchId })`.
- `findFirst({ invoiceNo })` → `findFirst({ invoiceNo, companyId, branchId })`.
- `findFirst({ posId, barcode })` → include `companyId` and validate parent `pos`.
- Commission reports/joins include `companyId` (+ optional `branchId`).
- `items.ts` import writes only `dbo.items`; there is no second master to keep in sync.

### Phase 5 — add constraints after duplicate preflight

Only after `GROUP BY ... HAVING COUNT(*) > 1` checks pass:

```sql
ALTER TABLE dbo.cashier ADD CONSTRAINT [FK_cashier_company]
    FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);
ALTER TABLE dbo.commission_item ADD CONSTRAINT [FK_commission_item_company]
    FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);
ALTER TABLE dbo.pos ADD CONSTRAINT [FK_pos_company]
    FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);
ALTER TABLE dbo.pos_item ADD CONSTRAINT [FK_pos_item_company]
    FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);

ALTER TABLE dbo.pos ADD CONSTRAINT [UQ_pos_tenant]
    UNIQUE ([CompanyId], [BranchId], [Id]);

ALTER TABLE dbo.pos_item ADD CONSTRAINT [FK_pos_item_pos_tenant]
    FOREIGN KEY ([CompanyId], [BranchId], [PosId])
    REFERENCES dbo.pos([CompanyId], [BranchId], [Id]);

CREATE UNIQUE INDEX [UX_cashier_company_username]
    ON dbo.cashier([CompanyId], [Username]) WHERE [IsActive] = 1;

CREATE UNIQUE INDEX [UX_commission_item_company_barcode]
    ON dbo.commission_item([CompanyId], [Barcode]) WHERE [IsActive] = 1;

CREATE UNIQUE INDEX [UX_pos_company_branch_invoice]
    ON dbo.pos([CompanyId], [BranchId], [InvoiceNo]);

CREATE INDEX [IX_pos_company_branch_date]
    ON dbo.pos([CompanyId], [BranchId], [SaleDate] DESC, [Id]);

CREATE INDEX [IX_pos_item_company_pos_item]
    ON dbo.pos_item([CompanyId], [PosId], [Barcode]);

CREATE INDEX [IX_pos_item_company_item]
    ON dbo.pos_item([CompanyId], [Barcode]);
```

`dbo.item` no longer exists; do not add a tenant FK for it. Barcode uniqueness is deliberately not enforced across ledger rows because one barcode may appear on many sale lines.

### Phase 6 — JSON/file migration

Preferred layout for a process that may serve multiple tenants:

```text
server/data/<companyId>/zatca-state.json
server/data/<companyId>/zatca-invoices.json
server/data/<companyId>/wasfaty.json
server/data/<companyId>/rsd-ledger.json
server/data/<companyId>/rsd-settings.json
server/data/<companyId>/security-audit.jsonl
server/data/shared/...          # only truly deployment-wide config
```

Legacy default paths map to `cc-co-001`. On first authenticated read/write:

- wrap with `{ schemaVersion: 2, companyId: 'cc-co-001', ... }`;
- tag legacy rows with `companyId` and legacy branch `cc-br-001`;
- if a legacy file contains records from more than one company, fail closed in production and require an operator-provided mapping — never guess.

Composite idempotency:

- ZATCA: `companyId + branchId + invoiceNo`
- Wasfaty: `companyId + saleId`
- RSD: `companyId + kind + GTIN + serialNo`

Caches currently module-global (`config.ts`, `wasfaty/contract.ts`, `rsd/settings.ts`, `zatca/chain.ts`, store `writeChain`s) must be keyed by `companyId` (+ `branchId` where applicable) or the deployment must strictly enforce **one tenant per process and one data directory**.

RSD settings must not be pushed into global `process.env`; resolve per-request from tenant-scoped store.

### Phase 7 — frontend storage migration

- Namespace business keys: `pharmacy-sales:<companyId>`, `pharmacy-purchasing:<companyId>`, etc.
- Store `companyId` on every business row, not just the key.
- Clear/switch namespace on authenticated tenant switch: `authStore.login` compares the company claim before/after writing the new token and forces a reload so every store rehydrates under the new namespace.
- Migrate legacy untagged keys once to `cc-co-001` / `cc-br-001`.
- Treat `shared-seed` rows as global only if the owner confirms they are non-sensitive reference data.

---

## 4. Tenant isolation enforcement design

### .NET / EF Core

```csharp
modelBuilder.Entity<Pos>().HasQueryFilter(p =>
    p.CompanyId == _tenant.CompanyId &&
    (_tenant.IsAdmin || p.BranchId == _tenant.BranchId));

modelBuilder.Entity<PosItem>().HasQueryFilter(pi =>
    pi.CompanyId == _tenant.CompanyId &&
    (_tenant.IsAdmin || pi.BranchId == _tenant.BranchId));

modelBuilder.Entity<CommissionItem>().HasQueryFilter(c =>
    c.CompanyId == _tenant.CompanyId);

modelBuilder.Entity<Cashier>().HasQueryFilter(c =>
    c.CompanyId == _tenant.CompanyId);
```

Override `SaveChanges`:

```csharp
foreach (var entry in ChangeTracker.Entries<ITenantEntity>())
{
    if (entry.State == EntityState.Added)
    {
        entry.Entity.CompanyId = _tenant.CompanyId;
        entry.Entity.BranchId ??= _tenant.BranchId;
    }
    else if (entry.Entity.CompanyId != _tenant.CompanyId)
        throw new InvalidOperationException("Cross-tenant write blocked.");
}
```

Global query filters do not cover raw SQL, stored procedures or exports; those need explicit predicates.

### SQL Server RLS — defense in depth

Set per request, including pooled connections:

```sql
EXEC sp_set_session_context @key=N'company_id', @value=@companyId, @read_only=1;
EXEC sp_set_session_context @key=N'branch_id', @value=@branchId, @read_only=1;
EXEC sp_set_session_context @key=N'is_admin', @value=@isAdmin, @read_only=1;
```

Add FILTER and BLOCK predicates on `cashier`, `commission_item`, `pos` and `pos_item`. Denials audit `tenant_scope_denied`.

### Express mirror

- `requireTenant` already runs before `/api` routes; make every dotnetPos function accept `TenantContext`.
- No service function may read/mutate tenant data without a tenant argument.
- All list/get/idempotency/report operations filter by `companyId` and required `branchId`.
- Client-supplied scope fields are ignored.
- Keep local-first sale behavior: SQL mirror failures remain best-effort and must not block the till.

### JSON stores

- Store APIs take `TenantContext`; path/key derived from verified `req.tenant`, never from body.
- Lists, gets, retries and resets are tenant-scoped.
- Tenant-keyed caches replace process globals where multi-tenant process is allowed.
- Audit file may be central only with access-controlled query; otherwise emit per-tenant file plus central WORM shipping.

---

## 5. Tests that prove cross-tenant access is impossible

### Express / Vitest with dotnetPos double

Assert every `findFirst`, `findMany`, `update`, `create` and report query contains tenant predicates.

Required cases:

1. Cross-company `commission_item` id returns 404/403 and performs no write.
2. Client-supplied `companyId` / `branchId` is ignored.
3. Tenant A cannot resolve Tenant B's cashier by same username.
4. Same `invoiceNo` in two companies resolves to the caller's `pos` only.
5. `pos_item` grant/clawback cannot update another company's line by `Id`.
6. Commission report excludes other companies.
7. Items import duplicate-code behavior matches the chosen global vs company-owned decision.

### Staging SQL Server integration — authorized staging only

1. Seed tenant A and B rows.
2. Set session context to A → B rows are invisible.
3. `UPDATE` / `DELETE` B rows under A → blocked.
4. `INSERT` with B `CompanyId` under A → blocked.
5. Unique indexes allow intended same-code/same-invoice values across companies but reject duplicates within one company.
6. Audit denial records are written.

### JSON/file-store tests

1. Same `invoiceNo` across two companies → separate archive rows, list scoped, retry UUID not reused.
2. Same `saleId` across two companies → Wasfaty claim is scoped.
3. Same `GTIN + serialNo` across two companies → RSD records are scoped; `mock/reset` affects only caller.
4. Tenant A changing ZATCA identity/environment/mode does not clear or reuse Tenant B's CSID/ICV.
5. RSD settings PUT affects only the caller's tenant and never global `process.env`.
6. Legacy migration tags `cc-co-001` once and fails closed on mixed unknown records.
7. Frontend: same browser profile with two company namespaces cannot read the other company's persisted sales/prescriptions/pending sync/RSD outbox.

Implemented local coverage: SEC-09/SEC-10 file tests, SEC-07 tenant denial tests, RSD idempotency tests, dotnetPos route isolation (`server/tests/incentives/tenantScope.test.ts`), Wasfaty cross-tenant (`server/tests/wasfaty/tenantScope.test.ts`), invoice archive/ZATCA state tenant scoping (`server/tests/store/tenantFile.test.ts`, `zatcaTenantState.test.ts`), RSD cross-tenant (`server/tests/rsd/tenantScope.test.ts`) and frontend company namespace (`src/utils/tenantStorage.test.ts`). Staging SQL integration and the two-tenant HTTP matrix are still pending; see `.mdfile/SEC07-Staging-Validation-Runbook.md`.

---

## 6. Approval boundaries

Not performed in this implementation pass:

- no staging or production DDL/data write;
- no staging or production deployment;
- no Git push or commit;
- no change to local commits `7ce4c29` or `b69dfbf`;
- no destructive staging test;
- no `DATABASE_URL` printed. The localhost `dotnet_pos` preflight was read-only and is not staging evidence.

Explicit approval required before:

1. Staging read-only `dotnet_pos` metadata/duplicate preflight and synthetic tenant seeding.
2. Any staging DDL or tenant-seed operation.
3. Any production migration, deployment or data change.
4. Final production-readiness verdict.
