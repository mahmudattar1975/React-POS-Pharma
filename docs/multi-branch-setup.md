# Four pharmacies, one database (`dotnet_pos`)

## Model
- **One shared database (`dotnet_pos` on this machine)** holds the branch master, sales, returns and
  stock batches. The .NET POS tables live in the same database but are separate from these.
- **One shared item catalogue and price list.** Stock is owned per branch: the same item/batchNo
  can exist in several branches with different quantities.
- **Each PC declares its own branch** in `server/config/branch.json` (gitignored). A cashier cannot
  switch branch at the till.
- **Invoice numbers are branch-prefixed**: `RIY-SIM-000001`, `JED-PUR-000001`. Sales, returns,
  purchases and stock batches are mirrored to SQL; the browser remains the primary record for POS
  actions.

## One-time setup (repeatable)

The provisioning script handles both database shapes from the current repo:

```powershell
cd server
# Existing shared .NET database (dotnet_pos): backs up, then applies only pending migrations.
npm run db:provision -- -Server Mahmoud-PC -Database dotnet_pos

# A brand-new empty database: creates it and applies every migration.
npm run db:provision -- -Server Mahmoud-PC -Database PharmaDB -Mode empty
```

What it does:
1. Detects the shape when `-Mode auto` (the default): an existing database with application
   tables takes the **coexist** path; an empty one takes the **empty** path.
2. For an existing shared database it takes a `COPY_ONLY` backup first
   (override the location with `-BackupFile`, or `-SkipBackup` only on a throwaway DB).
3. Applies each pending migration folder with `sqlcmd` and records it with
   `prisma migrate resolve --applied`. This is deliberate: two historical migrations use sqlcmd's
   `GO` batch separator (needed to make `CREATE TRIGGER` the first statement of its batch), which
   `prisma migrate deploy` cannot parse. The script also passes `-I` so filtered indexes build
   with `QUOTED_IDENTIFIER ON`.
4. Prints `prisma migrate status`, then generates both Prisma clients (`npm run db:generate`).

Use `-SkipGenerate` when a running dev server holds Prisma's Windows engine DLL; run
`npm run db:generate` later with the server stopped.

Manual fallback (same effect, one migration at a time):

```powershell
cd server
sqlcmd -S Mahmoud-PC -d dotnet_pos -E -b -I -f 65001 -i prisma\migrations\<folder>\migration.sql
npx prisma migrate resolve --applied <folder>
```

Then, on **each** pharmacy PC, copy `server/config/branch.example.json` to
`server/config/branch.json` and set that PC's branch id:

```json
{ "branchId": "cc-br-002" }
```

Restart the server; the startup line prints the selected branch. Open
**Settings → Branches** to add/edit branches and review codes, VAT/GLN and cost-center links.

### Seeded branches
| ID | Code | Branch |
| --- | --- | --- |
| `cc-br-001` | RIY | Riyadh |
| `cc-br-002` | JED | Jeddah |
| `cc-br-003` | DAM | Dammam |
| `cc-br-004` | MKK | Makkah |

## Offline behaviour
Sales never wait on the database. The browser records the sale first; the SQL backup is
best-effort and queued for retry (`pendingSyncStore`). If the server or network is down:
- the till keeps selling with the last known branch code;
- "Check other branches" shows a warning instead of blocking checkout;
- Settings → Branches shows the built-in fallback list and refuses edits until the DB is back.

## Changing a branch code
Codes appear on issued invoice numbers. The API refuses a code change once documents exist for
that branch — deactivate it and add a new branch instead.

## Central branch report
**Reports** contains a **Central Branch Report** above the local sections. It is computed in SQL
from the shared mirror (`GET /api/reports/branch-summary`) over a date range (max 366 days):
sales, returns, purchases, receiving volume and stock value per branch, with totals. A cashier is
pinned server-side to their own branch; an administrator may pick one branch or all branches. The
local report sections below it still read this terminal's browser copy and work offline; the
central block needs the server.

## Inter-branch stock transfers
**Inventory → Stock Transfers** (`/stock-transfers`) is a ledger workflow:
1. The source branch's terminal opens a request (destination branch, item/batch, quantity).
2. An administrator approves or rejects it. Approval runs one transaction: a conditional, locked
   decrement of the source batch, then an increment (or create) of the destination batch, inheriting
   expiry/cost/GTIN. Insufficient stock or a concurrent change rolls the whole approval back.
3. The requesting branch or an administrator may cancel a **pending** request. Approved/rejected
   transfers are immutable; a correction is a new opposite transfer.

Re-approving or re-sending the same request is idempotent (no second stock movement). This moves
the **shared SQL stock only**: terminals keep selling from their local copy and reconcile when they
receive/sync. It is not a replacement for the physical delivery process.

## Pricing is chain-wide
There is **no per-branch price list**. The sale price is the shared item's `basePrice`, with the
batch's `salePriceOverride` only for a value that arrived from the item/ERP master. `salePriceOverride`
is not a cashier-editable field in the UI, so a till cannot invent a branch price; ERP imports and
seeding are the only writers. This was an explicit business decision (Governance §14 Phase 5.5).

## Still global (not per branch yet)
Wasfaty credentials are read from the server .env/state files. ZATCA identity and RSD GLN now
resolve per branch when the branch row is complete, falling back to the company value otherwise
(see Governance §14 Phase 4).

## Cloud + offline branches
- Local development uses one shared `dotnet_pos` database. The cloud target uses two: `PharmaDB` for
  this app and `dotnet_pos` for the .NET POS. Full steps are in `docs/cloud-deployment.md`.
- A branch with no internet keeps selling: the sale is saved in the browser first and the SQL/cloud
  backup is retried in the background, idempotently. Cross-branch stock checks, the branch master and
  .NET login still need connectivity.
