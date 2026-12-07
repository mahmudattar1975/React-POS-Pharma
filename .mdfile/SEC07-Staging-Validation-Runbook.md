# SEC-07 staging validation runbook

Status: **staging approved by owner; blocked on staging prerequisites — no staging operation performed**
Scope: staging only. Production requires separate explicit approval.

This runbook is the next operational step after local implementation and full verification pass. It
must not be executed against production. Do not print `DATABASE_URL`, `DOTNET_POS_DATABASE_URL`,
JWT secrets or any credential.

---

## 0. Prerequisites

Owner/operator must provide or confirm:

- staging PharmaDB connection (`DATABASE_URL`) and staging `dotnet_pos` connection
  (`DOTNET_POS_DATABASE_URL`);
- exact dotnet-pos JWT claim names and values for company/branch;
- issuer, audience and signing key/JWKS for staging tokens;
- authorised staging admin and cashier accounts;
- staging backup/restore owner and rollback window;
- confirmation that no real customer/PHI data is used for the two-tenant test dataset.

Environment names only (values stay in the secret store):

```text
DATABASE_URL
DOTNET_POS_DATABASE_URL
AUTH_JWT_ALGORITHM / AUTH_JWT_SECRET or AUTH_JWT_PUBLIC_KEY / AUTH_JWT_JWKS_URL
AUTH_JWT_ISSUER
AUTH_JWT_AUDIENCE
AUTH_JWT_COMPANY_ID_CLAIM
AUTH_JWT_BRANCH_ID_CLAIM
AUTH_TENANT_COMPANY_ID
AUTH_REQUIRE_TENANT_CLAIMS=true
SECURE_STORE_KEY
```

### 0.1 Local prerequisite check (2026-11-28)

- No staging DB/JWT/tenant/safe-mode variables are set in this session's process environment.
- `server/.env` contains local DB integration keys but **no** `AUTH_JWT_*`, `AUTH_TENANT_COMPANY_ID`,
  `AUTH_REQUIRE_TENANT_CLAIMS` or `SECURE_STORE_KEY` entries. Values were not read or printed.
- `server/config/branch.json` currently selects terminal branch `br-ph001`. A staging token's branch
  claim must match the staging terminal's configured branch; do not assume the legacy `cc-br-001`.
- No staging deployment script or environment manifest exists in this repo. The owner must confirm
  how staging code is deployed before step 3.

---

## 1. Read-only staging preflight

Run before any DDL. Capture counts, not secret values. Use the prepared read-only scripts:

```text
.mdfile/SEC07-Staging-Preflight-PharmaDB.sql
.mdfile/SEC07-Staging-Preflight-DotnetPos.sql
.mdfile/SEC07-Staging-Preflight-Results-Template.md
```

The owner may run them on the staging host and paste only the redacted summary table back into this
session; no secret or PHI value needs to cross into chat.

Expected checks:

1. PharmaDB: `companyId` columns absent/present as expected for
   `Branch`, `Sale`, `ReturnRecord`, `Batch`, `ReceivingBackupEvent`.
2. `dotnet_pos`: the five known tables exist; `CompanyId`/`BranchId` are absent before DDL.
3. Duplicate groups:
   - `dbo.cashier.Username`
   - `dbo.commission_item.Barcode`
   - `dbo.pos.InvoiceNo`
   - `dbo.pos_item (PosId, Barcode)`
4. Confirm whether a branch/store master already exists. Do not create
   `dbo.company_branch` if an authoritative table exists; map to it instead.
5. JSON files: list schema versions and company tags only. Never print file contents containing PHI.

Local/dev preflight already found duplicate `InvoiceNo` and `pos_item` groups, so unique constraints
are deferred in the staged DDL. Staging must confirm whether the same condition exists before any
unique index is created.

---

## 2. Apply schema — staging only

### 2.1 PharmaDB

Staged migration:

```text
server/prisma/migrations/20261128130000_add_company_scope/migration.sql
```

Use the project's normal Prisma migration mechanism against the **staging** `DATABASE_URL` only.
Verify columns and composite indexes afterwards.

### 2.2 dotnet_pos external ledger

Staged DDL (apply in this order):

```text
server/prisma/dotnet-pos-migrations/20261128140000_add_company_scope/migration.sql
server/prisma/dotnet-pos-migrations/20261207120000_remove_legacy_item_master/migration.sql
```

Apply only after the staging duplicate preflight. The first file:

- creates `dbo.company` and `dbo.company_branch` if absent;
- adds `CompanyId`/`BranchId` with legacy defaults;
- adds tenant foreign keys and non-unique lookup indexes;
- **leaves UNIQUE constraints commented out** until duplicates are reviewed.

The second file removes `dbo.item` and must run in the same window as the new .NET build:

- adds `Barcode` to `pos_item` and `Barcode`/`ItemName` to `commission_item`;
- backfills from `dbo.item.Code`/`Name`;
- THROWs (and rolls back) if any ledger row would keep a blank/NULL barcode;
- only then drops the `ItemId` FKs/indexes/columns and `dbo.item`, and tightens `Barcode` to NOT NULL.

The matching EF migration is `dotnet-pos/Migrations/20261207111413_RemoveLegacyItemMaster`.
Deploy the new .NET binary with this DDL; an old binary still queries `dbo.item` and will fail.
Apply **exactly one** path: normally the EF migration (`dotnet ef database update`) because the
.NET app owns this schema. The raw SQL above is the reviewed, idempotent equivalent for a DBA who
does not use the EF tool; do not apply both.

Do not delete or rewrite business rows to make unique constraints pass.

---

## 3. Deploy code — staging only

Deploy the current working tree to staging with `AUTH_REQUIRE_TENANT_CLAIMS=true`.

Boot checks:

- server starts without fallback tenant claims;
- health endpoint reports expected configured tenant company and terminal branch;
- ZATCA/RSD/Wasfaty modes are staging-safe (`mock`/`test`/`sandbox` unless explicitly approved);
- no plaintext legacy JSON migration runs for a non-default company.

---

## 4. Two-tenant test matrix

Use synthetic tenant `cc-co-001` at the **actual staging terminal branch** (this repo's
`server/config/branch.json` currently says `br-ph001`) and a second authorised staging tenant
(e.g. `co-2` / `br-2`). Never use production identities. The legacy file-adoption branch `cc-br-001`
is only the fallback tag for old untagged JSON/browser data; it is not automatically the terminal id.

| # | Test | Expected |
|---|---|---|
| 1 | Valid tenant A admin token | 200 on scoped endpoints |
| 2 | Token company = B on A terminal | `403 tenant_mismatch`, audited |
| 3 | Token branch = B on A terminal | `403 branch_mismatch`, audited |
| 4 | Client body supplies `companyId=B` | ignored; row written under A |
| 5 | Same `invoiceNo` in A and B | A resolves only A's `pos` row |
| 6 | A supplies B's `posItemId` | 400/404; no commission write |
| 7 | Commission rule id from B | 404; no update/delete |
| 8 | Commission report for A | excludes B rows and B rules |
| 9 | ZATCA archive same `invoiceNo` | separate rows; retry UUID not reused |
| 10 | Wasfaty same `saleId` | separate claim/dispense; no leak |
| 11 | RSD same `GTIN + serialNo` | separate records; mock reset scoped |
| 12 | ZATCA identity/env change in A | B's CSID/ICV unchanged |
| 13 | RSD settings PUT in A | B's settings and URLs unchanged |
| 14 | Cross-branch stock hint for cashier | coarse status only, same company |
| 15 | Audit file | every denial has `tenant_scope_denied` with claimed/expected values |

---

## 5. Local verification before staging

Run from repository root:

```text
npm test
npm run build
npm run lint
```

Run from `server/`:

```text
npm run build
npx prisma validate --schema prisma/schema.prisma
npx prisma validate --schema prisma/dotnet-pos-schema.prisma
```

Migration syntax check (no execution):

```text
SET PARSEONLY ON; -- then parse each staged .sql file
```

Known pre-existing issue: `e2e/purchasing.spec.ts:123` timed out on unmodified parent `b69dfbf`;
do not count it as a SEC-07 regression, but record it honestly.

---

## 6. Evidence to capture

Store in the security report, without secrets:

- migration start/end timestamps and staging target names;
- column/index verification counts;
- duplicate preflight counts;
- two-tenant matrix results with HTTP status codes;
- audit lines for denied attempts;
- `npm test` / build / lint pass counts;
- any known failures and their triage.

---

## 7. Rollback — staging only

- Restore staging DB from the pre-migration backup.
- Redeploy the previous staging build.
- Do not delete business rows as a “fix”.
- Preserve audit evidence and failure notes.

---

## 8. Go/no-go

Staging passes only if:

- all 15 matrix cases pass;
- all scoped unit/route tests pass;
- no cross-tenant data appears in any list/report/export;
- no legacy untagged record is adopted for a non-default company;
- all denials are audited.

Production readiness remains **DO NOT DEPLOY** until staging passes and the owner gives explicit
production approval.
