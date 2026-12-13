// POS Sync Phase 3: transactional outbox writer (branch side).
//
// Every completed sale/return is written to SyncOutbox in the SAME database transaction as the
// business rows themselves (requirement 2 of the sync design): either both commit or neither,
// so a committed sale can never exist without its sync message, and a crashed server can never
// lose a queued message. The background worker (worker.ts) ships these rows to HQ and marks
// them acked; the unique (BranchId, EntityType, EntityId) constraint makes re-enqueueing the
// same entity a no-op error the caller can treat as already-queued.
import { createHash, randomUUID } from 'node:crypto';
import type { ValidatedReturn, ValidatedSale } from '../validation/sales.js';

export interface SyncOutboxWriter {
  syncOutbox: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export interface EnqueueSyncMessageInput {
  companyId: string;
  branchId: string;
  entityType: string;
  entityId: string;
  payload: unknown;
}

export function hashPayload(payloadJson: string): string {
  return createHash('sha256').update(payloadJson, 'utf8').digest('hex');
}

/**
 * Insert one outbox message inside the caller's transaction. Returns the generated MessageId.
 * The payload is frozen here — later edits to the business row never rewrite the queued event.
 */
export async function enqueueSyncMessage(
  tx: SyncOutboxWriter,
  input: EnqueueSyncMessageInput,
): Promise<string> {
  const payloadJson = JSON.stringify(input.payload);
  const messageId = randomUUID();
  await tx.syncOutbox.create({
    data: {
      messageId,
      branchId: input.branchId,
      companyId: input.companyId,
      entityType: input.entityType,
      entityId: input.entityId,
      payloadJson,
      payloadHash: hashPayload(payloadJson),
    },
  });
  return messageId;
}

/**
 * Central-consumable sale snapshot. Item references carry BOTH the browser string id and the
 * barcode (stable across deployments) plus the local numeric row id for traceability — the
 * central side must resolve items by legacyId/barcode, never by another deployment's row ids.
 */
export function buildSaleSyncPayload(
  input: ValidatedSale,
  numericItemIds: ReadonlyMap<string, number>,
  tenant: { branchId: string; companyId: string },
) {
  return {
    id: input.id,
    invoiceNo: input.invoiceNo,
    branchId: tenant.branchId,
    companyId: tenant.companyId,
    invoiceType: input.invoiceType,
    date: input.date.toISOString(),
    customerId: input.customerId ?? null,
    customerNameAr: input.customerNameAr ?? null,
    customerNameEn: input.customerNameEn ?? null,
    subtotalExclVat: input.subtotalExclVat,
    totalDiscount: input.totalDiscount,
    totalVatAmount: input.totalVatAmount,
    totalInclVat: input.totalInclVat,
    totalIncentive: input.totalIncentive ?? null,
    zatcaStatus: input.zatcaStatus,
    status: input.status,
    cashierName: input.cashierName,
    lines: input.lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      itemRowId: numericItemIds.get(l.itemId) ?? null,
      itemNameAr: l.itemNameAr,
      itemNameEn: l.itemNameEn,
      batchId: l.batchId,
      batchNo: l.batchNo,
      expiryDate: l.expiryDate,
      qty: l.qty,
      unitPrice: l.unitPrice,
      vatRate: l.vatRate,
      discountAmount: l.discountAmount,
      netExclVat: l.netExclVat,
      vatAmount: l.vatAmount,
      totalInclVat: l.totalInclVat,
      returnedQty: l.returnedQty,
      unitCostPrice: l.unitCostPrice ?? 0,
      totalCost: l.totalCost ?? 0,
      incentiveType: l.incentiveType ?? null,
      incentiveRate: l.incentiveRate ?? null,
      incentiveAmount: l.incentiveAmount ?? null,
      gtin: l.gtin,
    })),
    payments: input.payments.map((p) => ({
      method: p.method,
      amount: p.amount,
      cardNetwork: p.cardNetwork ?? null,
      insuranceCompany: p.insuranceCompany ?? null,
      insuranceApprovalCode: p.insuranceApprovalCode ?? null,
    })),
  };
}

export function buildReturnSyncPayload(
  input: ValidatedReturn,
  branchId: string,
  companyId: string,
  updatedInvoiceStatus: string,
) {
  return {
    id: input.id,
    returnNo: input.returnNo,
    branchId,
    companyId,
    date: input.date.toISOString(),
    originalInvoiceId: input.originalInvoiceId,
    originalInvoiceNo: input.originalInvoiceNo,
    totalRefund: input.totalRefund,
    reason: input.reason,
    lines: input.lines.map((l) => ({
      saleLineId: l.saleLineId,
      itemNameEn: l.itemNameEn,
      qty: l.qty,
      refundAmount: l.refundAmount,
    })),
    updatedInvoiceStatus,
  };
}
