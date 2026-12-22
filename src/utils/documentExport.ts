// Tabular builders for the shared Save/export menu (Excel/CSV): one row shape per document
// kind, all frozen from the issued document exactly like their A4 prints. PDF never goes
// through here - each screen opens its own existing print view.
import type { PurchaseInvoice } from '../types/purchasing';
import type { ReturnHeader, SaleHeader } from '../types/sales';
import { purchaseExportRows, type PurchaseExportRow } from './purchaseExport';

export interface DocumentExport {
  // Document number used for the download filename.
  fileBaseName: string;
  headers: string[];
  rows: Record<string, string | number>[];
  // Total-footer lines for the CSV tail (label, value), in the purchase export's style.
  footer: [string, string | number][];
  sheetName: string;
}

export function saleExportRows(invoice: SaleHeader): Record<string, string | number>[] {
  return invoice.lines.map((line) => ({
    item: `${line.itemNameEn} / ${line.itemNameAr}`.trim(),
    qty: line.qty,
    returnedQty: line.returnedQty,
    batchNo: line.batchNo,
    expiryDate: line.expiryDate ?? '',
    unit: line.unit ?? '',
    unitPrice: line.unitPrice,
    discountAmount: line.discountAmount,
    netExclVat: line.netExclVat,
    vatRate: line.vatRate,
    vatAmount: line.vatAmount,
    totalInclVat: line.totalInclVat,
  }));
}

export const SALE_EXPORT_HEADERS = [
  'item', 'qty', 'returnedQty', 'batchNo', 'expiryDate', 'unit',
  'unitPrice', 'discountAmount', 'netExclVat', 'vatRate', 'vatAmount', 'totalInclVat',
] as const;

export function saleDocumentExport(invoice: SaleHeader): DocumentExport {
  return {
    fileBaseName: invoice.invoiceNo,
    headers: [...SALE_EXPORT_HEADERS],
    rows: saleExportRows(invoice),
    footer: [
      ['Subtotal (excl. VAT)', invoice.subtotalExclVat],
      ['Total discounts', invoice.totalDiscount],
      ['Total VAT', invoice.totalVatAmount],
      ['Total incl. VAT (SAR)', invoice.totalInclVat],
    ],
    sheetName: 'Sales invoice',
  };
}

export function salesReturnExportRows(ret: ReturnHeader): Record<string, string | number>[] {
  return ret.lines.map((line) => ({
    item: line.itemNameEn,
    qty: line.qty,
    refundAmount: line.refundAmount,
  }));
}

export const SALES_RETURN_EXPORT_HEADERS = ['item', 'qty', 'refundAmount'] as const;

export function salesReturnDocumentExport(ret: ReturnHeader, originalInvoiceNo?: string): DocumentExport {
  return {
    fileBaseName: ret.returnNo,
    headers: [...SALES_RETURN_EXPORT_HEADERS],
    rows: salesReturnExportRows(ret),
    footer: [
      ['Original invoice', originalInvoiceNo ?? ret.originalInvoiceNo],
      ['Reason', ret.reason],
      ['Total refund (SAR)', ret.totalRefund],
    ],
    sheetName: 'Sales return',
  };
}

export type { PurchaseExportRow };

export function purchaseReturnExportRows(invoice: PurchaseInvoice): PurchaseExportRow[] {
  return purchaseExportRows(invoice);
}

export function purchaseReturnDocumentExport(invoice: PurchaseInvoice): DocumentExport {
  const rows = purchaseExportRows(invoice) as unknown as Record<string, string | number>[];
  return {
    fileBaseName: invoice.invoiceNo,
    headers: Object.keys(rows[0] ?? {}),
    rows,
    footer: [
      ['Subtotal (excl. VAT)', invoice.subtotalExclVat],
      ['Net (excl. VAT)', invoice.netExclVat],
      ['Total discounts', invoice.totalDiscount],
      ['Total bonus value', invoice.totalBonusValue],
      ['Total VAT', invoice.totalVatAmount],
      ['Total incl. VAT (SAR)', invoice.totalInclVat],
    ],
    sheetName: 'Purchase return',
  };
}
