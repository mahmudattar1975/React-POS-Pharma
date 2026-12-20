// SFDA recall management (المرحلة 2 من خارطة الطريق). A recall targets one item (by barcode
// or item) and optionally one batch: activating it immediately quarantines every matching
// on-hand batch (the existing expiry-action hold), and the affected-sales view lists every
// issued invoice that sold from those batches so patients can be contacted. Closing a recall
// releases the quarantine only - returned/destroyed stock is handled through the normal
// purchase-return / destruction flows and stays out of this module.

import type { SaleHeader } from './sales';

export type RecallStatus = 'active' | 'closed';

export interface Recall {
  id: string;
  // SFDA / manufacturer reference as printed on the recall notice (required for audit).
  referenceNo: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  barcode?: string;
  // Empty/undefined = every batch of the item; set = that single lot only.
  batchNo?: string;
  reason: string;
  status: RecallStatus;
  createdAt: string;
  createdBy: string;
  closedAt?: string;
  closedBy?: string;
}

export interface AffectedSaleLine {
  invoiceNo: string;
  invoiceDate: string;
  customerId?: string;
  customerName: string;
  cashierName: string;
  batchNo: string;
  qty: number;
  returnedQty: number;
  netQty: number; // qty - returnedQty (still with the patient)
}

// Every issued line that sold from the recalled (item, batch) - the patient-contact list.
export function affectedSalesForRecall(recall: Recall, invoices: SaleHeader[]): AffectedSaleLine[] {
  const rows: AffectedSaleLine[] = [];
  for (const invoice of invoices) {
    if (invoice.status !== 'completed' && invoice.status !== 'partially_returned') continue;
    for (const line of invoice.lines) {
      if (line.itemId !== recall.itemId) continue;
      if (recall.batchNo && line.batchNo !== recall.batchNo) continue;
      const returnedQty = line.returnedQty ?? 0;
      rows.push({
        invoiceNo: invoice.invoiceNo,
        invoiceDate: invoice.date,
        customerId: invoice.customerId,
        customerName: invoice.customerNameEn || invoice.customerNameAr || '',
        cashierName: invoice.cashierName ?? '',
        batchNo: line.batchNo,
        qty: line.qty,
        returnedQty,
        netQty: line.qty - returnedQty,
      });
    }
  }
  return rows.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
}
