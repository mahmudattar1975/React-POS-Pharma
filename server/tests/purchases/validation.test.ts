import { describe, expect, it } from 'vitest';
import { validatePurchaseInput } from '../../src/validation/purchases.js';

// Phase 3 purchase mirror boundary: the browser stays the primary record, but a malformed or
// hostile mirror payload must never reach SQL purchase_invoices/purchase_lines.
function validBody() {
  return {
    id: 'pur-1',
    invoiceNo: 'PH001-PUR-000501',
    vendorInvoiceNo: 'V-1001',
    vendorId: 'ven-1',
    vendorNo: 'VEN-000001',
    vendorNameAr: 'شركة الحياة',
    vendorNameEn: 'Al-Hayat',
    date: '2026-12-01',
    isReturn: false,
    receivedAt: '2026-12-01T10:00:00.000Z',
    receivedBy: 'tester',
    subtotalExclVat: 17.5,
    totalDiscount: 0,
    totalBonusValue: 0,
    netExclVat: 17.5,
    totalVatAmount: 0,
    totalInclVat: 17.5,
    lines: [
      {
        id: 'line-1',
        itemId: 'itm-1',
        itemNameEn: 'Paracetamol 500mg',
        itemNameAr: 'باراسيتامول',
        qty: 5,
        bonusQty: 2,
        totalQty: 7,
        unitPurchasePrice: 3.5,
        purchaseDiscountPercent: 0,
        unitCostPrice: 3.5,
        netExclVat: 17.5,
        vatAmount: 0,
        totalInclVat: 17.5,
      },
    ],
  };
}

describe('validatePurchaseInput', () => {
  it('accepts a well-formed purchase document', () => {
    const out = validatePurchaseInput(validBody());
    expect(out.invoiceNo).toBe('PH001-PUR-000501');
    expect(out.lines).toHaveLength(1);
    expect(out.lines[0]).toMatchObject({ itemId: 'itm-1', qty: 5, bonusQty: 2, totalQty: 7 });
    expect(out.isReturn).toBe(false);
  });

  it('defaults missing quantities sensibly (bonus 0, total = paid qty)', () => {
    const body = validBody();
    delete (body.lines[0] as Partial<typeof body.lines[0]>).bonusQty;
    delete (body.lines[0] as Partial<typeof body.lines[0]>).totalQty;
    const out = validatePurchaseInput(body);
    expect(out.lines[0].bonusQty).toBe(0);
    expect(out.lines[0].totalQty).toBe(5);
  });

  it('rejects missing document identity', () => {
    expect(() => validatePurchaseInput({ ...validBody(), invoiceNo: '' })).toThrow();
    expect(() => validatePurchaseInput({ ...validBody(), id: '' })).toThrow();
    expect(() => validatePurchaseInput({ ...validBody(), vendorInvoiceNo: '   ' })).toThrow();
  });

  it('rejects negative money and zero/negative quantities', () => {
    expect(() => validatePurchaseInput({ ...validBody(), totalInclVat: -1 })).toThrow();
    const zeroQty = validBody();
    zeroQty.lines[0].qty = 0;
    expect(() => validatePurchaseInput(zeroQty)).toThrow();
    const negBonus = validBody();
    negBonus.lines[0].bonusQty = -2;
    expect(() => validatePurchaseInput(negBonus)).toThrow();
  });

  it('rejects an empty line set', () => {
    expect(() => validatePurchaseInput({ ...validBody(), lines: [] })).toThrow();
  });
});
