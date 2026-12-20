# Shift Open / Close / Print Report — Payment Flow Gaps

Date: 2026-12-14. Scope: how payments flow through shift open → selling → close preview →
close snapshot → closing report → printed Z-report, and where that flow loses pharmacy-
relevant information. Implemented items were chosen to be additive (no workflow removed,
no existing figure changed); deferred items need owner/workflow decisions.

## Implemented in this pass

### G1 — Card network was thrown away at checkout (settlement split impossible)
React picked Mada/Visa/MasterCard/Amex at the till (`CardNetworkPicker`), then sent only
`{method: 2, amount}` to dotnet-pos. Every close therefore reported one lumped Card total,
while the bank settles Mada separately from Visa/MasterCard — the pharmacy could not
reconcile its Z-report to the bank settlement file.
Fix: checkout now sends `cardNetwork` on card legs (`src/types/pos.ts:32`,
`POSPage.tsx:932`); .NET stores the normalized value on `pos_payment.CardNetwork`
(invalid values normalize to null = "unspecified" rather than rejecting a valid sale);
shift close persists per-network rows in `shift_closing_payment` (new `CardNetwork`
column, unique key `(ShiftId, Method, CardNetwork)`, migration
`20261213220626_AddShiftClosingCardNetwork` + `scripts/shift-closing-card-network-*.sql`);
ClosePreview, Close result and ClosingReport expose `PaymentsByCardNetwork`
(legacy legs land in the Unspecified bucket, amounts unchanged). The printed report and
close dialogs show the split under the Card row (`CloseDrawerDialog.tsx`).

### G2 — Payment-method adjustments were invisible in the close report
Snapshots are never rewritten (correct), but after an adjustment the printed Z-report
classification silently disagreed with the live legs, with no trace on the report itself.
Fix: ClosePreview/Close/ClosingReport now include `Adjustments` for the shift (every
`payment_method_adjustment` row with `OriginalShiftId` = this shift: old→new method +
network, amount, reason, adjusted-by, shift-closed flag), rendered on screen and in the
printed report as the reconciliation between snapshot and current classification.

### G3 — Shifts opened without a terminal branch were company-invisible
`Shift/Open` stamps branch/company only from the request; clients that omit `BranchId`
(the terminal is "unconfigured") produced shifts with NULL company/branch, invisible to
every company-scoped screen (e.g. Payment Method Adjustment search) and branch reporting.
Fix: when the request omits the branch, Open now falls back to the JWT `branchId` claim —
adopted only when that branch row exists and is active; otherwise the previous null
snapshot behavior is preserved exactly (existing unconfigured-terminal test still passes).

## Verified sound (no change needed)

- ExpectedCash = float + paid-in + cash legs − drawer returns − paid-out, all server-side;
  variance reason enforced against server-recomputed totals at Close (not client figures).
- Close is once-only and concurrency-safe (`[ConcurrencyCheck]` sentinels + 409); preview
  and close share `CalculateTotalsAsync` so previewed expected cash cannot drift.
- Per-method snapshot at close is persisted once and reports read the snapshot, so later
  voids/returns/adjustments cannot silently rewrite history (adjustments now *list*
  themselves instead — see G2).
- Per-cashier summaries (Model B) attribute sales/returns/movements by stamped cashier id.
- Denomination lines, when supplied, are server-totalled at both open and close.

## Deferred — need owner decisions before implementation

1. **Terminal references (RRN/auth/terminal id) never reach .NET.** The EPT capture enriches
   React payment rows, but the /Pos/Create payload drops all four fields, so a card dispute
   cannot be traced from the Z-report. Adding them means a payload + schema change on
   `pos_payment` and a per-transaction card listing in ClosingReport — worthwhile, but it is
   a hardware-workflow change, not a report tweak.
2. **No card settlement reconciliation.** Nothing imports the bank/Mada settlement file, so
   even with G1's per-network totals there is no expected-vs-settled comparison. Needs a
   settlement import design (file format per acquirer) before code.
3. **Wasfaty legs count as "Other" in .NET totals.** The coverage leg is sent as method 5;
   the close report's Other bucket silently mixes Wasfaty claims with genuine other tenders.
   Fixing properly is the D2 method-catalogue decision (dedicated code or a flag column).
4. **Denomination counts are optional at open and close.** A close with a typed amount but no
   count lines is accepted. Making counts mandatory is a pharmacy SOP decision (queue
   impact at shift change), not an engineering default.
5. **Cashier summaries are missing from the *printed* close result.** ClosingReport (history
   view) includes them; the at-close print (lastClose) shows shift-level figures only. For
   shared-terminal drawers the printed report should arguably carry the per-cashier split —
   needs a decision on print length vs. completeness.
6. **Legacy closed shifts have no snapshot rows.** At least one closed shift in the dev DB
   predates `shift_closing_payment` population (empty table while a closed shift exists);
   its ClosingReport Payments section is empty and now also shows no network split. Backfill
   policy for pre-snapshot shifts is an accounting decision (recompute-once vs leave blank).

## Verification

- .NET: new `ShiftClosePaymentFlowTests` (checkout network capture + cash-leg nulling, open
  branch-claim fallback incl. unknown-claim stays-null, close persists per-network snapshot
  rows, ClosingReport method/network split, preview adjustment listing) — full suite
  **162/162 passed**.
- React: build ✓, lint clean on touched files (pre-existing POS purity warnings only),
  e2e `shift-close` + `pos-sale` **5/5 passed** with the enriched payloads.
- Dev DB: `AddShiftClosingCardNetwork` migration applied via API restart; column + history
  row verified read-only. No production deployment.
