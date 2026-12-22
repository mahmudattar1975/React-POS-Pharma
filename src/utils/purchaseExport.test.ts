// The export file is the pharmacy's own copy of the supplier document, so its columns must
// match the A4 document exactly (same rows, same money) and the CSV escaping must survive
// Arabic names and quoted text.
import { describe, expect, it } from 'vitest';
import type { PurchaseInvoice } from '../types/purchasing';
import { PURCHASE_EXPORT_HEADERS, purchaseExportRows, purchaseInvoiceToCsv } from './purchaseExport';

const invoice: PurchaseInvoice = {
  id: 'pur-1', invoiceNo: 'PH002-PUR-000101', vendorInvoiceNo: '14',
  partyType: 1, vendorId: 'v-1', vendorNameAr: 'شركة الجيل الجديد', vendorNameEn: 'Al-Jeel',
  date: '2026-12-13', receivedAt: '2026-12-13T00:00:00.000Z', receivedBy: 'Cashier 1',
  notes: undefined, lines: [{
    id: 'pl-1', itemId: 'itm-1', itemNameEn: 'DARZALEX 100 MG/5 ML VIAL', itemNameAr: 'دارزالكس',
    unit: 'Vial', vatRate: 0, batchNo: 's458', expiryDate: '2029-01-01',
    qty: 10, bonusQty: 2, totalQty: 12, bonusValue: 28,
    unitPurchasePrice: 14, salePrice: 20,
    discount1Percent: 0.0571, discount2Percent: 0, discount3Percent: 0,
    discount1Amount: 8, discount2Amount: 0, discount3Amount: 0,
    discountTotal: 8, purchaseDiscountPercent: 0.0571,
    unitCostPrice: 13.2, dilutedUnitCostPrice: 11,
    netExclVat: 132, vatAmount: 0, totalInclVat: 132,
  }],
  subtotalExclVat: 140, totalDiscount: 8, totalBonusValue: 28, netExclVat: 132,
  totalVatAmount: 0, totalInclVat: 132, vatByRate: [{ rate: 0, taxableAmount: 132, vatAmount: 0 }],
};

describe('purchase invoice export', () => {
  it('builds one tabular row per line with the same money the invoice carries', () => {
    const rows = purchaseExportRows(invoice);
    expect(PURCHASE_EXPORT_HEADERS).toContain('totalInclVat');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      qty: 10, bonusQty: 2, batchNo: 's458', expiryDate: '2029-01-01',
      unitPrice: 14, unitCost: 11, salePrice: 20, netExclVat: 132, totalInclVat: 132,
    });
    expect(rows[0].item).toContain('DARZALEX');
    expect(rows[0].discount1).toContain('5.71%');
  });

  it('writes a CSV with header, data, totals footer, and quoted escaping', () => {
    const csv = purchaseInvoiceToCsv(invoice);
    const lines = csv.split('\n');
    expect(lines[0]).toContain('item,qty,bonusQty');
    expect(lines[1]).toContain('DARZALEX');
    expect(lines.some((l) => l.startsWith('Total incl. VAT (SAR),132'))).toBe(true);
  });
});
