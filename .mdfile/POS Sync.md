# Pharmacy POS – Offline-First Multi-Branch Architecture

## Role

Act as a Senior Solution Architect, Senior .NET 10 Developer, SQL Server DBA, and React Enterprise Developer.

## Existing Technology

- Frontend: Existing React application.
- Backend: ASP.NET Core .NET 10 Web API.
- Database: SQL Server.
- Architecture: Multi-branch Pharmacy POS / ERP.
- Local deployment: One dedicated Windows Server per pharmacy.
- Central deployment: Head Office Server.

## Approved Architecture

Implement an Offline-First architecture with:

1. One local SQL Server database per pharmacy.
2. One local .NET API per pharmacy.
3. Multiple POS terminals connecting to the local API over LAN.
4. One central SQL Server database at Head Office.
5. One central .NET API.
6. Automatic bidirectional synchronization.
7. Immediate synchronization after successful transactions.
8. Periodic synchronization every 30 seconds.
9. Retry and recovery after network failures.

## Database Responsibilities

### Local Pharmacy Database

Responsible for:
- Sales and sales details.
- Payments.
- Open and Close Shift.
- Local inventory.
- Local stock transactions.
- Local item and barcode cache.
- Local user authentication.
- SyncOutbox.
- SyncLog.
- SyncErrors.
- SyncPullCursor.

### Central Head Office Database

Responsible for:
- Companies and branches.
- Central Item Master.
- Item Barcodes and UOM.
- Central Prices.
- Consolidated Sales.
- Consolidated Payments.
- Central Inventory Ledger.
- Branch Stock Summary.
- Transfer Management.
- SyncInbox.
- SyncReceipts.
- MasterDataChangeLog.
- Sync Monitoring.

## Synchronization Direction

Pharmacy to Head Office:
- Completed sales.
- Sales details.
- Payments.
- Shift summaries and close shift records.
- Inventory movements.
- Returns and cancellations.

Head Office to Pharmacy:
- Items.
- Barcodes.
- Units of Measure.
- Prices.
- Approved stock transfers.
- User and permission updates.

## Critical Technical Requirements

1. Use Transactional Outbox Pattern.
2. Save each sale and its Outbox message in the same SQL transaction.
3. Use globally unique GUID identifiers.
4. Implement idempotent message processing.
5. Enforce unique BranchId + MessageId in the central Inbox.
6. Use transactional Inbox processing.
7. Implement ACK confirmation.
8. Implement retry with exponential backoff.
9. Implement batch synchronization.
10. Implement safe recovery after application restart.
11. Implement per-branch authentication and authorization.
12. Never trust BranchId supplied by the client request body.
13. Never expose SQL Server directly to POS terminals.
14. Do not make local sales dependent on internet connectivity.
15. Preserve the existing ERP business logic.

## React Requirements

Do not rewrite the existing React application.

Add:
- Sync Status Indicator.
- Internet Connectivity Indicator.
- Pending Sales Counter.
- Failed Messages Counter.
- Last Successful Sync.
- Head Office Branch Monitoring Dashboard.

All POS sales must continue using the local API.

## Inventory Requirements

Use an Inventory Ledger approach.

Head Office manages:
- Central purchasing.
- Stock distribution.
- Inter-branch transfers.

Local Pharmacy manages:
- Local sales deductions.
- Returns.
- Damaged stock.
- Local adjustments.

Use unique MovementId values and prevent duplicate inventory posting.

## Development Rules

PHASE 1 – READ-ONLY ANALYSIS

Do not modify any source code or database.

Inspect:
- React folder structure.
- .NET API architecture.
- Existing SQL Server databases.
- Sales tables.
- Sales Details.
- Payments.
- Item Master.
- Barcode tables.
- UOM tables.
- Inventory tables.
- Open Shift.
- Close Shift.
- Existing authentication.
- CompanyId and BranchId mapping.

Identify all existing primary keys, foreign keys, indexes, stored procedures, and business rules.

Deliver:
1. Current Architecture Report.
2. Database Mapping Document.
3. Proposed Database Schema.
4. Entity Relationship Diagram.
5. Synchronization Flow Diagram.
6. Migration Plan.
7. Risks and Conflicts Report.

PHASE 2 – DATABASE IMPLEMENTATION

After reviewing and approving Phase 1, create the necessary synchronization schemas and indexes.

Do not rename or delete existing tables.

PHASE 3 – LOCAL SYNC ENGINE

Implement Outbox, ACK, retry, and local background worker.

PHASE 4 – CENTRAL SYNC ENGINE

Implement Inbox, duplicate protection, central sales consolidation, and master data distribution.

PHASE 5 – REACT INTEGRATION

Implement sync status and monitoring.

PHASE 6 – INVENTORY SYNCHRONIZATION

Implement transfer and stock reconciliation workflows.

PHASE 7 – TESTING

Test offline sales, network recovery, duplicate messages, worker restarts, concurrent POS operations, and stock reconciliation.

## Strict Safety Rules

- Start with read-only analysis.
- Do not drop or truncate tables.
- Do not change production data.
- Do not execute production migrations.
- Do not push Git commits.
- Do not deploy to production.
- Do not replace existing business logic without approval.
- Produce SQL migration scripts separately.
- Explain every schema change.
- Require approval before proceeding from analysis to implementation.

## First Deliverable

Start ONLY with PHASE 1.

Analyze the complete existing project and database.

Do not write implementation code until the analysis report and database mapping have been presented and reviewed.