# Open Shift — Phased Build (actual system)

Source spec: `.mdfile/openDrawer.md`. Companion: `.mdfile/CloseDrawer-phases.md` (close side, built).
Standards: `.mdfile/Maindeign.md` (Data Integrity > Business Logic > Performance > Security > …).

## Stage 1: Existing open-shift system (verified)

| Part | Actual mechanism |
|---|---|
| Gate | React `RequireAuth` → `DrawerGate` (`src/components/Auth/DrawerGate.tsx`) calls `GET :5000/Shift/Current`; no open shift ⇒ `OpenDrawerDialog` blocks every page (not dismissible). Logout escape exists for wrong-account login. |
| Individual open | `POST /Shift/Open {openingFloat}` (dotnet-pos `ShiftController.Open`): float ≥ 0 validated, one open shift per cashier (`HasOpenSessionOrShiftAsync`), server `OpenedAt`, `CashierId` from JWT claim only. |
| Shared open/join (built previous phase) | `POST /Shift/Open {shiftType:2, terminalCode}` (code required ≤50, unique among open shared shifts checked in code) / `POST /Shift/Join {terminalCode}` → `cash_session` row per cashier; `CashOwnershipModel` derived server-side from `ShiftType` (client cannot set it). |
| Drawer pulse | On successful open, React fires hardware `openCashDrawer('shift-open')` if configured — best-effort, never blocks the shift (`OpenDrawerDialog.tsx`). |
| Ownership of identity | JWT `NameIdentifier` = cashier id; client-supplied cashier/company figures never trusted. |
| Branch context | Terminal branch lives in Express `server/config/branch.json` → cached in React `settings.branchId` (`branchConfigured` verdict). dotnet-pos JWT carries **no** branch/company claim; `dbo.branches` (same SQL DB) is queryable from dotnet-pos. |
| Lifecycle today | Persisted states only `Open=1 → Closed=2` (`ShiftStatus`); no Draft, no persisted Closing. Opening writes Shift then CashSession in **two** `SaveChanges` (not atomic). Terminal-code uniqueness is code-checked only (race window). No opening denomination count. No branch snapshot on `shift`. |

## Deliverables (spec §DELIVERABLE)

### 1–2. Business processes
**Open (individual):** cashier authenticated → DrawerGate finds no open session/shift → cashier enters opening float (+optional denominations) → server validates (below) → one transaction creates `shift` (float, timestamp, cashier, branch snapshot) + `cash_session` (+opening count lines) → drawer pulses → POS unlocked.
**Open (shared):** first cashier opens terminal shift with float + terminal code (ownership = TerminalDrawer); later cashiers **join** by code (no float — the drawer's float already exists) creating their own session; each works/sells stamped with their own `CashierId`; ending a session never closes the terminal shift.
**Close:** unchanged from CloseDrawer build (individual reconciles own drawer; shared terminal reconciles once when no other sessions open; variance needs a reason; snapshots persisted).

### 3. Unified lifecycle
```
            Open (tx: shift+session[+count])          Close (tx: totals→snapshot→Closed,
  (none) ───────────────────────────────► OPEN ───────────────────────────────► CLOSED
                                              │  ▲                                    ▲
                          CloseSession        │  │ Close rejected (variance w/o    │
                          (shared only,       ▼  │ reason / other sessions open)   │
                           per-cashier)   SESSION_CLOSED (cashier done, shift OPEN) │
                                              └────────────────────────────────────┘
                                           (last session holder closes terminal)
```
Transition rules (explicit):
- `Draft`: **not used** — opening is a single atomic transaction; a half-open shift must never be observable.
- `OPEN`: sales/returns/cash movements accepted (`Pos/Create`, `PosReturn/Create`, `PaidIn/Out` all require an open shift/session).
- `Closing`: **transient inside the Close transaction only**, never persisted between requests — Close is atomic, so no sale can interleave with a half-closed shift; on validation failure nothing was written and the shift remains `OPEN`.
- `CLOSED`: terminal. No sales/returns/movements, no re-close (second Close finds no open shift → 400), no reopen (a new shift row is opened instead). All close snapshots immutable thereafter.
- Session: `Open → Closed` via CloseSession (shared) or atomically with shift Close; ≤1 open session per cashier (filtered unique index).

### 4. ERD (actual + this build)
```
cashier ──< cash_session >── shift ──< pos ──< pos_payment
   │            │               │  ├────< pos_return (ShiftId = processing shift)
   │            │               │  ├────< shift_cash_movement (audit ledger)
   └────────────┴── ClosedBy   │  ├────< shift_closing_payment (close snapshot)
                               │  └────< shift_cash_count_detail (CountKind: Open|Close)
branches (dbo.branches, snapshot-by-id, no FK) - - shift.BranchId?
```
FKs all `Restrict` (financial history never cascade-deletes). Indexes added in Close build + this build: `IX_shift_cashier_status`, `IX_pos_shift_status`, `IX_pos_payment_pos_method`, `UX_cash_session_cashier_open` (filtered), movement/count indexes, **`UX_shift_terminal_open`** (filtered unique, this build).

### 5. API (open side; close side in CloseDrawer-phases.md)
| Endpoint | Purpose |
|---|---|
| `GET /Shift/Current` | Caller's open shift via session→shift, else own shift (null ⇒ gate shows Open) |
| `POST /Shift/Open` | Individual or new shared shift: `{openingFloat, shiftType?, terminalCode?, branchId?, openingDenominations?}` |
| `POST /Shift/Join` | Join open shared shift by terminal code (no float) |
| `POST /Shift/CloseSession` | End my shared participation |
| `POST /Shift/PaidIn|PaidOut`, `GET /Shift/CurrentMovements` | Drawer cash movements + audit |
| `GET /Shift/CashierSummary` | Per-cashier rows on current shift |
| `POST /Shift/ClosePreview`, `POST /Shift/Close`, `GET /Shift/History` | Closing (previous build) |

### 6. Validation rules (open)
1. Authenticated JWT; cashier id from claim only. 2. Opening float ≥ 0 (missing/negative → 400).
3. `ShiftType` must be defined enum; ownership derived server-side, never client-set.
4. Shared: terminal code required (≤50), no other **open** shared shift with same code (code check **and** DB filtered-unique backstop for races).
5. No duplicate active scope: caller must have no open session and no own open shift (app check + filtered-unique session index backstop, transactional single save).
6. Branch: if `branchId` supplied it must exist in `dbo.branches` and be active (400 otherwise); omitted = unconfigured terminal (null snapshot, legacy-compatible). Company id is not in terminal context — not stamped, not fabricated.
7. Opening denominations (optional): each denomination > 0, qty ≥ 0; server total must equal opening float; lines persisted with `CountKind=Open`.
8. Opening cash recorded **once**: `OpeningFloat` written only by Open; movements/close never modify it (regression test).

### 7. Scenarios
A. Individual balanced open→sell→close. B. Individual opens while own shift open → 400. C. Shared: opener opens POS-1, second cashier joins (no float), both sell on one shift, second ends session, opener reconciles once. D. Two cashiers race to open same terminal / same cashier double-open → one wins, other 400 (DB unique indexes). E. Open with inactive/unknown branch → 400. F. Open with denomination mismatch → 400, nothing persisted. G. Open after previous close → allowed (new row). H. Sale after close → rejected (existing rule).

### 8. Migration plan
One EF migration `OpenShiftHardening` after `ShiftCloseReconciliation`: add `shift.BranchId`, add `shift_cash_count_detail.CountKind` (default Close=2 for pre-existing rows), add `UX_shift_terminal_open`. Generated from a temp source copy (live `:5000` locks `bin/`); **not applied** by this work — applied by startup auto-migrate on next backend restart, after the earlier migration. Review SQL before restart.

## Build phases
- [x] **P0** This file (process/lifecycle/ERD/API/rules/scenarios/migration plan).
- [x] **P1 Backend** — `Shift.BranchId` snapshot (validated exists+active in `dbo.branches` when supplied, null when omitted); opening denominations with `ShiftCashCountKind` (Open lines at open, Close lines at close; close cleanup now replaces only Close-kind rows, opening history immutable); Open is one transaction/one `SaveChanges` (shift+session+count lines via navigation fixup) and Join maps the session unique-index race to 400; `UX_shift_terminal_open` filtered-unique backstop.
- [x] **P2 Migration** — `20261209211839_OpenShiftHardening` (adds `BranchId`, `CountKind` default Close=2, two indexes; generated in temp copy, **not applied** — applies after `ShiftCloseReconciliation` on next backend restart).
- [x] **P3 React** — `src/utils/denominations.ts` shared by Open/Close dialogs; `OpenDrawerDialog` denomination grid (new-shift modes only, client mismatch blocks submit); `branchId` sent only when `settings.branchConfigured === true` (never the legacy fallback id).
- [x] **P4 Tests** — .NET `ShiftOpenHardeningTests` (12): branch valid/unknown/inactive/omitted, opening denominations match/mismatch-atomic, float recorded-once, open-after-close, duplicate-active rejected, close preserves opening lines, index config, join unknown terminal. Full .NET suite **127/127**. React build ✓ (no chunk warning), lint ✓ no new warnings in touched files, unit **1050/1050**. Playwright `open-drawer.spec.ts` 2/2 (mismatch sends nothing; match sends `{50×1, 20×2}`, no branchId when unconfigured) + previous shift specs still pass.

## Explicitly not doing
- Persisted `Draft`/`Closing` states (atomic transactions make them unobservable; a persisted half-state only adds failure modes).
- Client-supplied CompanyId (now derived server-side from the validated branch row and snapshotted on `shift.CompanyId` — see `.mdfile/ShiftManagement.md`), FK from shift to branches (snapshot-by-id matches `Pos.CashierName` convention; branch renames must not rewrite history).
- Reopening a closed shift (new row instead; closed snapshots immutable, corrections only via audited PaidIn/PaidOut ledger on an *open* shift).
