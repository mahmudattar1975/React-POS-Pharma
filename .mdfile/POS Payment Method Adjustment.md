# Feature: POS Payment Method Adjustment
## Head Office Accounting – React + .NET 10 + SQL Server

Act as a Senior ERP Business Analyst, Financial Systems Architect, React Developer, .NET 10 Backend Developer, and SQL Server DBA.

### 1. Business Objective
Build a new screen named Payment Method Adjustment.

The screen allows authorized Head Office Accounting users to correct an incorrectly recorded POS payment method without changing the invoice total or payment amount.

### 2. Allowed Payment Methods
- Cash
- Network / Mada
- MasterCard

Inspect the existing payment methods and reuse the existing database codes and descriptions. Do not create duplicate payment methods.

### 3. Access Control
- Available exclusively to authorized Head Office Accounting users.
- Branch accountants cannot access this feature.
- Cashiers cannot access this feature.
- Branch supervisors cannot access this feature.
- Enforce authorization in the .NET API, not only React.
- Validate CompanyId, BranchId, and permissions using trusted JWT claims and existing authorization architecture.
- No development bypasses.

### 4. Payment Search Screen
Search using:
- Invoice Number
- Payment Number
- Invoice Date
- Payment Date
- Branch
- Cashier
- Original Payment Method

Display:
- Invoice Number
- Payment Number
- Branch
- Cashier
- Invoice Amount
- Paid Amount
- Original Payment Method
- Payment Date
- Payment Status

### 5. Adjustment Screen

Display two sections:

ORIGINAL PAYMENT:
- Invoice Number
- Payment Number
- Branch
- Invoice Total
- Payment Amount
- Original Payment Method

ADJUSTMENT:
- New Payment Method
- Mandatory Adjustment Reason
- Current User
- Adjustment Date and Time

The payment amount must be read-only.

The invoice total must be read-only.

The only editable business field is Payment Method.

### 6. Financial Business Rules

1. Never change the invoice total.
2. Never change the payment amount.
3. Never change the customer balance due to a payment-method-only correction.
4. Correct the corresponding cash, bank, or card accounting classification.
5. Maintain balanced accounting entries.
6. Preserve the original payment method in the audit history.
7. Prevent adjustment to the same payment using concurrent transactions.
8. Prevent duplicate submissions.
9. Do not physically delete payment records.
10. Validate that the new payment method differs from the original method.

### 7. Shift and Financial Period Rules

Inspect the existing Open Shift, Close Shift, cash drawer, bank, and card settlement workflows.

- Do not silently rewrite historical shift closing records.
- If the original shift is closed, preserve its historical closing snapshot.
- Record the adjustment as a traceable financial correction using the existing accounting architecture.
- Respect closed accounting periods and existing posting rules.
- Do not modify historical financial reports without an explicit, consistent adjustment mechanism.

### 8. Audit Trail

Create or reuse a PaymentMethodAdjustmentAudit table.

Suggested fields:
- AdjustmentId
- CompanyId
- BranchId
- InvoiceId
- PaymentId
- OldPaymentMethod
- NewPaymentMethod
- PaymentAmount
- AdjustmentReason
- AdjustedBy
- AdjustedAt
- OriginalShiftId
- TransactionId

Audit records must be immutable through the normal application interface.

### 9. API Design

Implement according to existing project conventions:

GET /api/payment-method-adjustments

GET /api/payment-method-adjustments/{paymentId}

POST /api/payment-method-adjustments

GET /api/payment-method-adjustments/{paymentId}/history

Use:
- DTOs
- Service layer
- Repository pattern if already adopted
- Authorization policies
- SQL transactions
- Optimistic concurrency
- Structured logging

### 10. React UI

Add:
Head Office > Accounting > Payment Method Adjustment

Requirements:
- Searchable React Data Grid.
- Branch and date filters.
- Original payment information.
- New payment method selection.
- Mandatory adjustment reason.
- Before/after comparison.
- Confirmation dialog.
- Adjustment history.
- Clear success and error messages.

### 11. Implementation Procedure

Before implementation:

1. Inspect the actual SQL Server database.
2. Identify POS invoice and payment tables.
3. Identify payment-method codes.
4. Trace payment posting and ledger update procedures.
5. Inspect shift opening and closing processes.
6. Identify cash, Network/Mada, and MasterCard accounts.
7. Understand existing multi-company and multi-branch security.
8. Document the impact of changing payment methods.

Then prepare the database changes and implement the feature.

### 12. Testing Requirements

Test at least:

- Cash to Network.
- Network to Cash.
- Cash to MasterCard.
- MasterCard to Network.
- Same payment method rejected.
- Missing adjustment reason rejected.
- Payment amount unchanged.
- Invoice total unchanged.
- Unauthorized branch user rejected.
- Authorized Head Office accountant accepted.
- Closed shift adjustment handled correctly.
- Duplicate request rejected.
- Concurrent adjustment rejected safely.
- Audit history preserved.
- Accounting entries remain balanced.

### 13. Deployment Restrictions

- Do not deploy to production.
- Do not modify production data.
- Do not execute production migrations.
- Provide SQL migration scripts.
- Provide rollback scripts.
- Provide test results.
- Provide implementation summary.

IMPORTANT:
Analyze the existing financial workflow before changing any payment records. Reuse existing accounting mechanisms and never invent table names or database relationships.

The primary requirement is financial integrity and complete auditability.

//////////////

### Updated Payment Methods – Mandatory

Expand Payment Method Adjustment to support all existing payment methods in the Pharmacy POS:

- Cash
- Network / Mada
- MasterCard
- Visa
- Insurance
- Loyalty Points
- Bank Transfer
- Other

Implementation requirements:

1. Inspect the existing payment methods master table and actual transaction codes.
2. Load payment methods dynamically from the database instead of hardcoding them.
3. Support Arabic and English descriptions.
4. Preserve existing payment method IDs and codes.
5. Validate whether the original payment can legally and financially be converted to the selected payment method.
6. Insurance adjustments must respect insurance company, authorization, and claim information.
7. Loyalty Points adjustments must respect points transactions and customer loyalty balances.
8. Card adjustments must respect card settlement and reconciliation records.
9. Bank transfers must respect bank account and reference information.
10. Do not allow unsupported conversions.
11. Preserve the original invoice total and payment amount.
12. Maintain complete audit history.

IMPORTANT:
Do not assume every payment method can be exchanged with every other payment method. Analyze existing business rules and financial dependencies before allowing an adjustment.