# Close Shift & Cash Reconciliation — Phased Build (actual system)

Source spec: `.mdfile/CloseDrawer.md`. Standards: `.mdfile/Maindeign.md`
(Data Integrity > Business Logic > Performance > Security > Scalability > Maintainability > UX).

## Stage 1–2: Existing system (verified, not invented)

### Backends / databases
| App | Stack | DB | Role in shift |
|---|---|---|---|
| `Pharmacy-App/src` (React, Vite :5173) | zustand + localStorage | — | POS UI, DrawerGate, CloseDrawerDialog |
| `Pharmacy-App/server` (Express :4300, Prisma) | SQL mirror `dotnet_pos` | sales/items/batches/branches… owned here | Terminal branch from `config/branch.json`; **not** used for shift |
| `dotnet-pos` (ASP.NET :5000, EF Core, JWT) | SQL Server `dotnet_pos` (auto-migrates at startup, `Program.cs:111`) | `shift`, `cashier`, `pos`, `pos_items`, `pos_payment`, `pos_return`, `pos_return_item`, `commission_item` | **Shift/cash/commission source of truth** |

### Actual tables (dotnet-pos entities, `Entity/Models/`)
- `shift` (`Shift.cs`): PK `Id`; FK `CashierId→cashier`; `OpenedAt, ClosedAt?, OpeningFloat,
  PaidIn, PaidOut (concurrency tokens), ClosingAmount? (counted), Status 1=Open/2=Closed,
  CommissionEarned?, TotalSales?, TotalReturns?`. **No** branch/company/terminal/session columns;
  **no** persisted expected-cash/variance (computed in Close response only, then lost).
- `cashier`: `Id, Username, PasswordHash, FullName, IsActive, IsAdmin, CreatedOn`. JWT `NameIdentifier` = cashier id.
- `pos`: `Id, InvoiceNo, IdempotencyKey?, SaleDate, CashierId FK, ShiftId FK, CashierName snapshot,
  SubTotal, DiscountAmount, VatAmount, TotalAmount, PaymentMethod (primary display), Status (1 Completed,2 Returned,3 Partial,4 Voided)`.
  **No** branch/company/terminal columns.
- `pos_payment`: one row per tender leg; `Method 1 Cash,2 Card,3 Insurance,4 Points,5 Other` (**no Mada** — Card leg only), `Amount`.
- `pos_items`: lines incl. `CommissionAmount`, discount/VAT per line.
- `pos_return`: `OriginalPosId FK, CashierId FK, ShiftId FK (processing shift), ReturnDate, TotalRefund,
  RefundMethod (Cash/Card/Insurance/Points/Wasfaty/StoreCredit/OriginalTender/Other/Unknown),
  PaidFromDrawer (controls ExpectedCash), Reason?`.
- `branches` (Prisma-owned mirror in same DB): `Id(string), CompanyId, Code, NameEn/Ar…` — dotnet-pos shift/sales do **not** carry branch; terminal branch lives in Express `branch.json`, never sent to dotnet-pos.
- Mirrors in same DB (owned by React server, read-only here): `sales, sale_lines, payments, return_records, batches, items, purchase_invoices…` — no shift FKs.

### Existing flows
- **Auth/gate**: React `RequireAuth` (localStorage `pharmacy-auth`) → `DrawerGate` (`src/components/Auth/DrawerGate.tsx`) calls `GET :5000/Shift/Current`; no open shift ⇒ OpenDrawerDialog blocks all pages. Backend also enforces server-side.
- **Open**: `POST /Shift/Open {openingFloat}` — one open shift per cashier enforced. (Negative float was accepted — bug, now fixed.)
- **Sale**: React completes sale locally first, mirrors via `POST /Pos/Create` (`posApi.createSale`); server requires caller's own open shift, tags `ShiftId+CashierId`, writes items+payment legs, commission snapshot. Failure never blocks till.
- **Return**: `POST /PosReturn/Create` similar; clawback belongs to *original sale's* shift.
- **Cash movements**: `POST /Shift/PaidIn|PaidOut {amount}` — counters only: no who/when/why, no ledger.
- **Close**: `POST /Shift/ClosePreview` existed but React never called it; `POST /Shift/Close {closingAmount}` recomputes server-side in a transaction:
  `ExpectedCash = OpeningFloat + PaidIn + ΣCashLegs(non-voided) − ΣPaidFromDrawerReturns − PaidOut`, variance returned in response only. Second close rejected (no open shift). `GET /Shift/History` own closed shifts.
- **React close UI**: `CloseDrawerDialog.tsx` — paid-in/out + counted amount → immediate close → summary dialog. No preview, no variance reason, no denomination count, no print.

### Gaps vs spec (CloseDrawer.md §1–11)
1. No Model B: no terminal identity, no cash sessions, `Shift.CashierId` is the only participant; another cashier cannot work on the same drawer.
2. No branch/company/terminal snapshot on shift (spec §6) — dotnet-pos JWT carries cashier only.
3. Variance not persisted; no reason field; shortage/overage invisible after summary dismissed.
4. PaidIn/Out have no audit ledger (who/when/why) — §10.
5. No denomination counting (§4B optional), no per-method payment reconciliation snapshot (§4E), no gross/discount/VAT/net sales summary on close (§4D — data exists on `pos`, unused).
6. No printable closing report (§9), no cashier summary for shared shifts (§5E).
7. No indexes on shift-close read paths (`shift(CashierId,Status)`, `pos(ShiftId,Status)`, `pos_payment(PosId,Method)`) — Maindeign §1.
8. Concurrency: close is transactional + `Status/PaidIn/PaidOut/CommissionEarned` concurrency tokens (good); sale-vs-close race relies on open-shift lookup inside `Pos/Create` transaction — verify in Stage 8 tests.

## Build phases (this file is the tracker; `x` = done+tested)

- [x] **P0 Analysis** — this file (Stage 1–2 of spec).
- [x] **P1 Reconciliation snapshot + variance rule** — `Shift.ExpectedCash/CashVariance/CashSales/
  VarianceReason/ClosedByCashierId` persisted at close; reason mandatory iff variance≠0 (server+
  client); preview signals `VarianceReasonRequired`; zero-variance close unchanged. No supervisor approval.
- [x] **P2 Cash-movement ledger** — new `shift_cash_movement` (ShiftId, CashierId, Kind PaidIn/PaidOut,
  Amount, Reason?, CreatedAt); written in same tx as counters (counters stay authoritative for
  ExpectedCash incl. legacy rows); `GET /Shift/CurrentMovements`; UI reason field + audit list.
- [x] **P3 Indexes** — `IX_shift_cashier_status`, `IX_shift_cashier_openedAt`, `IX_pos_shift_status`,
  `IX_pos_payment_pos_method`, movement indexes (in the single new migration, P7).
- [x] **P4 Model B sessions** — `cash_session` (ShiftId, CashierId, OpenedAt/ClosedAt?, Status;
  filtered unique index = one OPEN session per cashier); `Shift.ShiftType (Individual|SharedTerminal)`,
  `TerminalCode?`, `CashOwnershipModel`; `POST /Shift/Open` (shared, code required + unique among
  open shared shifts), `POST /Shift/Join`, `POST /Shift/CloseSession` (leave shared drawer, others
  continue; rejected for individual shifts); `Pos/Create` + `PosReturn/Create` accept caller's open
  session (legacy own-shift fallback kept, every row stamped with authenticated CashierId);
  terminal Close rejected while other sessions open, closer's session ended atomically; exactly one
  reconciliation per terminal (`shift` row, once-only close + concurrency tokens).
- [x] **P5 Close depth** — server sales summary in preview/close (SubTotalExVat, TotalDiscounts,
  TotalVat, NetSales = TotalSales − returns processed this shift, per-method count+amount);
  per-method snapshot persisted at close (`shift_closing_payment`, unique ShiftId+Method);
  optional denomination count (`shift_cash_count_detail`; server total must equal counted amount,
  validated in both Preview and Close); `GET /Shift/CashierSummary` per-cashier rows.
- [x] **P6 React close screen** — `CloseDrawerDialog` extended (not duplicated): shift info header
  (number/type/terminal/opening), live server preview (sales summary + per-method + expected/
  variance), mandatory variance-reason field, denomination grid, movement audit list with reasons,
  shared cashier summary + "End my session", post-close summary with Print Closing Report
  (print-area pattern). `OpenDrawerDialog`: Individual/Shared + terminal code + open/join modes.
  Close dialog is `React.lazy` in `AppLayout` (keeps main chunk < 500 kB, no chunk warning).
- [x] **P7 Migration** — `20261209205130_ShiftCloseReconciliation` (generated from a temp source
  copy because the live :5000 server locks `bin/`; enum defaults pinned to 1 = Model A for legacy
  rows). **Not applied to the live DB by this work** — startup auto-migrate applies it on next
  backend restart. Review before restarting the backend.
- [x] **P8 Tests** — .NET: 115/115 pass (incl. new `ShiftCloseReconciliationTests`: balanced,
  shortage+reason, overage+reason, variance-without-reason rejected & stays open, preview flag,
  ledger rows + ledger=counter, denominations match/mismatch, per-method snapshot, shared
  join→guarded-close→leave-session→single reconciliation, individual CloseSession rejected,
  negative float rejected). React: build ✓ (no chunk warning: main 495.9 kB, dialog lazy 10.8 kB),
  lint: no new warnings in touched files, unit 1050/1050. E2E: shift-close + shift-paid-in-out
  4/4 ✓; full suite 70 passed, 1 pre-existing failure in untracked WIP `e2e/void-policy.spec.ts`
  (expects a new page on F8; `POSPage.tsx:370` F8 never opens one — untouched by this work).

## Not implemented (explicit)
- Mada as distinct tender: `pos_payment` has no Mada method; Card legs reported as Card.
- Branch/company on dotnet-pos **sales** rows: shift carries validated `BranchId` + server-derived
  `CompanyId` snapshots (Open build + unification, `.mdfile/ShiftManagement.md`); per-sale stamps
  would duplicate the shift snapshot without a reporting consumer.
- `GET /Shift/ClosingReport` — **now implemented** (unification): participants-only persisted
  report (payments/counts/movements/cashiers) + React Shift History dialog.

## Decisions / constraints
- No supervisor approval anywhere (spec §1). Difference + reason ⇒ closes.
- `PaidIn` = Cash Received + Deposits; `PaidOut` = Cash Expenses + Withdrawals (existing API kept; ledger `Kind` distinguishes direction, `Reason` carries purpose).
- ExpectedCash stays counter-based (legacy movements have no ledger rows); ledger is audit, sums must equal counters for post-P2 movements (test asserts).
- Mada: no distinct tender in `pos_payment` — Card legs reported as Card; do not invent a Mada split.
- Branch/company: `BranchId` comes from the terminal's configured branch (React settings, validated exists+active server-side); `CompanyId` is derived from that branch row server-side — never client-supplied, never used for authorization (JWT cashier still scopes every query).
