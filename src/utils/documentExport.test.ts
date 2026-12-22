// The save/export menu is one mechanism for four document kinds; these builders must keep
// each document's own money (sale totals, refund amounts, purchase-return credits) intact.
import { describe, expect, it } from 'vitest';
import type { PurchaseInvoice } from '../types/purchasing';
import type { ReturnHeader, SaleHeader } from '../types/sales';
import { purchaseReturnExportRows, saleExportRows, salesReturnExportRows } from './documentExport';
import { purchaseInvoiceToCsv, purchaseExportRows } from './purchaseExport';

const sale = {
  invoiceNo: 'RIY-SIM-000001',
  lines: [{
    id: 'l1', itemId: 'itm-2', itemNameAr: 'أموكسيسيلين', itemNameEn: 'Amoxicillin Syrup',
    batchId: 'b1', batchNo: 'AX24C09', expiryDate: '2027-01-01', qty: 2, unit: 'Bottle',
    unitPrice: 12, vatRate: 0, discountAmount: 0, netExclVat: 24, vatAmount: 0,
    totalInclVat: 24, returnedQty: 0,
  }],
} as unknown as SaleHeader;

const salesReturn = {
  returnNo: 'RIY-RET-000001', originalInvoiceNo: 'RIY-SIM-000001', totalRefund: 12,
  lines: [{ saleLineId: 'l1', itemNameEn: 'Amoxicillin Syrup', qty: 1, refundAmount: 12 }],
} as unknown as ReturnHeader;

const purchaseReturn = {
  invoiceNo: 'PH002-RET-000007',
  subtotalExclVat: 10.5,
  netExclVat: 10.5,
  totalDiscount: 0,
  totalBonusValue: 0,
  totalVatAmount: 1.58,
  totalInclVat: 12.08,
  vatByRate: [{ rate: 0.15, taxableAmount: 10.5, vatAmount: 1.58 }],
  lines: [{
    id: 'pl1', itemId: 'itm-1', itemNameEn: 'Paracetamol 500mg', itemNameAr: 'باراسيتامول',
    unit: 'Box', vatRate: 0.15, batchNo: 'PC24A17', expiryDate: '2028-01-01',
    qty: 3, bonusQty: 0, totalQty: 3, bonusValue: 0,
    unitPurchasePrice: 3.5, discount1Percent: 0, discount2Percent: 0, discount3Percent: 0,
    discount1Amount: 0, discount2Amount: 0, discount3Amount: 0,
    discountTotal: 0, purchaseDiscountPercent: 0, unitCostPrice: 3.5, dilutedUnitCostPrice: 3.5,
    netExclVat: 10.5, vatAmount: 1.58, totalInclVat: 12.08,
  }],
} as unknown as PurchaseInvoice;

describe('document export rows', () => {
  it('sale rows carry the issued line money and batch identity', () => {
    const rows = saleExportRows(sale);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ item: 'Amoxicillin Syrup / أموكسيسيلين', qty: 2, batchNo: 'AX24C09', unitPrice: 12, netExclVat: 24, totalInclVat: 24 });
  });

  it('sales-return rows carry the refund per line', () => {
    const rows = salesReturnExportRows(salesReturn);
    expect(rows).toEqual([expect.objectContaining({ item: 'Amoxicillin Syrup', qty: 1, refundAmount: 12 })]);
  });

  it('purchase-return rows reuse the purchase line shape', () => {
    expect(purchaseReturnExportRows(purchaseReturn)).toEqual(purchaseExportRows(purchaseReturn));
    expect(purchaseInvoiceToCsv(purchaseReturn)).toContain('Total incl. VAT (SAR),');
  });
});
