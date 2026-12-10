# Shift Management — Unified Open/Close Design (actual system)

Consolidates `.mdfile/CloseDrawer.md` (close) + `.mdfile/openDrawer.md` (open), built against the
verified system in `.mdfile/CloseDrawer-phases.md` §Stage 1–2 and `.mdfile/OpenDrawer-phases.md`.
Standards: `.mdfile/Maindeign.md`. Detail lives in those two phase files; this is the single map.

## Models (both supported, one `shift` row per drawer period)
- **A Individual**: cashier opens own shift + own drawer + own session; closes own shift. Other cashiers untouched.
- **B Shared terminal**: one terminal shift (opener row), many cashier `cash_session`s join by terminal code; every sale/return/movement stamped with the authenticated `CashierId`; drawer reconciled **once** at terminal close. `CashOwnershipModel` (derived server-side from `ShiftType` at open, snapshotted) selects the reconciliation subject: cashier (A) vs terminal drawer (B).
- Config source of ownership: `POST /Shift/Open {shiftType}` — client picks Individual/Shared, server derives ownership; there is no separate settings table in dotnet-pos.

## Unified lifecycle
```
(none) ──Open tx──► OPEN ──Close tx (totals→snapshot→Closed)──► CLOSED (terminal, immutable)
                     │  ▲ Close rejected (variance w/o reason | other sessions open): stays OPEN, nothing written
                     ├── PaidIn/PaidOut (ledger+counters)     │
                     ├── PosCreate/PosReturn (session-aware)  └── corrections only via ledger on an OPEN shift
                     └── CloseSession (shared only): this cashier SESSION_CLOSED, shift stays OPEN
```
- `Draft` unused and `Closing` transient-in-transaction (both ops atomic; half-open/half-closed states are never observable). Persisted: `ShiftStatus Open=1/Closed=2`, `CashSessionStatus Open=1/Closed=2`.
- Closed = no sales/returns/movements, no re-close, no reopen (new row instead). Opening float + all close snapshots immutable after finalization.

## ERD (actual tables, FKs all Restrict)
```
cashier ──< cash_session >── shift ──< pos ──< pos_payment        (sale legs; Cash leg = drawer cash)
   │            │               │  ├────< pos_return              (processing shift; PaidFromDrawer → ExpectedCash)
   │            │               │  ├────< shift_cash_movement     (PaidIn/PaidOut audit ledger)
   └────────────┴── ClosedBy   │  ├────< shift_closing_payment   (per-method close snapshot, UX ShiftId+Method)
                               │  ├────< shift_cash_count_detail (CountKind Open|Close)
                               │  └────  BranchId/CompanyId snapshot (validated/derived at open, no FK)
branches (dbo.branches) ──validated at open──► shift.BranchId, shift.CompanyId (derived from branch row)
```
Indexes: `IX_shift_cashier_status/openedAt`, `UX_shift_terminal_open` (filtered), `UX_cash_session_cashier_open` (filtered), `IX_pos_shift_status`, `IX_pos_payment_pos_method`, movement/count indexes.

## Financial rules (server-side only, posted transactions)
- `ExpectedCash = OpeningFloat + PaidIn + CashSales − DrawerReturned − PaidOut` (PaidIn = received/deposits, PaidOut = expenses/withdrawals; ledger rows carry who/when/why).
- `CashVariance = Counted − Expected` (+ over / − short / 0 balanced). Variance ≠ 0 ⇒ reason mandatory; never blocks once explained; **no supervisor approval anywhere**.
- Sales summary follows stored `Pos` semantics (SubTotal ex-VAT post-discount, TotalAmount incl. VAT; `DiscountAmount` column as stored). Card/Insurance/Points/Other legs are settlement amounts, never drawer cash. No distinct Mada tender exists — reported as Card, not fabricated.
- Denomination counts (open & close, optional): server-totalled, must equal float/counted amount.
- Close persists once: totals, commission (incl. original-shift clawbacks), per-method payments, count lines, closer identity+timestamp. Participant close guard: shared terminal cannot close while another cashier session is open.

## API (all JWT; cashier from claim only; explicit DTOs)
| Area | Endpoints |
|---|---|
| Open | `POST /Shift/Open` (individual/shared, float, terminal code, branch, opening denominations), `POST /Shift/Join`, `GET /Shift/Current` |
| Operate | `POST /Pos/Create`, `POST /PosReturn/Create`, `POST /Shift/PaidIn\|PaidOut`, `GET /Shift/CurrentMovements`, `GET /Shift/CashierSummary`, `POST /Shift/CloseSession` |
| Close | `POST /Shift/ClosePreview` (read-only), `POST /Shift/Close` (atomic snapshot), `GET /Shift/History` (own closed), `GET /Shift/ClosingReport?id=` (participants only: persisted payments/counts/movements/cashiers) |

## Validation summary (open → operate → close)
Open: float ≥ 0; defined shift type; shared needs unique-per-terminal code; no duplicate active scope (app check + DB filtered-unique backstops); branch exists+active when supplied (company derived from branch row server-side); denomination total = float.
Operate: open shift/session required; amounts > 0; movement reason ≤500 chars.
Close: counted ≥ 0; reason iff variance ≠ 0; other sessions resolved (shared); denomination total = counted when supplied; second close rejected; concurrent writers guarded by concurrency tokens + transactions.

## Scenarios covered by tests
Individual balanced/shortage/overage; shared join→leave→single reconciliation; duplicate-open and duplicate-terminal races (DB backstops); unknown/inactive branch; denomination match/mismatch (open+close); ledger=counter; per-method snapshot unaffected by later voids; report visible to participants, invisible (404) to outsiders; history list → printable report. (Playwright: open-drawer, shift-close, shift-paid-in-out, shift-history.)

## Migrations (ordered, none applied to live DB by this work)
1. `20261209205130_ShiftCloseReconciliation` — snapshot cols, movement ledger, closing-payment + count tables, sessions, indexes.
2. `20261209211839_OpenShiftHardening` — `BranchId`, `CountKind`, `UX_shift_terminal_open`.
3. `ShiftCompanySnapshot` — `CompanyId` (server-derived from validated branch at open).
Startup auto-migrate applies 1→3 on next backend restart; review SQL before restarting (live `:5000` currently locks the old build).

## Status
Open build: `.mdfile/OpenDrawer-phases.md` (P0–P4 done). Close build: `.mdfile/CloseDrawer-phases.md` (P0–P8 done). Unification done: `CompanyId` server-derived snapshot (migration `20261209213810_ShiftCompanySnapshot`, not applied), `GET /Shift/ClosingReport` (participants only, 404 for outsiders), React Shift History dialog (lazy, printable). Evidence: .NET 132/132, React unit 1051/1051, build clean (no chunk warning), lint clean in touched files, Playwright shift specs (open-drawer, shift-close, shift-paid-in-out, shift-history) all passing.
