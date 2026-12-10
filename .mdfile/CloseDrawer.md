 # PROJECT: Enterprise Pharmacy POS – Close Shift & Cash Reconciliation

## YOUR ROLE

Act as a team of experts:
- Senior ERP Business Analyst.
- Senior POS Solution Architect.
- Senior ASP.NET Core Developer.
- Senior React Developer.
- SQL Server Database Architect.
- Financial Reconciliation Specialist.

Your task is to analyze, design, and implement a production-quality Shift Opening, Cash Management, and Shift Closing module.

Technology:
- React frontend.
- ASP.NET Core Web API.
- Entity Framework Core.
- SQL Server.
- Existing Pharmacy POS and ERP database.

IMPORTANT: This is an existing ERP system. Analyze existing structures and business logic before introducing new ones.

# 1. CONFIRMED BUSINESS REQUIREMENTS

The system must support BOTH operating models.

### MODEL A: Individual Cashier Shift

- Each cashier opens their own shift.
- Each cashier has their own opening cash.
- Each cashier records their own sales and cash transactions.
- Each cashier counts and reconciles their cash.
- Each cashier closes their own shift.
- Closing one cashier must not affect other cashiers.

### MODEL B: Shared POS Terminal Shift

- One terminal can have one shared shift.
- Multiple cashiers can work on the same terminal.
- Every transaction must identify the authenticated cashier.
- Cashiers can work on the same terminal drawer.
- The terminal drawer can be reconciled once.
- The terminal shift must not close while unresolved cashier sessions or transactions remain.

### CASH MANAGEMENT

Support BOTH configurations:

1. Terminal-based cash drawer.
2. Individual cashier cash responsibility.

The system must identify the configured cash ownership model and apply the correct reconciliation method.

Never reconcile the same physical cash twice.

### SUPERVISOR APPROVAL

Supervisor approval is NOT required.

- An authorized cashier can close their shift.
- A cash difference does not automatically prevent closing.
- Cash shortage and overage must be recorded.
- A reason is mandatory when a difference exists.
- Record the responsible cashier, timestamp, and difference.
- Preserve an immutable audit history.

Do not introduce mandatory supervisor approval into the workflow.

# 2. STAGE ONE: EXISTING SYSTEM ANALYSIS

Before coding, inspect the entire project.

Analyze:

A. Existing database:
- Shift tables.
- Cashier tables.
- POS terminal tables.
- Sales invoice tables.
- Sales invoice payment tables.
- Sales return tables.
- Payment methods.
- Cash receipts.
- Cash expenses.
- Cash withdrawals.
- Cash deposits.
- Company and branch tables.

B. Existing React:
- POS screen.
- Cashier login.
- Terminal selection.
- Shift opening.
- Payment processing.
- Sales returns.
- Existing reports.

C. Existing backend:
- API controllers.
- Services.
- Entities.
- DTOs.
- Repositories.
- Authentication.
- Authorization.
- Company and branch filtering.

Produce a database mapping document containing actual table names, columns, primary keys, foreign keys, and relationships.

Do not invent existing database structures.

# 3. SHIFT ARCHITECTURE

Design the architecture around three independent concepts:

1. Shift: Operational working period.
2. Cash Session: Financial responsibility for a cash drawer or cashier.
3. Shift Closing: Final financial reconciliation.

Support the following relationships:

- Individual cashier shift → individual cash session.
- Shared terminal shift → multiple cashier sessions.
- Shared terminal shift → one terminal cash session.
- Individual cashier cash management → separate cashier cash sessions.

A shared terminal shift can have multiple cashiers but only one terminal drawer reconciliation.

Use the existing database structures where appropriate.

# 4. FINANCIAL CALCULATIONS

All calculations must happen on the backend using actual posted financial transactions.

### A. Expected Cash

Expected Cash =

Opening Cash
+ Cash Sales
+ Cash Received
+ Cash Deposits
- Cash Refunds
- Cash Expenses
- Cash Withdrawals

Include only transactions belonging to the relevant cash session.

### B. Actual Cash

Actual Cash = Physical cash counted by the cashier.

Optionally support denomination-based counting:
- Notes.
- Coins.
- Quantity.
- Total.

### C. Cash Difference

Cash Difference = Actual Cash - Expected Cash.

Interpretation:
- Zero: Balanced.
- Positive: Cash Over.
- Negative: Cash Short.

### D. Sales Summary

Calculate and display:

- Gross Sales.
- Total Discounts.
- Sales Returns.
- Net Sales.
- VAT.
- Cash Sales.
- Card Sales.
- Mada.
- Other Payment Methods.

Follow the existing ERP accounting rules.

Do not double-count discounts, VAT, returns, or payments.

### E. Payment Reconciliation

For every payment method display:

- Payment method.
- Transaction count.
- Expected amount.
- Actual amount, where applicable.
- Difference, where applicable.

Card settlements must not be treated as physical cash.

# 5. SHIFT CLOSING SCREEN

Create a professional React interface.

### Section A: Shift Information

- Shift Number.
- Company.
- Branch.
- Terminal.
- Cashier.
- Shift Type.
- Cash Ownership Model.
- Opening Date/Time.
- Closing Date/Time.
- Opening Cash.

### Section B: Sales Summary

Display KPI cards:

- Total Sales.
- Net Sales.
- Returns.
- Discounts.
- VAT.
- Cash Sales.
- Card Sales.
- Mada.
- Other Payments.

### Section C: Cash Movements

Display:
- Opening Cash.
- Cash Sales.
- Cash Refunds.
- Cash Expenses.
- Cash Deposits.
- Cash Withdrawals.
- Expected Cash.

### Section D: Cash Counting

Provide:
- Actual Cash.
- Optional denomination breakdown.
- Expected Cash.
- Actual Cash.
- Cash Difference.
- Shortage / Overage.
- Difference Reason.

### Section E: Cashier Summary

For shared terminal shifts, display each cashier separately:

- Cashier Name.
- Transaction Count.
- Total Sales.
- Cash Sales.
- Card Sales.
- Returns.
- Cash Movements.
- Assigned Cash Session.
- Session Status.

### Section F: Closing Actions

- Preview Closing.
- Save Cash Count.
- Confirm Close Shift.
- Print Closing Report.

No supervisor approval workflow.

# 6. DATABASE DESIGN

First determine whether existing tables can support the requirements.

If new tables are necessary, propose:

- ShiftClosing.
- ShiftClosingCashDetails.
- ShiftClosingPaymentDetails.
- CashSession (only if an equivalent does not exist).
- CashMovement (only if an equivalent does not exist).

Every financial record must preserve:

- Company ID.
- Branch ID.
- Shift ID.
- Cash Session ID.
- Terminal ID.
- Cashier ID.
- Transaction ID.
- Transaction Date.
- Created By.
- Created Date.

Use:
- Appropriate primary and foreign keys.
- Decimal(19,4) or suitable existing financial precision.
- Appropriate indexes.
- Unique constraints.
- RowVersion or another concurrency-control mechanism.

Do not duplicate existing financial transaction tables.

Provide proposed SQL scripts for review before execution.

# 7. API DESIGN

Analyze existing endpoints before creating new ones.

Required functionality:

GET CurrentShift

GET ShiftDetails

GET ShiftSalesSummary

GET ShiftPaymentSummary

GET ShiftCashMovements

GET ShiftCashierSummary

GET PreviewShiftClosing

POST SaveCashCount

POST ConfirmShiftClosing

GET ShiftClosingReport

All calculations must be server-side.

Use proper DTOs, validation, authorization, service layer, and EF Core transactions.

# 8. CRITICAL BUSINESS RULES

1. A closed shift cannot accept new sales.
2. A closed shift cannot be closed again.
3. An individual cashier cannot close another cashier's shift without authorization.
4. Shared terminal shifts must support multiple authenticated cashiers.
5. Every transaction must belong to the correct company, branch, terminal, and shift.
6. Prevent cross-company and cross-branch access.
7. Prevent duplicate close requests.
8. Prevent double counting of cash movements.
9. Pending invoices must be handled before closing.
10. Posted financial transactions must not be deleted.
11. Cash differences require a reason.
12. Supervisor approval is not mandatory.
13. Closing must be atomic and concurrency-safe.
14. Closing must not silently discard incomplete transactions.
15. Record all closing actions in the audit trail.

For concurrent sales and closing, implement a server-side locking and transaction strategy.

A transaction that starts before closing must either complete before the closing snapshot or be rejected and rolled back safely.

# 9. REPORTING

Create a printable Shift Closing Report containing:

- Company and Branch.
- Terminal.
- Shift Number.
- Cashier Information.
- Opening and Closing Times.
- Opening Cash.
- Sales Summary.
- Returns and Discounts.
- VAT.
- Payment Breakdown.
- Cash Movements.
- Expected Cash.
- Actual Cash.
- Difference.
- Difference Reason.
- Closing User.
- Closing Timestamp.

Support PDF and printing.

# 10. SECURITY AND AUDITING

Respect existing JWT authentication and company/branch claims.

Never trust Company ID, Branch ID, Cashier ID, or financial totals supplied by the React client.

Determine the authorized identity and scope on the backend.

Record:
- Who opened the shift.
- Who operated the shift.
- Who counted cash.
- Who closed the shift.
- When the shift was closed.
- Previous and final values where applicable.

# 11. TESTING

Test these scenarios:

1. Individual cashier balanced shift.
2. Individual cashier shortage.
3. Individual cashier overage.
4. Shared terminal with two cashiers.
5. Shared terminal with multiple cashiers.
6. Shared terminal drawer reconciliation.
7. Individual cashier cash reconciliation.
8. Cash sales.
9. Card and Mada sales.
10. Mixed payment transactions.
11. Sales returns.
12. Discounts and VAT.
13. Cash expenses.
14. Cash deposits and withdrawals.
15. Concurrent transactions.
16. Duplicate closing requests.
17. Unauthorized cashier.
18. Closed shift transaction rejection.
19. Cross-branch isolation.
20. Cross-company isolation.
21. Cashier leaves a shared shift while others continue.
22. One cashier closes while other cashier sessions remain active.

Validate all results against SQL Server queries.

# 12. IMPLEMENTATION WORKFLOW

Follow these stages:

STAGE 1: Analyze existing project and database.

STAGE 2: Document existing shift, cashier, sales, payment, and cash movement logic.

STAGE 3: Present the complete business process and entity relationship diagram.

STAGE 4: Present financial calculation rules and example scenarios.

STAGE 5: Propose database changes and migration scripts.

STAGE 6: Implement backend.

STAGE 7: Implement React screens.

STAGE 8: Test financial calculations, concurrency, and authorization.

STAGE 9: Produce final documentation.

IMPORTANT EXECUTION RESTRICTIONS:

- Do not modify production databases.
- Do not execute destructive SQL.
- Do not deploy.
- Do not push Git commits.
- Do not break existing POS functionality.
- Do not replace existing accounting logic without analysis.
- Do not start implementation before presenting the findings.

FIRST TASK:

Execute STAGE 1 and STAGE 2 ONLY.

I want a detailed analysis of my actual system, not a generic design.

Report:
1. Existing database tables and relationships.
2. Existing shift opening process.
3. Existing sales and payment flows.
4. Existing cash movement process.
5. Missing functionality.
6. Proposed database changes.
7. Proposed API architecture.
8. Potential financial and concurrency risks.

Wait for my approval before implementation.