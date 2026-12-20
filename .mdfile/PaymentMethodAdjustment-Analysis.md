# Payment Method Adjustment — Phase 1 Analysis (read-only)

Date: 2026-12-13. Sources: React app (`Pharmacy-App`), .NET backend (`dotnet-pos`), live
`dotnet_pos` database (read-only queries, integrated auth on `Mahmoud-pc`). No code, schema or
data was changed. Feature spec: `.mdfile/POS Payment Method Adjustment.md`.
Status: **implemented 2026-12-13, live-smoked 2026-12-14** (owner approved D1–D8 as
proposed). Migration `20261213195157_AddPaymentMethodAdjustment` applied to the dev
`dotnet_pos` database only; scripts exported to
`dotnet-pos/scripts/payment-method-adjustment-{up,down}.sql`. .NET tests 154/154, React e2e
2/2 for this screen. Live smoke (dev DB): created ACCOUNTANT user `accountant` (id 2006,
branch cc-br-001, temporary password set at creation — rotate/disable when done), opened a
shift, rang a cash sale (pos 4010, SAR 10.00), adjusted it Cash→Card/Mada via the API as the
accountant (audit #1), verified idempotent replay returned the same row, same-method
rejection, History listing, then voided the smoke sales and closed the shift cleanly.
Endpoint auth verified (401 unauthenticated, `[RequirePermission]` enforced).

Blocking pre-existing bug found during smoke, fixed in migration
`20261213215140_FixCashSessionAuditColumnNullability` (scripts
`fix-audit-column-nullability-{up,down}.sql`): `cash_session`, `shift_cash_count_detail`,
`shift_cash_movement` and `shift_closing_payment` had NOT NULL shadow audit columns in the
database while the model/interceptor leaves `UpdatedBy` null on insert — every fresh
`Shift/Open` failed with SqlException 515. Columns aligned to nullable.

## 1. Current state — payments exist in TWO parallel stores that can drift

| | Native till (`pos`, `pos_payment`) | React mirror (`sales`, `payments`) |
|---|---|---|
| Written by | .NET `POST /Pos/Create` | Express server (`/api/sales`, best-effort backup) |
| Payment row | `pos_payment`: Id, PosId, **Method int enum**, Amount decimal(18,2) + shadow audit cols | `payments`: id/saleId strings, **method free string**, amount decimal(12,3), cardNetwork?, insuranceCompany?, insuranceApprovalCode? |
| Live row counts | pos 39, pos_payment 51 legs (Cash 39, Card 6, Insurance 3, Other 3; Points 0 yet) | sales 3, payments 3 (all cash) |
| Company/Branch | **none on pos/pos_payment** — reachable only via `pos.ShiftId → shift.CompanyId/BranchId` | companyId/branchId NOT NULL |
| Concurrency token | **none on pos_payment** (no rowversion anywhere in DB) | none |

React POS checkout sends the .NET API **only `{method:number, amount}`** per leg
(`src/types/pos.ts:32`, `POSPage.tsx:932`): card network, insurance company/approval and all
terminal refs are dropped on the .NET side and survive only in browser localStorage + the
Express mirror. Split payments (multiple legs) are fully supported in the React dialog.

## 2. Payment methods today — no master table anywhere

- .NET enum `PosPaymentMethod` (`dotnet-pos/Entity/Models/Pos.cs:16`): Cash=1, Card=2,
  Insurance=3, Points=4, Other=5. Card networks (Mada/Visa/MasterCard/Amex) collapse into
  Card=2 natively; network is recorded only on the mirror.
- React: `'cash'|'card'|'insurance'|'points'|'wasfaty'|'other'`, wasfaty sent to .NET as
  Other(5), card network separately (`src/types/sales.ts:11`, `src/types/pos.ts:11`).
- **No payment-method master/lookup table exists** (verified in DB: 72 tables, none for
  methods/tenders), contradicting the spec's "load dynamically from the database" — that
  requires creating the master or accepting the enum as the catalogue (D2).
- The spec's expanded list (Visa and MasterCard as separate methods, Bank Transfer) does not
  exist today in any layer.

## 3. Accounting — there is no GL to correct

Verified: no ledger/journal/chart-of-accounts/account tables in the database or code.
Consequences:
- "Correct the cash/bank/card classification, keep entries balanced" (§6.4–5 of spec) has
  **no posting mechanism to reuse**. The correction surface is: `pos_payment.Method` (+ mirror
  `payments.method` stays consistent only if also updated) and the shift-close reconciliation
  totals (below).
- Loyalty has **no ledger** either: `earnPoints/redeemPoints` just mutate
  `Customer.loyaltyPoints` in React (`customerStore.ts:55`); the .NET side never sees points.
  Converting a leg **to/from Points** therefore cannot be made balance-safe from .NET alone.
- Insurance has no insurer master or claim entity on the payment row (free-text company +
  optional approval code; Wasfaty claim lives on the sale header in React/Express only).

## 4. Shifts — closing snapshot is persisted, not recomputed; nothing compensates it

- `shift_closing_payment` (ShiftId, Method, TxnCount, Amount) is snapshotted at close
  (`ShiftController.cs:751`) and reports read only the snapshot ("must not retroactively
  change", `ShiftClosingPayment.cs:6`). Live table currently has **0 rows** despite 1 closed
  shift (closed before/without snapshot rows — verify before relying on it).
- A method correction after close would silently desync `pos_payment` from the snapshot
  unless the adjustment is recorded as a compensating correction (D6). No such mechanism
  exists today; precedent: returns already mutate a closed shift's `CommissionEarned`
  (`PosReturnController.cs:141`).

## 5. Security — no Head Office concept, permission codes exist but are mostly unenforced

- JWT carries `companyId`, optional `branchId`, `roles`, `perms` snapshot
  (`AccountController.cs:125`). Effective permissions resolve from DB per request with
  deny-overrides, **no IsAdmin shortcut** (`PermissionService.cs:7`).
- Seeded roles (company `cc-co-001`, verified in DB): ADMIN, PHARMACIST, CASHIER,
  INVENTORY_MANAGER, PURCHASING_OFFICER, REPORT_VIEWER, DELIVERY_SUPERVISOR, AUDITOR.
  **No accounting/HQ role and no accounting permission code.** Closest: AUDITOR
  (`reports.financial`, `admin.audit.view`), ADMIN.
- `[RequirePermission]` is enforced only on admin controllers; `PosController`/`ShiftController`/
  `PosReturnController` are bare `[Authorize]` — even the seeded `pos.sale.void` code is not
  enforced anywhere. The new endpoint must be the first POS endpoint to enforce its code (D4).
- No tenant middleware: company scoping must be applied explicitly in the new service layer
  (join through `shift.CompanyId`), never trusting client-supplied company/branch.
- React session already carries a `permissions[]` snapshot (UI visibility only) — the screen
  can be gated on `pos.payment.adjust` in the client while the server re-checks.

## 6. Audit & concurrency — both must be built new

- Only shadow `CreatedBy/ById`, `UpdatedBy/ById` columns overwritten in place
  (`AuditSaveChangesInterceptor`); **no audit-history table exists** (verified in DB list).
- No rowversion anywhere; house style is `[ConcurrencyCheck]` scalar sentinels
  (`Pos.Status`, `Shift.*`). `pos_payment` has none.
- Existing good patterns to reuse: `PosController.Create` idempotency-key handling
  (`PosController.cs:169`), `Void` transaction + status-checked update → 409
  (`PosController.cs:314`), guarded raw-SQL migration style for shared-DB objects
  (`20261210040253_AddRbacTables.cs`), `Database.Migrate()` on startup (`Program.cs:106`).

## 7. Proposed design (for approval) — decisions D1–D8

**D1 — Source of truth.** Adjust the native `pos_payment` row in .NET (the till record the
shift totals are built from). The Express mirror `payments` row is not reliably linked
(no FK to pos_payment; only 3 rows synced) — Phase 1 leaves it untouched and flags mirror
reconciliation as follow-up. *Alternative: also best-effort update mirror by sale-id match.*

**D2 — Method catalogue.** Keep the 5-value enum as the catalogue for v1 (Cash, Card,
Insurance, Points, Other) **plus** a nullable `CardNetwork` column on `pos_payment` so
Mada/Visa/MasterCard corrections are representable without inventing new method codes.
Creating a DB master table and adding BankTransfer(=6) is possible but touches both repos'
sync contract (`Pos.cs:24`) — recommend deferring BankTransfer until a real bank-transfer
tender exists at checkout (it doesn't today). *Needs owner call: is Bank Transfer required in v1?*

**D3 — Conversion matrix (initial proposal, conservative).**
Allowed: Cash↔Card, Cash↔Other, Card↔Other, Card(network)→Card(different network),
Insurance→Cash/Card/Other **only when** the leg carries no approval code on the mirror
(claim tie unknown in .NET → block when approval present), Points→anything and
anything→Points **blocked in v1** (no points ledger in .NET; React balance would desync),
Wasfaty-origin legs (Other with wasfaty sale in mirror) blocked. Everything else rejected
with a structured reason. Owner to confirm/edit this matrix (§11.8 of spec).

**D4 — Authorization.** New permission `pos.payment.adjust` (seeded via guarded migration),
granted to ADMIN and a new company role `ACCOUNTANT` (Head Office Accounting). Endpoint
guarded by `[RequirePermission]`; every query joins `shift` and filters
`shift.CompanyId == token companyId`; branch assignment not required for this permission
(HQ users typically have no branch) — *confirm HQ login model*.

**D5 — Audit + concurrency.** New table `payment_method_adjustment` (spec §8 fields +
`ShiftClosed` bit, `IdempotencyKey` unique index, `ExpectedMethod` optimistic check):
single transaction does `UPDATE pos_payment SET Method=@new, CardNetwork=@network
WHERE Id=@id AND Method=@expected` (0 rows → 409) + audit insert. Immutable: no update/delete
endpoints; audit written in the same transaction as the change.

**D6 — Closed shift.** Allowed, but `shift_closing_payment` snapshot is **never** rewritten;
audit row records `OriginalShiftId` + `ShiftClosed=true` and the UI warns before confirming.
Existing close reports keep showing historical snapshot; adjustments are visible in the new
history endpoint. *Confirm this matches accounting expectation (spec §7).*

**D7 — Routes.** Existing API is conventional routing `{controller}/{action}` (no `/api`
prefix anywhere, no attribute routes). Proposal: `PaymentMethodAdjustmentController` with
actions `Search`, `Details`, `Adjust`, `History` at `/PaymentMethodAdjustment/...`, matching
house style instead of the spec's literal `/api/...` paths. DTOs + service layer per spec §9.

**D8 — React screen.** New lazy route (admin nav entry gated on the permission snapshot),
grid over the .NET search endpoint, before/after panel, mandatory reason, confirmation
dialog, history tab. Amounts rendered read-only from server DTOs.

## 8. Risks & open questions

1. Mirror drift (D1): React sales ledger/ZATCA screens read the mirror — after an adjustment
   they will still show the old method until mirror sync is addressed.
2. `shift_closing_payment` is empty in the live DB despite a closed shift — investigate
   before promising closed-shift behaviour.
3. HQ login: do Head Office accountants log in with a branch-assigned cashier account today?
   (Login enforces branch assignment, `AccountController.cs:80`.)
4. Bank Transfer (D2) and Points conversions (D3) need explicit owner decisions.
5. Refund side: `PosReturn` already has its own refund-method enum (incl. OriginalTender) —
   out of scope here, but the adjustment history should be consulted by future return work.

## 9. Implementation & test plan (after D1–D8 approval, per spec §11–13)

1. Guarded migration: `payment_method_adjustment` table + `pos_payment.CardNetwork` +
   permission/role seed; matching rollback script (down = drop column/table + unseed).
2. .NET: controller + service + DTOs, `[RequirePermission]`, company scoping, conversion
   matrix (D3), idempotency, optimistic check, structured logging; xUnit tests incl. attempts
   to reproduce the spec §12 matrix (same-method, missing reason, unauthorized, closed shift,
   duplicate, concurrent, balanced-by-construction since amounts/rows never change).
3. React: screen + e2e (search → adjust → history; unauthorized user cannot see/open it).
4. No production deploy, no production migrations, no production data writes. Staging DB only.

## 10. Verification of this analysis

Code: both repos explored file-by-file (evidence inline above). Database: read-only
`INFORMATION_SCHEMA` + aggregate queries on `dotnet_pos` (Mahmoud-pc, integrated auth) —
table list (72), column sets for pos/pos_payment/shift/shift_closing_payment/sales/payments,
method distributions, permission codes, seeded roles, FK/index inventory. No writes performed.
