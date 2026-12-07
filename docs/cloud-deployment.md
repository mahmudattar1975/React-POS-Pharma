# Cloud deployment: two databases + offline branches

This is the target topology when the app runs in the cloud instead of on `MAHMOUD-PC`.

## 1. Target architecture

Two databases on the cloud SQL Server (same instance or two instances; the commission ledger is
barcode-keyed, so no cross-database foreign key is required):

| Database | Owner | Holds | Configured by |
| --- | --- | --- | --- |
| `PharmaDB` | Node/Express + Prisma | app tables: `sales`, `sale_lines`, `return_records`, `items`, `batches`, `branches`, `offers`, `payments`, `shift`, `_prisma_migrations` | `DATABASE_URL` |
| `dotnet_pos` | ASP.NET Core POS | POS tables: `cashier`, `pos`, `pos_item`, `commission_item`, `company`, `company_branch`, `__EFMigrationsHistory` | `DOTNET_POS_DATABASE_URL` (Prisma) and `ConnectionStrings:Default` (.NET) |

Two apps, two DBs, two frontend base URLs:

- Frontend → Node API: `VITE_ZATCA_SERVER_URL` (default `http://localhost:4300`)
- Frontend → .NET POS API: `VITE_POS_API_URL` (default `http://localhost:5000`)

> Local development on this PC is different on purpose: both Prisma URLs and the .NET connection
> string point at the single existing `dotnet_pos` database (separate tables). Do not copy the local
> `.env` to the cloud.

## 2. Environment variables (names only — never commit values)

Server (`server/.env` or the cloud secret manager):

| Variable | Cloud value |
| --- | --- |
| `DATABASE_URL` | `sqlserver://HOST:1433;database=PharmaDB;user=USER;password=PASSWORD;encrypt=true;trustServerCertificate=true` |
| `DOTNET_POS_DATABASE_URL` | `sqlserver://HOST:1433;database=dotnet_pos;user=USER;password=PASSWORD;encrypt=true;trustServerCertificate=true` |
| `AUTH_JWT_ALGORITHM` | `HS256` (or `RS256` with a public key/JWKS URL) |
| `AUTH_JWT_SECRET` / `AUTH_JWT_PUBLIC_KEY` / `AUTH_JWT_JWKS_URL` | must match the .NET POS issuer |
| `AUTH_JWT_ISSUER`, `AUTH_JWT_AUDIENCE` | exactly the .NET `Jwt:Issuer` / `Jwt:Audience` |
| `BIND_HOST`, `PORT` | private interface behind the reverse proxy; default port `4300` |

.NET POS (environment variables, not a committed `appsettings.json`):

| Variable | Cloud value |
| --- | --- |
| `ConnectionStrings__Default` | `Server=HOST;Database=dotnet_pos;User Id=USER;Password=PASSWORD;Encrypt=True;TrustServerCertificate=True;` |
| `Jwt__Key`, `Jwt__Issuer`, `Jwt__Audience` | the same values the Node API validates |

Frontend build:

| Variable | Cloud value |
| --- | --- |
| `VITE_ZATCA_SERVER_URL` | public HTTPS URL of the Node API |
| `VITE_POS_API_URL` | public HTTPS URL of the .NET POS API |

`trustServerCertificate=false` should be used once a valid certificate is installed.

## 3. Database setup order

Back up first; do this in staging before production.

1. Create `PharmaDB` on the cloud SQL Server (collation `Arabic_CI_AS`):
   `server/prisma/create-database.sql` (change the name to `PharmaDB`), or the provider's console.
2. Create/update `dotnet_pos` with the .NET EF migrations:
   ```powershell
   cd F:\SOURCE\React\dotnet-pos
   dotnet ef database update
   ```
   (The app also runs `Database.Migrate()` on startup.)
3. Apply the Node schema to `PharmaDB` only:
   ```powershell
   cd F:\SOURCE\React\Pharmacy-App\server
   npx prisma migrate deploy
   npm run db:generate
   ```
   Use `migrate deploy` in the cloud, not `migrate dev`.
4. Apply the one-item-master change to `dotnet_pos` through **exactly one** path, after a backup:
   - the EF migration `20261207111413_RemoveLegacyItemMaster`, **or**
   - the staged SQL `server/prisma/dotnet-pos-migrations/20261207120000_remove_legacy_item_master/migration.sql`.

   Never run both, and never run either against `PharmaDB`. See `.mdfile/SEC07-Staging-Validation-Runbook.md`.
5. Seed test data only in a non-production environment: `npm run db:seed`.

Verify:

- `PharmaDB.dbo._prisma_migrations` has every migration applied.
- `dotnet_pos.dbo.__EFMigrationsHistory` has the .NET migrations applied.
- `npx prisma validate` passes for both schemas.

## 4. Deploy order

1. Databases created + migrations applied (staging first).
2. .NET POS API (it issues the login JWT the Node API validates).
3. Node API.
4. Frontend, built with the two cloud API URLs.

Health check: `GET /health` on the Node API returns `{ "ok": true }`.

## 5. Offline branch behavior (keep selling, sync later)

This already exists and needs no schema change:

- A sale is written to the branch browser's local storage first. The cloud write is best-effort and
  never blocks or reverses the sale.
- If the write fails, the sale/return/receiving is queued in `pharmacy-pending-sync` (per browser
  profile) and retried on app load and every 60 seconds.
- Replays are idempotent: the server returns `200 { duplicate: true }` for a sale/return it already
  stored, and the stock decrement is not repeated.
- A branch with no internet keeps selling using its cached branch and catalog.

What still needs connectivity:

- .NET login/JWT issuance, the branch master, catalog refresh, and the "other branches stock" check.
- ZATCA and RSD have their own separate outboxes and retry independently.

Known limits to plan for:

- The retry queue lives in that browser profile. Clearing site data before it flushes loses the
  queued cloud backup (the invoice still exists in that browser only). Keep the terminal profile
  intact until the queue drains.
- A permanent conflict (the same document id/invoice number already owned by another branch or
  company) returns `409` and currently stays queued for manual review; it does not affect the till.
- Invoice numbers are generated per branch/terminal; the cloud never renumbers them.

## 6. Security checklist

- Do not commit `server/.env`, `dotnet-pos/appsettings.json`, or any secret.
- Rotate any credential that was ever pasted into a chat, ticket, or log.
- The Node API must derive company/branch/user from the verified JWT — never from the frontend body.
- HTTPS only; restrict CORS to the deployed frontend origin.
- Use a least-privilege SQL login for each database, not `sa`/sysadmin, in the cloud.

## 7. Rollback

- Stop the frontend and both APIs.
- Restore the pre-deploy backup of `PharmaDB` and `dotnet_pos`.
- Redeploy the previous .NET and Node binaries.
- The one-item-master migration is destructive (`dbo.item` is removed); the backup and the
  blank-barcode abort guard are the safety net.

## 8. Not done by this document

No cloud resource was created, no migration was executed, and no secret was read, printed, or
committed. The existing repo changes are documentation/config-template only.
