-- Phase 5.2 (Governance §14): indexes for the central branch report.
-- Reports filter by company + branch and then a date range, so `date` is the third key. The old
-- two-column prefix index is now redundant and is replaced (not merely supplemented) to avoid
-- paying double write cost on every sale/return/purchase.
--
-- INCLUDE columns make the aggregate queries covering: the report sums VAT/discount/refund per
-- branch over a period, so without them SQL Server has to do a key lookup per row and prefers a
-- clustered scan. Prisma's schema DSL cannot express INCLUDE, so this migration is hand-written;
-- the equivalent @@index declarations keep the schema honest for the key columns.
DROP INDEX [sales_companyId_branchId_idx] ON [sales];
CREATE INDEX [sales_companyId_branchId_date_idx] ON [sales] ([companyId], [branchId], [date])
  INCLUDE ([totalInclVat], [totalVatAmount], [totalDiscount]);

DROP INDEX [return_records_companyId_branchId_idx] ON [return_records];
CREATE INDEX [return_records_companyId_branchId_date_idx] ON [return_records] ([companyId], [branchId], [date])
  INCLUDE ([totalRefund]);

DROP INDEX [purchase_invoices_companyId_branchId_idx] ON [purchase_invoices];
CREATE INDEX [purchase_invoices_companyId_branchId_date_idx] ON [purchase_invoices] ([companyId], [branchId], [date])
  INCLUDE ([totalInclVat], [totalVatAmount], [isReturn]);

CREATE INDEX [receiving_backup_events_companyId_branchId_createdAt_idx]
  ON [receiving_backup_events] ([companyId], [branchId], [createdAt])
  INCLUDE ([qty], [kind]);
