// Code128 encoding is the foundation of the purchase-invoice shelf labels: a wrong code
// table means an unscannable label, so the symbol patterns are pinned against the standard
// CODE128C/CODE128B examples (Wikipedia "Code 128" encoding table, verified values).
import { describe, expect, it } from 'vitest';
import type { PurchaseLine } from '../types/purchasing';
import { encodeCode128, isEncodable } from './barcode128';
import { buildPurchaseLabelRows, defaultLabelQty } from './purchaseLabels';

describe('encodeCode128', () => {
  it('encodes an even-length numeric string as CODE128C (start 105, pairs, checksum, stop 106)', () => {
    // "12" -> C-start(105), pair 12, checksum (105 + 12*1) mod 103 = 14, stop 106.
    expect(encodeCode128('12')).toEqual([105, 12, 14, 106]);
    // "1234" -> 105, 12, 34, checksum (105 + 12 + 34*2) mod 103 = 82, stop.
    expect(encodeCode128('1234')).toEqual([105, 12, 34, 82, 106]);
  });

  it('encodes text as CODE128B with a computed checksum', () => {
    // "AB" -> B-start(104), A=33, B=34, checksum (104 + 33 + 34*2) mod 103 = (104+33+68)=205 mod 103 = 102.
    expect(encodeCode128('AB')).toEqual([104, 33, 34, 102, 106]);
  });

  it('switches B->C for a long even digit run and C->B for trailing text', () => {
    const symbols = encodeCode128('AB1234CD');
    expect(symbols[0]).toBe(104); // B start
    expect(symbols).toContain(99); // Code C switch
    expect(symbols).toContain(100); // Code B switch back
    expect(symbols[symbols.length - 1]).toBe(106); // stop
  });

  it('rejects empty and non-ASCII input instead of printing a broken barcode', () => {
    expect(() => encodeCode128('')).toThrow(/empty/);
    expect(() => encodeCode128('باركود')).toThrow(/ASCII/);
    expect(isEncodable('6281007320014')).toBe(true);
    expect(isEncodable('ITEM-100008')).toBe(true);
    expect(isEncodable('')).toBe(false);
  });
});

function purchaseLine(overrides: Partial<PurchaseLine> = {}): PurchaseLine {
  return {
    id: 'pl-1', itemId: 'itm-4', itemNameEn: 'Vitamin D3 1000IU (30 caps)', itemNameAr: 'فيتامين د3 1000 وحدة',
    unit: 'Box', vatRate: 0.15, batchNo: 'B1', expiryDate: '2028-05-31',
    qty: 5, bonusQty: 2, totalQty: 7, bonusValue: 0,
    unitPurchasePrice: 8, salePrice: 10.2,
    discount1Percent: 0, discount2Percent: 0, discount3Percent: 0,
    discount1Amount: 0, discount2Amount: 0, discount3Amount: 0,
    discountTotal: 0, purchaseDiscountPercent: 0, unitCostPrice: 8, dilutedUnitCostPrice: 8,
    netExclVat: 40, vatAmount: 6, totalInclVat: 46,
    ...overrides,
  };
}

describe('purchase label rows', () => {
  it('defaults to the total quantity (paid + bonus) and prices incl. VAT at the line rate', () => {
    const line = purchaseLine();
    expect(defaultLabelQty(line)).toBe(7);
    const [row] = buildPurchaseLabelRows([line], () => '6281007320045');
    expect(row).toMatchObject({ barcode: '6281007320045', qty: 7, inclVatPrice: 11.73, batchNo: 'B1', expiryDate: '2028-05-31' });
  });

  it('falls back to the master price when the line carries none, and to 0% VAT for zero-rated lines', () => {
    const [row] = buildPurchaseLabelRows(
      [purchaseLine({ itemNameEn: 'Amoxicillin Syrup 125mg/5ml', itemNameAr: '', batchNo: 'AX24C09', expiryDate: null, qty: 3, bonusQty: 0, totalQty: 3, vatRate: 0, salePrice: undefined })],
      () => '6281007320021', () => 12,
    );
    expect(row.inclVatPrice).toBe(12);
    expect(row.qty).toBe(3);
  });
});
