# Branch Connection Design — mdbrnchConnection

Date: 2026-12-06
Context: running PC `DESKTOP-BRO6RMN` as a branch client (branch1 = `br-ph001` / PH001
"Al Shifa Modern Pharmacy") against the main server on `MAHMOUD-PC`, including how sales
must keep working when the main server is unreachable.

## 1. Current topology (verified in code/config)

- The central database is SQL Server **on MAHMOUD-PC itself**:
  `DATABASE_URL` host is `Mahmoud-PC`, database `dotnet_pos` (credentials redacted).
- `MAHMOUD-PC` currently runs everything on one box: SQL Server, this app's Express
  server (`:4300`), the dotnet-pos API (`:5000`, login tokens + shifts), and the frontend.
- `server/config/branch.json` is gitignored and per-PC by design
  (`server/src/branch.ts`); the shared branch list lives in `dbo.branches`
  (Settings → Branches). Fallback seed branches: `cc-br-001` RIY, `cc-br-002` JED,
  `cc-br-003` DAM, `cc-br-004` MKK — plus the real pharmacy branch `br-ph001` (PH001).
- **As of 2026-12-08 MAHMOUD-PC runs as main/admin**: its `branch.json` selects
  `cc-br-001` (the default/main branch), so this PC no longer sells or stamps documents
  as PH001. `br-ph001` is reserved for the branch till PC `DESKTOP-BRO6RMN`, whose
  `branch.json` must select `br-ph001` (see §8). Note tenant enforcement is currently
  dev-mode (`AUTH_REQUIRE_TENANT_CLAIMS` unset): with production tenant claims on, the
  login token's branch claim must equal `terminalBranch.id`.
- Frontend defaults to `http://localhost:4300`, so each PC is expected to run its own
  Express server pointed at the same central SQL database.

## 2. What already works offline (keep this design)

- **Sales are offline-first**: a sale is recorded in the browser store first (source of
  truth locally), stock is decremented locally, and the SQL backup is fire-and-forget.
  Failures land in the persisted `pendingSyncStore` queue
  (`src/store/pendingSyncStore.ts`) and are retried oldest-first by the App flush cycle.
  Replayed backups are idempotent per sale (SEC-04 in `server/src/routes/sales.ts`), so a
  retry never double-decrements SQL stock.
- **Catalogue**: boot sync with version/304 (`X-Catalogue-Version` / `X-Catalogue-Count`);
  when the server is unreachable the terminal keeps selling from its last synced copy.
- **RSD/ZATCA**: submission outboxes are local queues; delays are acceptable and flushed
  when connectivity returns.
- **Master data authority stays central**: Item Master saves go through
  `POST /api/items/import` (by design they are online-only and block with the server
  message when unreachable — sales are the offline path, master edits are not).

## 3. Failure modes when the main server/SQL is unreachable from a branch

| Function | Behaviour today | Target |
|---|---|---|
| Selling | Works (local record + persisted queue) | Keep |
| Catalogue | Works from last synced copy | Keep |
| Login / open shift | **Blocked** — shift state is not persisted (`src/store/shiftStore.ts`) and `DrawerGate` shows a dead-end error screen on any `:5000` error | Cache last open shift, fail open with banner (see §5.1) |
| Item Master edits | Blocked with server error (import-style save) | Keep blocked (intentional) |
| Cross-branch stock view | Stale/unavailable | Show local branch only, marked offline |

## 4. Recommended topology

### Phase 1 — mini-server + autonomous branch PCs (no topology rewrite)

```
MAHMOUD-PC (mini-server role)          DESKTOP-BRO6RMN (branch till)
┌──────────────────────────────┐       ┌──────────────────────────────┐
│ SQL Server  dotnet_pos       │◄─1433─│ Express :4300 (its own)      │
│ dotnet-pos :5000 (optional)  │       │ dotnet-pos :5000 (its own)   │
│ Express :4300 (admin/backup) │       │ Frontend (browser, offline)  │
└──────────────────────────────┘       │ Local queues: sales, RSD     │
        ▲ LAN (static IP/hostname)     └──────────────────────────────┘
```

Main server hardening (MAHMOUD-PC or a dedicated always-on mini PC):
- Static IP or stable DNS name; SQL Server service autostart.
- Firewall: allow TCP 1433 **only from branch PC IPs**; strong SQL login for the app.
- Power: never sleep; UPS if available.
- Scheduled full + log backups, with a **tested restore** procedure.

Branch PC:
- Own Express `:4300` and own dotnet-pos `:5000`, both pointed at the central SQL on
  MAHMOUD-PC (`DATABASE_URL`/`DOTNET_POS_DATABASE_URL` server = MAHMOUD-PC host).
- Fail-fast DB settings so a down server degrades in seconds, not hanging spinners:
  e.g. `connection_timeout=3;pool_timeout=5` in the connection string.
- `server/config/branch.json` = `{ "branchId": "br-ph001" }` for PH001
  (or `cc-br-001` if branch1 means Riyadh). The login token's branch claim must match
  this id (tenant check), so the cashier used there must belong to that branch in
  dotnet-pos.
- Frontend via `npm run dev` (:5173) or `npm run preview` (:4173) after `npm run build`;
  server via `cd server && npm run build && npm start`. Copy `server/.env` from
  MAHMOUD-PC securely (gitignored; never commit). No DB migration needed when sharing
  the same central DB.

### Phase 2 — optional simplification: centralize the API

Branch PCs become browser-only clients of `http://MAHMOUD-PC:4300` (BIND_HOST/firewall
or HTTPS reverse proxy). One server to deploy/update. Sales still work offline via the
local queue; catalogue falls back to the last synced copy. dotnet-pos can stay per-PC
(local shift/login) or also centralize — the §5.1 offline shift tolerance is still
required either way.

### Phase 3 — later resilience

- SQL log shipping / mirror to a second box or cloud backup target.
- IndexedDB for the terminal catalogue/batches (removes the ~20 MB localStorage quota
  risk at 31,839 items).
- Delta catalogue sync instead of full-body 200s after any write.

Remote-site warning: if the branch is **not** on the same LAN (internet/VPN only), do
not run SQL-over-WAN. Phase 1 assumes LAN reachability to MAHMOUD-PC; a remote branch
needs a local SQL mirror/replication design (separate assessment).

## 5. Must-fix flaws before multi-PC selling

### 5.1 Shift gate fail-closed

`useShiftStore` is not persisted and `DrawerGate` blocks the whole app on any
`GET :5000/Shift/Current` error. If dotnet-pos or SQL is unreachable, the till cannot
open at all — even though selling itself is offline-capable.

Fix: persist the last known open shift (cashier + shift id + branch) in localStorage.
- `:5000` reachable, no open shift → block as today (`OpenDrawerDialog`).
- `:5000` reachable, shift closed on another terminal for the same cashier → block.
- `:5000` **unreachable** and a cached open shift exists for the same cashier/branch →
  allow selling with a visible “offline mode” banner; open/close operations still require
  the server. Accept the stale-shift risk explicitly (single till per cashier assumed).

### 5.2 Invoice-number collisions across PCs of the same branch

`nextInvoiceNo` (`src/store/salesStore.ts`) counts from the **local** store per branch
(prefix `PH001-SIM-…`). Two PCs selling as PH001 mint identical numbers. Worse, the backup
endpoint (`server/src/routes/sales.ts`) treats same-branch + same-invoiceNo as an
idempotent replay and returns `duplicate: true` **without applying the second sale** —
the mirror silently loses it (stock never decremented in SQL).

Fixes (both):
- Backup endpoint: same `invoiceNo` but a different sale `id`/content ⇒ **409 conflict
  surfaced**, never silent duplicate. Only a true replay (same sale id) is a duplicate.
- Numbering, pick one:
  - enforce **one selling till per branch** (MAHMOUD-PC = admin/server only), or
  - terminal infix in the number (`PH001-T2-SIM-…`) after confirming format rules with
    the ZATCA advisor, or
  - server-allocated number blocks while online, with a reserved offline range.

## 6. Offline → reconnect sync order

1. `pendingSyncStore` flush replays oldest-first (receiving before dependent sales);
   each entry is removed only on a 2xx backup; failures keep their place with
   `attempts + 1`. Flush runs on App start, on the periodic interval, and should also
   run on the browser `online` event.
2. RSD outbox flushes independently (SFDA reporting delayed, not lost).
3. Catalogue boot sync: 304 if the version/count still match, else one full fetch and
   adopt (master fields from SQL; branch-local flags such as Active preserved).
4. Cross-branch stock views become fresh again once SQL is reachable.

## 7. Open decisions

1. Same LAN as MAHMOUD-PC, or remote site? (Remote ⇒ local SQL mirror design needed.)
2. One selling till per branch, or multiple PCs selling as PH001?
   (Determines how urgent the invoice-numbering fix is.)
3. Can dotnet-pos (`:5000`) run on the branch PC, or only on MAHMOUD-PC?
   (Determines mandatory vs belt-and-braces for §5.1.)
4. Does MAHMOUD-PC stay on 24×7, or should the SQL/mini-server role move to a dedicated
   always-on mini PC?

## 8. Implementation checklist (suggested order)

- [ ] Server-side: backup endpoint treats same-number/different-sale as 409 conflict.
- [ ] Frontend: persist last open shift; DrawerGate offline tolerance with banner.
- [ ] Frontend: flush pending sync on `online` event (in addition to interval/start).
- [ ] Decide + implement invoice numbering for multi-till branches (§5.2).
- [ ] MAHMOUD-PC: static IP/DNS, SQL firewall scoped to branch IPs, never-sleep, UPS,
      scheduled backups + tested restore.
- [ ] DESKTOP-BRO6RMN: install Node, clone repo, copy `server/.env` securely,
      `npm install` (root + server), create `server/config/branch.json` (`br-ph001`),
      run dotnet-pos `:5000` with a PH001 cashier, build + start server `:4300`,
      run frontend (preview preferred), verify `/health`, login, open shift,
      first catalogue sync, and a test sale showing the `PH001` invoice prefix.
- [ ] Phase 2 decision: keep per-PC `:4300` or centralize it on the mini-server.
