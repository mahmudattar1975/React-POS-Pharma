# POS Sync — Phase 1: Read-Only Analysis Report

**Status:** Analysis only. No source code, schema, or data was modified to produce this document.
**Date:** 2026-12-13 · **Scope source:** `.mdfile/POS Sync.md` (phases 1–7, strict safety rules)
**Approval gate:** Phase 2 (database implementation) starts only after review of this report.

---

## 1. Current Architecture Report

### 1.1 What actually runs today (verified on this machine)

```
┌──────────────────────────── Browser terminal (per pharmacy PC) ────────────────────────────┐
│ React SPA (Vite :5173)                                                                      │
│  · Zustand stores persisted in localStorage = PRIMARY record (catalogue, cart, sales…)     │
│  · pendingSyncStore: browser outbox — failed backups queued, retried on boot + every 60s    │
└──────┬──────────────────────────────────────────────┬──────────────────────────────────────┘
       │ JWT (dotnet-pos issued)                      │ JWT (same token, tenant claims)
       ▼                                              ▼
┌──────────────────────┐                  ┌──────────────────────────────────────────────────┐
│ dotnet-pos (.NET)    │                  │ Express + Prisma server (:4300, this repo/server)│
│ :5000 — SEPARATE     │                  │ · Catalogue sync (GET /api/items, ETag/304)        │
│ codebase, NOT on     │                  │ · Sales/returns/purchase/receiving mirrors         │
│ this machine (path   │                  │ · Stock transfers (central ledger, approval moves) │
│ in posApi.ts header  │                  │ · Replenishment (Phase 0–7 built this year)        │
│ points elsewhere)    │                  │ · Reports, ZATCA, Wasfaty, RSD                     │
│ · Cashier auth/JWT   │                  └──────────────────────┬───────────────────────────┘
│ · Shifts/drawer      │                                         │
│ · pos/pos_item/      │                                         ▼
│   pos_payment/sale   │                  ┌──────────────────────────────────────────────────┐
└──────────────────────┘                  │ SQL Server: ONE shared database `dotnet_pos`     │
                                          │ · EF tables (dotnet-pos): cashier, shift, pos…   │
                                          │ · Prisma tables (Express): sales, items, batches…│
                                          │ · 177 FKs, CatalogueVersion triggers, no procs   │
                                          └──────────────────────────────────────────────────┘
```

Key facts that differ from the target architecture in `POS Sync.md`:

| Target (doc) | Reality today |
|---|---|
| Local DB per pharmacy + Central DB at HQ | **One shared SQL database**; every terminal's Express mirror writes to the same `dotnet_pos`. Branch separation is by `companyId/branchId` tenant scoping, not physical databases. |
| .NET 10 API is the backend | **Two backends**: dotnet-pos (.NET, :5000) owns auth/shift/pos-sale creation; Express (:4300) owns catalogue, mirrors, transfers, replenishment, reports. The .NET source is not on this machine. |
| Terminals talk only to local API over LAN | Terminals talk to **both** :5000 (login/shift/sale posting) and :4300 (catalogue sync + mirrors), plus Erikson/ERP read-only APIs where configured. |
| Automatic bidirectional sync with ACK | **Best-effort mirrors** with a browser-side retry queue (`pendingSyncStore`). No Outbox/Inbox tables, no ACK protocol, no pull cursor. |

### 1.2 Existing flows (verified in code)

- **Boot:** `syncSharedCatalog` → `GET /api/items` with `?v=` — server answers 304 via `CatalogueVersion` row (maintained by triggers on `items`/`ItemBarcodes`), so unchanged catalogues cost one PK lookup. Cold build is one full read (21MB JSON, ~5s, cached in server memory afterwards, pre-gzipped).
- **Login/shift:** JWT from dotnet-pos `POST /Account/Login`; claims carry `cashierId`, username, roles, `isAdmin`, and env-mapped `companyId`/`branchId` claims. Token lives in `sessionStorage` (SEC-11); terminal's own branch comes from `server/config/branch.json` (`cc-br-001` here) and `requireTenant` rejects mismatches. **BranchId is never trusted from the body in the Express layer** — already compliant with requirement 12 for the Express side.
- **Sale:** POSPage builds the invoice locally → dotnet-pos `createSale` (pos tables, commission) → Express mirror `backupSale` (sales/sale_lines/payments, stock decrement on SQL batches). Mirror failure queues into `pendingSyncStore` (persisted), retried on boot + every 60s. Server-side idempotency exists: duplicate `(id, invoiceNo)` per company returns `{duplicate:true}` (sales.ts), and `invoiceNo` is unique.
- **Receiving:** browser `receiveStock` → Express backup with a **ledger table** `receiving_backup_events` (event id unique per company+branch+kind) — the closest existing pattern to the target Inbox idempotency.
- **Transfers:** central ledger in the shared DB; approval atomically moves batch quantities with conditional decrements; allocation transfers link to replenishment requests.
- **Numbers:** `document_counters` table already assigns per-branch/per-kind document numbers centrally.

### 1.3 Scale snapshot (this dev database — production will differ)

`items` 31,848 · `ItemBarcodes` 150 · `batches` 15 · `sales` 3 · `pos` 39 · `shift` 2 · `purchase_invoices` 4 · `stock_transfers` 0. Five branches seeded for company `cc-co-001` (RIY is `isHq`).

## 2. Database Mapping Document

One physical database, **two migration systems** (`_prisma_migrations` + `__EFMigrationsHistory`) and **four trigger-maintained behaviours**. Table ownership matters for any split:

| Table(s) | Owner | PK | Tenant cols | Notes for sync design |
|---|---|---|---|---|
| `cashier`, `cashier_branches`, `roles`, `role_permissions`, `permissions` | dotnet-pos (EF) | `Id` INT identity | — | Auth source. Per-branch machine credentials for sync must be issued against this + branch master. |
| `shift`, `shift_cash_movement`, … | dotnet-pos (EF) | `Id` | branch via cashier | Close-shift records originate here; sync payload = close summary + movements. |
| `pos`, `pos_item`, `pos_payment`, `pos_return*` | dotnet-pos (EF) | `Id` | — | The .NET sale record (commission). The Express `sales` mirror is the ERP copy of the same event — **two sale records exist today**. |
| `sales`, `sale_lines`, `payments` | Express (Prisma) | `id` NVARCHAR(100) (client GUID) | `companyId`, `branchId` | `invoiceNo` UNIQUE. GUIDs already client-generated (`crypto.randomUUID()` in POSPage) — satisfies target requirement 3 for sales. |
| `return_records`, `return_lines` | Express | `id` GUID | company/branch | References original sale by `originalInvoiceId` + line ids — ordering constraint for sync (sale must arrive first). |
| `items`, `ItemBarcodes`, `Units`, `Categories`, `BrandMaster`, `Manufacturers`, `CustVendor`, `Locations` | Shared master (recently also dotnet-pos-adjacent tables) | `items.id` DECIMAL(8,0) row-number; aliases text `legacyId` | company via branches | Triggers: `items_catalogue_version_bump`, `itembarcodes_catalogue_version_bump`, `items_sync_cosmetic_barcode`, `items_sync_master_keys` (text↔FK key sync). CatalogueVersion row currently `822 / 31848`. |
| `batches` | Express mirror of browser stock | `id` NVARCHAR(100) | company+branch (composite FK to branches) | `qtyOnHand` in base units; cost from purchase invoice at receiving. |
| `purchase_invoices`, `purchase_lines` | Express mirror | client document id | company/branch | Payables mirror; stock not moved here (receiving does that). |
| `stock_transfers`, `stock_transfer_lines` | Express ledger | client id + `transferNo` UNIQUE | company | Approval moves stock conditionally; allocation links added Phase 3. |
| `receiving_backup_events` | Express | event id | company+branch+kind unique | Existing idempotency ledger pattern to generalize. |
| `document_counters` | Express | (branch, kind) | company | Per-branch invoice numbering already centralised. |
| `CatalogueVersion` | Triggers | singleton row | — | Version bump per items/aliases write; the seed of a change-log. |
| `replenishment_*`, `purchase_orders*`, `item_daily_sales`, `notification_deliveries`, delivery/* | Express (added 2026) | mixed | company/branch scoped | Not sync-relevant except transfers/requests interplay. |

**Absent today (target requires):** `SyncOutbox`, `SyncInbox`, `SyncLog`, `SyncErrors`, `SyncPullCursor`, `SyncReceipts`, `MasterDataChangeLog`, any per-branch sync credential, any ACK/retry schedule beyond the browser queue, any inventory-ledger `MovementId` (stock moves are delta updates on `batches.qtyOnHand`, not append-only ledger rows).

**Stored procedures:** none. **Views:** none relevant. **Indexes:** 177 FKs; key indexes exist (`sales(companyId,branchId,date)`, items barcode/itemCode/legacyId/nameEn, batches branch/item/batchNo, plus Phase 8 read indexes).

## 3. Proposed Database Schema (Phase 2 — for approval, NOT applied)

Additive only. No renames/drops. Two deployment shapes re-use the **same** tables:

- **Branch deployment** (local API + local DB): owns `SyncOutbox` (local), `SyncPullCursor`, `SyncLog`, `SyncErrors`.
- **HQ deployment** (central API + central DB): owns `SyncInbox`, `SyncReceipts`, `MasterDataChangeLog`, and consolidated copies of sales/payments/movements.
- Each deployment keeps today's tables; sync tables are new. Columns marked *(add)* are additive alterations.

### 3.1 Local (branch) additions

```sql
CREATE TABLE SyncOutbox (
  MessageId     UNIQUEIDENTIFIER NOT NULL,          -- GUID, generated at commit time
  BranchId      NVARCHAR(100) NOT NULL,              -- from tenant, never body
  CompanyId     NVARCHAR(100) NOT NULL,
  EntityType    NVARCHAR(50)  NOT NULL,              -- Sale | Return | Payment | ShiftClose | StockMovement | PurchaseMirror
  EntityId      NVARCHAR(100) NOT NULL,              -- existing client GUID (sale id etc.)
  SequenceNo    BIGINT IDENTITY(1,1) NOT NULL,       -- per-branch ordering (tie-breaker under clock skew)
  PayloadJson   NVARCHAR(MAX) NOT NULL,              -- frozen event snapshot
  PayloadHash   VARBINARY(32) NOT NULL,              -- SHA-256, tamper/duplicate detection
  Status        NVARCHAR(20)  NOT NULL DEFAULT 'pending',  -- pending|sent|acked|failed|dead
  Attempts      INT NOT NULL DEFAULT 0,
  NextRetryAt   DATETIME2 NULL,
  LastError     NVARCHAR(1000) NULL,
  CreatedAt     DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
  CONSTRAINT PK_SyncOutbox PRIMARY KEY (MessageId),
  CONSTRAINT UQ_SyncOutbox_Branch_Entity UNIQUE (BranchId, EntityType, EntityId),
  CONSTRAINT UQ_SyncOutbox_Branch_Seq UNIQUE (BranchId, SequenceNo)
);
CREATE INDEX IX_SyncOutbox_Pending ON SyncOutbox (BranchId, Status, NextRetryAt, SequenceNo);

CREATE TABLE SyncPullCursor (
  BranchId NVARCHAR(100) NOT NULL,
  Consumer  NVARCHAR(50)  NOT NULL,                  -- 'MasterData'
  CursorSeq BIGINT NOT NULL DEFAULT 0,               -- last MasterDataChangeLog.Seq applied
  UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
  CONSTRAINT PK_SyncPullCursor PRIMARY KEY (BranchId, Consumer)
);

CREATE TABLE SyncLog (      -- append-only audit of every push/pull attempt (worker-local)
  Id BIGINT IDENTITY PRIMARY KEY, BranchId NVARCHAR(100) NOT NULL,
  Direction NVARCHAR(10) NOT NULL,                  -- push|pull
  MessageCount INT NOT NULL, Result NVARCHAR(500) NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
CREATE TABLE SyncErrors (   -- poison messages needing operator attention
  Id BIGINT IDENTITY PRIMARY KEY, MessageId UNIQUEIDENTIFIER NULL,
  BranchId NVARCHAR(100) NOT NULL, Error NVARCHAR(2000) NOT NULL,
  PayloadJson NVARCHAR(MAX) NULL, CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(), ResolvedAt DATETIME2 NULL
);
```

### 3.2 Central (HQ) additions

```sql
CREATE TABLE SyncInbox (
  BranchId    NVARCHAR(100) NOT NULL,
  MessageId   UNIQUEIDENTIFIER NOT NULL,
  CompanyId   NVARCHAR(100) NOT NULL,
  EntityType  NVARCHAR(50) NOT NULL,
  EntityId    NVARCHAR(100) NOT NULL,
  SequenceNo  BIGINT NOT NULL,
  PayloadHash VARBINARY(32) NOT NULL,
  ReceivedAt  DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
  CONSTRAINT PK_SyncInbox PRIMARY KEY (BranchId, MessageId),   -- unique per requirement 5
  CONSTRAINT UQ_SyncInbox_Entity UNIQUE (BranchId, EntityType, EntityId)
);
CREATE TABLE SyncReceipts (   -- ACK ledger returned to branches
  BranchId NVARCHAR(100) NOT NULL, MessageId UNIQUEIDENTIFIER NOT NULL,
  AckAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(), Result NVARCHAR(100) NOT NULL,
  CONSTRAINT PK_SyncReceipts PRIMARY KEY (BranchId, MessageId)
);
CREATE TABLE MasterDataChangeLog (  -- HQ append-only feed for items/barcodes/UOM/prices/transfers/users
  Seq BIGINT IDENTITY(1,1) PRIMARY KEY,
  CompanyId NVARCHAR(100) NOT NULL, EntityType NVARCHAR(50) NOT NULL, EntityId NVARCHAR(100) NOT NULL,
  Operation NVARCHAR(10) NOT NULL,            -- upsert|delete
  PayloadJson NVARCHAR(MAX) NOT NULL, ChangedBy NVARCHAR(100) NOT NULL,
  ChangedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
  CONSTRAINT UQ_Mdcl_Entity UNIQUE (CompanyId, EntityType, EntityId)  -- latest-state per entity
);
```

### 3.3 Additive alterations to existing tables (central copies)

- `sales`, `payments`, `return_records` *(add)*: `OriginBranchId`, `SourceMessageId UNIQUEIDENTIFIER NULL`, `SyncedAt DATETIME2 NULL` — consolidated copies carry provenance; local originals leave as-is.
- `batches` stays branch-local state; central gets `BranchStockSummary` as today’s aggregates (already computed by reports) — **no second stock-burning copy of batches**.
- Inventory ledger *(new, Phase 6)*: `InventoryMovements(MovementId GUID PK, BranchId, ItemId, QtyDelta, Reason, SourceEntityType/Id, CreatedAt)` — append-only; `batches.qtyOnHand` remains the fast read path, ledger is the audit/reconciliation source.

## 4. Entity Relationship Diagram

```mermaid
erDiagram
    COMPANIES ||--o{ BRANCHES : has
    BRANCHES ||--o{ SALES_LOCAL : sells
    SALES_LOCAL ||--o{ SALE_LINES : contains
    SALES_LOCAL ||--o{ PAYMENTS : paid_by
    SALES_LOCAL ||--o{ RETURN_RECORDS : may_return
    BRANCHES ||--o{ SYNC_OUTBOX : emits
    SYNC_OUTBOX }o--|| SYNC_INBOX : "same MessageId, ACKed via"
    SYNC_INBOX ||--|| SYNC_RECEIPTS : produces
    MASTER_DATA_CHANGELOG ||--o{ SYNC_PULL_CURSOR : "consumed by branches"
    ITEMS ||--o{ ITEM_BARCODES : aliases
    ITEMS ||--o{ BATCHES : stocked_as
    BATCHES ||--o{ INVENTORY_MOVEMENTS : explained_by
    STOCK_TRANSFERS ||--o{ STOCK_TRANSFER_LINES : moves
    SYNC_OUTBOX {
        uniqueidentifier MessageId PK
        bigint SequenceNo
        nvarchar Status
        datetime2 NextRetryAt
    }
    SYNC_INBOX {
        nvarchar BranchId PK
        uniqueidentifier MessageId PK
        varbinary PayloadHash
    }
```

## 5. Synchronization Flow Diagram

```mermaid
sequenceDiagram
    participant POS as POS terminal (browser)
    participant L as Local API + Local DB
    participant W as Local sync worker (30s + immediate)
    participant C as Central API + Central DB

    POS->>L: complete sale (localStorage first)
    L->>L: BEGIN TX: insert sale + payments + stock delta + SyncOutbox rows
    L-->>POS: 200 committed (internet NOT required)
    W->>L: claim pending (BranchId, SequenceNo order, batch ≤200)
    W->>C: POST /sync/push  (per-branch machine JWT, BranchId from token)
    C->>C: BEGIN TX: insert SyncInbox (PK BranchId+MessageId) — dup = skip, still ACK
    C->>C: apply entity idempotently by (BranchId, EntityId) + write SyncReceipts
    C-->>W: ACK {messageIds[], cursor}
    W->>L: mark outbox acked (delete or retain 30d)
    Note over W,C: failure → exponential backoff (5s→60s→5m cap, jitter), SyncErrors after 10 tries
    C->>W: GET /sync/pull?cursor=N (same worker tick)
    W->>L: apply MasterDataChangeLog deltas in TX + advance SyncPullCursor
    W-->>POS: status indicator (pending/failed counts, last sync)
```

Ordering guarantees: per-branch `SequenceNo` FIFO from the outbox; returns/cancellations reference sales already ACKed or in the same batch ahead of them. Master-data pull is cursor-based and gap-safe (re-request from last applied Seq).

## 6. Migration Plan

| Step | Change | Risk / rollback |
|---|---|---|
| 0 | Nothing in production. This report reviewed. | — |
| 1 | **Central first:** create `SyncInbox`, `SyncReceipts`, `MasterDataChangeLog` + additive provenance columns on central copies. No behaviour change. | Additive only; rollback = drop new tables (empty). |
| 2 | **Branch:** create `SyncOutbox`, `SyncPullCursor`, `SyncLog`, `SyncErrors`; backfill outbox = one `Sale`-type message per already-mirrored sale has **not** happened — flag historical sales `SyncedAt` via the sales mirror's own presence (no re-send storm). | Additive; worker not yet running = zero effect. |
| 3 | Local worker in **shadow mode**: builds payloads, logs, sends nothing (or sends to central staging). Compare counts vs mirrors for a week. | Kill-switch env flag; mirrors keep working as today. |
| 4 | Central push endpoint live with per-branch machine credentials (new `SyncClients` table: BranchId → hashed secret/client-id; **not** user JWTs). Branch workers enable per branch, HQ→branch pull next. | Per-branch flag; rollback = disable worker, mirrors continue. |
| 5 | Inbox becomes system of record for consolidated sales/payments; branch mirrors become the local outbox source (single-write path replaces dual browser-mirror). Browser queue remains as last-resort. | Dual-write window with Inbox dedupe protecting both paths. |
| 6 | Master-data delta pull replaces full-catalogue boot sync when version≠304 (CatalogueVersion stays as the cheap change detector; changelog gives the delta). | Fallback to full sync retained. |
| 7 | Inventory ledger + reconciliation job (Phase 6 of target doc): movements emitted alongside stock deltas; nightly branch-vs-central comparison report; discrepancies to `SyncErrors`. | Ledger append-only; batches untouched. |
| 8 | Decommission direct shared-DB writes from terminals' servers once a branch is on split deployment (one branch at a time, soak, then next). | Per-branch rollback = repoint its Express `DATABASE_URL` to shared DB (mirrors resume). |

Deployment note: local and central are the **same Express codebase** with different env (branch identity + sync URLs) — no .NET rewrite; dotnet-pos remains the auth/shift authority on each side (its local instance issues branch JWTs; central accepts machine credentials only for sync endpoints, never user JWTs).

## 7. Risks and Conflicts Report

| # | Risk | Evidence today | Mitigation in design |
|---|---|---|---|
| R1 | **Two migration systems** (EF + Prisma) on one DB | `_prisma_migrations` + `__EFMigrationsHistory`, 177 FKs | Phase 2 assigns table ownership; sync tables owned by one system only (Prisma/Express side), EF tables untouched. |
| R2 | **Dual sale records** (`pos` in dotnet-pos vs `sales` mirror) | Both exist; commission lives in dotnet-pos | Sync payload sourced from the Express mirror (has lines/payments/stock deltas); dotnet-pos stays local-only for auth/commission. |
| R3 | **Clock skew** across pharmacy servers | Each pharmacy has own Windows Server clock | Ordering by per-branch `SequenceNo`, never wall-clock; `ChangedAt` informational only. |
| R4 | **GUID collisions** | Sale/return ids already client `crypto.randomUUID()`; items use DECIMAL row ids + `legacyId` bridge | MessageId = fresh GUID server-side at commit; EntityId reuses existing client GUIDs; item master sync keys on EntityId=`legacyId`/barcode, never local row numbers. |
| R5 | **Duplicate stock deduction** | Transfers move stock at approval; receiving decrements batches | Inventory ledger is append-only with `MovementId` PK; batches remain derived state — reconciliation job (Phase 6) detects drift instead of trusting deltas. |
| R6 | **Master-data write conflicts** | Today any terminal can import items uphill | Central-wins for items/UOM/prices (changelog origin = HQ); branch-local item edits become proposals, not overwrites. Needs owner ruling (§8). |
| R7 | **OTP-style credential leakage** | Sync machine secrets must never reach browsers | Sync credentials live only in server env/secret store; JWT user tokens never accepted on sync endpoints and vice versa. |
| R8 | **Catalogue payload size** | Full sync = 21MB JSON (measured) | Delta pull via changelog; full sync only on first install / cursor loss. |
| R9 | **Ordering: return before sale arrives** | Returns reference `originalInvoiceId` | Outbox FIFO per branch + same-batch ordering; central applies in SequenceNo order inside one TX per batch. |
| R10 | **Partial failure mid-batch** | — | Inbox insert + entity apply + receipt in ONE central TX per batch; retry replays whole batch safely (dedupe by PK). |
| R11 | **dotnet-pos source unavailable here** | Path in `posApi.ts` absent on this machine | Phases 2–4 touch only Express + SQL; any dotnet-pos change (e.g. emitting outbox on its side) is a separate workstream needing that repo. |
| R12 | **Parallel work in this tree right now** | Another session is actively editing auth/schema on `main` | Phase 2 starts only after that lands; sync schema is additive and conflict-free by design. |

## 8. Decisions Needed From Owner (before Phase 2)

1. **Topology confirmation:** one Express deployment per pharmacy (local) + one at HQ (central), sharing this codebase — as §6 assumes?
2. **Master-data authority:** HQ-wins for items/prices (recommended) — confirm branch item edits become proposals.
3. **dotnet-pos scope:** is its source available somewhere for Phase 3+ (or stays untouched, sync fed only from the Express mirror)?
4. **Rollout order:** pilot on RIY (HQ branch itself, `isHq`) first as both sides, then one real branch?
5. **Retention:** ACKed outbox rows deleted after 30 days locally (recommended) vs kept forever?

---
*End of Phase 1. No code, schema, or data was modified during this analysis. Awaiting approval to proceed to Phase 2 (additive sync schema + indexes, scripts produced separately for review).*

---

## 9. Phase 2 Implementation Record (approved 2026-12-13)

Owner approved proceeding with the recommended defaults: same Express codebase locally + centrally, HQ-wins master data, dotnet-pos untouched (sync fed from the Express mirror), RIY as pilot, 30-day ACKed-outbox retention.

**Applied:** migration `20261209270000_pos_sync_schema` (additive only) — seven new tables (`SyncOutbox`, `SyncPullCursor`, `SyncLog`, `SyncErrors`, `SyncInbox`, `SyncReceipts`, `MasterDataChangeLog`) with the unique/index contracts from §3, plus nullable provenance columns (`originBranchId`, `sourceMessageId`, `syncedAt`) on `sales`, `payments`, `return_records`. Prisma models added (`schema.prisma`), client regenerated, server builds.

**Deviation from §3 (deliberate):** `MasterDataChangeLog` has **no** unique constraint on `(CompanyId, EntityType, EntityId)` — a change log must keep every change; latest-state lookups use the `IX_Mdcl_Entity` index + `Seq` ordering instead.

**Verified live:** tables/columns present; existing `sales` rows untouched (3 before = 3 after); duplicate `(BranchId, EntityType, EntityId)` outbox insert rejected by `UQ_SyncOutbox_Branch_Entity`; identity `SequenceNo` assigns correctly; test transaction rolled back (0 rows); server build green. No worker code yet — tables are inert until Phase 3.

---

## 10. Phase 3 Implementation Record (Local Sync Engine)

**Status:** Implemented and live-verified 2026-12-13. Central receiver is Phase 4; the wire contract below is frozen here so Phase 4 implements exactly it.

**Built:**
- `server/src/sync/outbox.ts` — `enqueueSyncMessage` (GUID message id, SHA-256 payload hash, frozen JSON snapshot) called **inside the existing sale/return transactions** in `routes/sales.ts`: a committed sale always carries its outbox row, a rolled-back sale never does. Payloads reference items by browser id + barcode + local row id (central resolves by legacyId/barcode, never by foreign row numbers).
- `server/src/sync/worker.ts` — claim-ordered batches (SequenceNo FIFO) → `POST {SYNC_CENTRAL_URL}/api/sync/push` with machine credentials (`X-Sync-Client-Id`/`X-Sync-Secret`) → per-message ACK settlement; transport/central failures retry with backoff 5s→15s→45s→2m→5m (+20% jitter), `dead` + `SyncErrors` row at 10 attempts; one `SyncLog` row per worked tick. Stateless across restarts (claims re-read from DB each tick).
- Scheduler in `index.ts` (`startSyncWorker`): runs only when `SYNC_ENABLED=true` with central URL + credentials; interval `SYNC_INTERVAL_SECONDS` (default 30); branch from `SYNC_BRANCH_ID` or the deployment's `branch.json`.
- Migration `20261209280000_sync_audit_columns`: audit shadow columns on the seven sync tables (the Prisma audit extension stamps every model — without them the first outbox insert failed validation, found live).

**Wire contract (Phase 4 must implement):** `POST /api/sync/push` body `{messages:[{messageId, sequenceNo, entityType, entityId, payloadJson, payloadHash}]}` → `{acks:[{messageId,result}], rejected:[{messageId,error}]}`. Acked includes duplicates (idempotent re-ACK).

**Verified live:** sale POST 201 → outbox row in same TX → worker pushed to a stub central (client-id header + sequence order captured) → row `acked`, `SyncLog` written. Unit: 6 worker/outbox tests + extended mirror-integrity (exactly one outbox message per sale, replay does not re-enqueue). Test data cleaned; server restarted with sync disabled (default) so dev state is inert.

---

## 11. Phase 4 Implementation Record (Central Sync Engine)

**Status:** Implemented and live-verified 2026-12-13. Committed separately from Phase 3.

**Built:**
- `SyncClients` machine credentials (migration `20261209290000_sync_clients`): only SHA-256 secret hashes stored; provisioning via `npm run sync:client:create -- --branch=<id>` prints the secret once. Verification is constant-time (`timingSafeEqual`); the branch identity always comes from the credential record, never the body.
- `POST /api/sync/push` (mounted before the user-JWT gate, own machine auth): per-message hash verification → transactional dedupe by `(BranchId, MessageId)` and `(BranchId, EntityType, EntityId)` → entity apply (`Sale`/`Return` inserts with `originBranchId`/`sourceMessageId`/`syncedAt` provenance; items resolved by legacyId/barcode, never by foreign row ids; pre-existing rows ack as `duplicate`) → `SyncInbox` + `SyncReceipts` in the same central transaction; per-message rejects don't abort the batch.
- `GET /api/sync/pull?cursor=&limit=` — `MasterDataChangeLog` delta feed for branch-side application (Phase 5 wires the local applier + changelog producers on HQ item writes).
- **Loopback note:** in the single-database dev topology the central apply correctly acks `duplicate` (the sale already exists locally); in the target split deployment the same code inserts the consolidated copy. Both paths are unit-tested.

**Verified live:** provisioned a branch machine client → sale created → worker pushed to the real `/api/sync/push` on the same server → outbox `acked`, inbox + receipt (`duplicate`) written; pull with machine auth `200`, wrong secret `401`. Test client/rows cleaned afterwards. Unit: 5 central tests (apply, duplicate-by-message, hash/unknown-item rejects, 401, pull cursor).

---

## 12. Phase 5 Implementation Record (React/UI Integration)

**Status:** Implemented and live-verified 2026-12-13.

**Built:**
- **Changelog producer (HQ):** `server/src/sync/changelog.ts` (`recordMasterDataChanges`, one `createMany` batch) wired into the item-import success path (`server/src/routes/items.ts`) — every imported/updated item appends an `Item/upsert` row with the shared-catalogue payload (incl. alias barcodes) and the importing user. Best-effort by design: a lost log write never fails the import; the full-catalogue sync remains the safety net.
- **Pull applier (branch):** `pullAndApply` inside `runSyncTick` (`server/src/sync/worker.ts`) runs after the push step even with zero outbox rows. Each batch applies in ONE local transaction atomically with the `SyncPullCursor` advance (crash mid-batch replays the same range idempotently): Item upserts resolve by legacyId/barcode, create via `ensureItemId` when unknown, `delete` soft-deactivates (`isActive=false`), alias barcodes replace the `ItemBarcodes` set; unknown entity types are skipped while the cursor still advances. `HttpTransport.pull` implemented against `GET /api/sync/pull`.
- **Status API (user JWT, after tenant gate):** `GET /api/sync/status` (outbox counts by state, last `SyncLog`, last unresolved `SyncErrors` entry) and admin-only `GET /api/sync/branches` (HQ monitoring: per-branch inbox counts + last receipt time). Mounted via `syncStatusRouter` after `requireTenant`; the machine router falls through unmatched paths.
- **UI:** `SyncStatusIndicator` chip in the sidebar footer (`AppLayout`) polling every 30s — hidden when sync is disabled on the deployment, flips to "Sync offline" when the local server is unreachable (sales never blocked), warns on dead/error state, tooltip shows last sync time + last error. HQ "Branch Sync Monitoring" table at the top of the Reports tab in `HqReplenishmentPage`. Arabic translations added.

**Verified live (loopback):** seeded one `MasterDataChangeLog` Item row → worker pulled it (`pulled=1` in `SyncLog`), cursor advanced to seq 1, item created locally with its alias barcode; `GET /api/sync/status` and `/branches` returned 200 with the branch JWT, and `/status` without auth returned 401. Test rows/client cleaned afterwards; server restarted with sync disabled (default inert). Unit: 7 new Phase 5 tests (pull upsert+alias+cursor, unknown-entity skip, failure replay, delete-deactivate, changelog writer, status/branches builders) — 18 sync tests total, all green; `build:all` passes.

---

## 13. Phase 6 Implementation Record (Inventory Ledger + Reconciliation)

**Status:** Implemented and live-verified (sale path) 2026-12-13.

**Built:**
- `InventoryMovements` append-only ledger (migration `20261209300000_inventory_movements`): signed qty, batch/item/branch keys, reference (Sale/Return + document id), optional `sourceMessageId` provenance, `balanceAfter` for locally-booked movements.
- Writer `server/src/inventory/ledger.ts` (`recordInventoryMovement`) called inside the SAME transaction as the stock mutation: sale decrement in `POST /api/sales` (balance re-read after the conditional update), return restock in `POST /api/sales/returns`, and central mirror rows (`sync_sale`/`sync_return`, `balanceAfter=null`) in the Phase 4 push applier — crash between stock write and ledger write is therefore impossible.
- Reconciliation (`buildReconciliation` + admin `GET /api/sync/reconcile?branchId=`): per batch, latest local ledger balance vs live `batches.qtyOnHand`; reports checked count, total movements, last movement time, and signed mismatches (missing batches report qtyOnHand 0). Mirror rows never enter the balance check. Forward-only: batches untouched by the ledger are out of scope (receiving/transfers keep their own ledgers).
- UI: "Stock reconciliation" section under Branch Sync Monitoring in HQ Reports — branch picker, Balanced/mismatch chip, mismatch table (batch, ledger balance, on hand, delta); Arabic translations added.

**Verified live:** real sale via API against a stocked batch wrote movement `qty=-2, balanceAfter=163` (165−2) in the same TX, and `/reconcile` returned `balanced=true`. The live return leg could not complete due to a PRE-EXISTING schema drift unrelated to this phase (`sale_lines.incentiveType` exists in `schema.prisma:118` but the column is absent in the DB, so any return 502s at `tx.saleLine.update` and rolls back atomically); return movements are covered by the in-memory mirror-integrity suite. Test sale/movement deleted and batch qty restored afterwards. Unit: 4 new ledger tests + updated central/mirror fakes — 22 sync tests + mirror-integrity (12) green. Note: 51 pre-existing failures in incentives/branches/stockTransfers/replenishment suites come from the parallel session's permission-mock breakage (`Cannot read properties of undefined` in the permission check), not from sync changes.

---

## 14. Phase 7 Implementation Record (Resilience Test Suite)

**Status:** Implemented 2026-12-13. Final sync phase.

**Built:** `server/tests/sync/phase7.test.ts` (5 tests) against the real worker + ledger with a Phase-4-semantics fake central (dedupe by messageId):
- **Offline → recovery:** unreachable central marks rows `failed` with attempts/backoff and no loss; the next healthy tick acks both rows and the central applies each entity once.
- **Restart replay:** central applies, then the response is "lost" (transport throws) → local rows stay `failed`; after a simulated restart the same messageIds are re-pushed, the central acks `duplicate`, and the entity is still applied exactly once.
- **Concurrent ticks:** two `runSyncTick` calls racing the same claim both settle `acked` while the deduping central applies each entity once.
- **Dead-lettering:** after `maxAttempts` the row goes `dead` with a `SyncErrors` record and is never claimed again.
- **Stock match:** a sale/sale/return movement chain (balances 20→17→15→16) reconciles `balanced=true`; tampering `qtyOnHand` by −2 surfaces as a signed mismatch (`ledgerBalance=16, qtyOnHand=14, delta=-2`).

**Totals:** sync suites now 27 tests (6 worker/outbox Phase 3 + 5 central Phase 4 + 7 pull/status Phase 5 + 4 ledger Phase 6 + 5 resilience Phase 7), plus the 12-test mirror-integrity suite covering sale/return idempotency through the HTTP routes. All green; `build:all` passes.

---

## 15. Phase 6 Drift Fix (`sale_lines.incentive*` columns)

**Status:** Fixed and live-verified 2026-12-14.

**Root cause:** `SaleLine.incentiveType/incentiveRate/incentiveAmount` exist in `schema.prisma` (lines 118–120, incentive Phase A snapshot fields mirroring the frontend `SaleLine` type) but no migration ever added them to `dbo.sale_lines`. `prisma migrate status` reported "up to date" because the migration history itself was consistent — the columns were simply never migrated. Every `saleLine.update` (the return path's `returnedQty` write) failed with "column does not exist" and rolled back the whole return. Server sale creation never mapped these fields, which is why sales worked while returns 502'd. No other `sale_lines` columns were missing.

**Fix:** migration `20261209310000_sale_lines_incentive_columns` adds the three nullable columns (`NVARCHAR(100)`, `DECIMAL(12,4)`, `DECIMAL(12,3)`) idempotently (`COL_LENGTH` guards), applied live and marked via `migrate resolve`. No code change needed.

**Verified live:** sale `201` → return `201` (previously `502`), ledger movements `sale −2 →163`, `return +1 →164`, batch `qtyOnHand=164`, `returnedQty=1`, `/api/sync/reconcile` `balanced=true`. Test documents/movements deleted and batch restored to 165 afterwards. 39 sync+mirror tests still green.

**Snapshot wiring completed 2026-12-14:** `validation/sales.ts` now validates and carries `incentiveType` (`percent|amount`), `incentiveRate`, `incentiveAmount` per line (preserved as sent, never recomputed server-side); `routes/sales.ts` persists them on the sale line; `sync/outbox.ts` includes them in the Sale payload; the central applier in `routes/sync.ts` stores them on the consolidated line. Verified live: sale with `percent/5/0.5` populated `dbo.sale_lines` (`percent|5.0000|.500`) and the outbox payload; mirror-integrity and central suites assert the snapshot on both paths (39 tests green). Test data cleaned, batch restored.

---

## 16. Split Deployment Live Verification (Branch RIY ↔ HQ, Separate Databases)

**Status:** Verified end-to-end 2026-12-14. HQ ran on a fresh `dotnet_pos_hq` database (port 4302), branch RIY (`cc-br-001`) on `dotnet_pos` (port 4301, `SYNC_ENABLED=true`, machine client provisioned in HQ).

**Push (branch → HQ):** sale created via branch API → outbox → worker → HQ `POST /api/sync/push` → HQ `sales` inserted with `originBranchId=cc-br-001`, `sourceMessageId` + `syncedAt` set, `SyncInbox` + receipt `result='applied'` (true insert path, not loopback `duplicate`), HQ mirror movement `sync_sale qty=-1 balanceAfter=NULL`, incentive snapshot preserved on the consolidated line. Branch outbox settled `acked`.

**Pull (HQ → branch):** `MasterDataChangeLog` Item row seeded in HQ → branch worker pulled it (`pulled=1`), item + alias barcode created in branch DB, `SyncPullCursor` advanced to seq 1.

**Second drift found & fixed:** a fresh database built from migrations alone misses the audit columns (`CreatedBy/UpdatedBy/CreatedById/UpdatedById`) that exist only as manual edits in the live `dotnet_pos` — central sale insert initially failed `column CreatedBy does not exist` per-message (and the retry/backoff machinery correctly absorbed it). Fix: migration `20261209320000_audit_columns_backfill` adds the four audit columns (schema types) to all 53 mapped tables, fully guarded; applied to both databases. Fresh-HQ recipe: create DB → apply all `migration.sql` via sqlcmd in folder order (legacy migrations contain `GO`, so `prisma migrate deploy` cannot run them) → `prisma migrate resolve --applied` each → seed `branches` + referenced item masters cross-DB → provision sync client → start HQ server.

**Cleanup:** both test servers stopped, HQ database dropped, branch sale/item/cursor/log rows deleted, batch qty restored to 165, default server restarted on :4300 (sync disabled).
