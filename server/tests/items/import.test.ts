import { describe, expect, it } from 'vitest';
import { autoBarcodeFor, MAX_ITEM_NO, validateItemImportBody } from '../../src/items/import.js';

const row = (overrides: Record<string, unknown> = {}) => ({
  barcode: '6281007320999',
  nameEn: 'Imported Item',
  nameAr: 'صنف مستورد',
  unit: 'Box',
  category: 'Analgesics',
  basePrice: 12.5,
  vatRate: 0.15,
  requiresBatchTracking: true,
  reorderLevel: 0,
  controlledStatus: null,
  isActive: true,
  ...overrides,
});

describe('item import server validation', () => {
  it('accepts a valid normalised row', () => {
    const result = validateItemImportBody({ items: [row()] });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ barcode: '6281007320999', basePrice: 12.5, vatRate: 0.15 });
  });

  it('rejects a malformed barcode before any write', () => {
    expect(() => validateItemImportBody({ items: [row({ barcode: 'bad code' })] })).toThrow(/barcode/i);
  });

  it('accepts a blank barcode only when the caller asks for server-assigned identity', () => {
    const result = validateItemImportBody({
      items: [row({ barcode: '', autoBarcode: true, itemNo: 4242, gtin: undefined })],
    });
    expect(result.items[0]).toMatchObject({ barcode: '', autoBarcode: true, itemNo: 4242 });
    expect(() => validateItemImportBody({ items: [row({ barcode: '' })] }))
      .toThrow(/barcode is required/i);
    // Placeholder barcodes are not duplicates: SQL assigns a real code to each row later.
    expect(() => validateItemImportBody({
      items: [
        row({ barcode: '', autoBarcode: true }),
        row({ barcode: '', autoBarcode: true, nameEn: 'Another item' }),
      ],
    })).not.toThrow();
  });

  it('builds a cosmetic code consistent with the client preview format', () => {
    expect(autoBarcodeFor(4242)).toBe('ITEM-004242');
  });

  it('validates an optional Item No and GTIN before any write', () => {
    expect(() => validateItemImportBody({ items: [row({ itemNo: 12.5 })] }))
      .toThrow(/item no/i);
    expect(() => validateItemImportBody({ items: [row({ itemNo: 0 })] }))
      .toThrow(/item no/i);
    expect(() => validateItemImportBody({ items: [row({ itemNo: MAX_ITEM_NO + 1 })] }))
      .toThrow(/item no.*99999999/i);
    expect(() => validateItemImportBody({ items: [row({ gtin: 'x'.repeat(33) })] }))
      .toThrow(/gtin/i);
  });

  it('accepts the DECIMAL(8,0) Item No limit', () => {
    const result = validateItemImportBody({ items: [row({ itemNo: MAX_ITEM_NO })] });
    expect(result.items[0].itemNo).toBe(MAX_ITEM_NO);
  });

  it('validates an optional Cost Price before any write', () => {
    const supplied = validateItemImportBody({ items: [row({ costPrice: 12.3456 })] });
    expect(supplied.items[0].costPrice).toBe(12.346);
    const blank = validateItemImportBody({ items: [row({ costPrice: undefined })] });
    expect(blank.items[0].costPrice).toBeUndefined();
    expect(() => validateItemImportBody({ items: [row({ costPrice: -1 })] }))
      .toThrow(/cost price.*negative/i);
  });

  // Regression: the Item Master pack ladder (1 box = 2 strips, 1 strip = 16 tablets)
  // never reached SQL - the validator dropped `pack`, so the saved item reopened blank.
  it('accepts a multi-level pack ladder and an explicit clear, and leaves absent untouched', () => {
    const packed = validateItemImportBody({
      items: [row({ barcode: '05413868100693', pack: { cartonSize: 1, boxSize: 2, stripSize: 16 } })],
    });
    expect(packed.items[0].pack).toEqual({ cartonSize: 1, boxSize: 2, stripSize: 16 });

    // Explicit null = clear the ladder; absent (Excel sheet) = leave SQL untouched.
    const cleared = validateItemImportBody({ items: [row({ pack: null })] });
    expect(cleared.items[0].pack).toBeNull();
    expect(validateItemImportBody({ items: [row()] }).items[0].pack).toBeUndefined();

    expect(() => validateItemImportBody({ items: [row({ pack: { boxSize: 2 } })] }))
      .toThrow(/pack.*strip/i);
    expect(() => validateItemImportBody({ items: [row({ pack: { cartonSize: 1, boxSize: 0, stripSize: 16 } })] }))
      .toThrow(/strips per box/i);
    expect(() => validateItemImportBody({ items: [row({ pack: { cartonSize: 1, boxSize: 2, stripSize: 1.5 } })] }))
      .toThrow(/tablets per strip/i);
    expect(() => validateItemImportBody({ items: [row({ pack: { cartonSize: 0, boxSize: 2, stripSize: 16 } })] }))
      .toThrow(/boxes per carton/i);
    expect(() => validateItemImportBody({ items: [row({ pack: '2x16' })] }))
      .toThrow(/pack ladder/i);
  });

  // Regression: deleting GTIN 2 on the item card must clear dbo.items.gtin. The literal
  // "None" placeholder (blank Excel GTIN cells) used to be stored verbatim and resurfaced
  // as a phantom second code on every terminal.
  it('normalizes the "None" gtin placeholder to an explicit clear and preserves absence/real values', () => {
    expect(validateItemImportBody({ items: [row({ gtin: 'None' })] }).items[0].gtin).toBeNull();
    expect(validateItemImportBody({ items: [row({ gtin: ' none ' })] }).items[0].gtin).toBeNull();
    expect(validateItemImportBody({ items: [row({ gtin: null })] }).items[0].gtin).toBeNull();
    expect(validateItemImportBody({ items: [row()] }).items[0].gtin).toBeUndefined();
    expect(validateItemImportBody({ items: [row({ gtin: '0628000000001' })] }).items[0].gtin).toBe('0628000000001');
    expect(() => validateItemImportBody({ items: [row({ gtin: 123 })] })).toThrow(/gtin/i);
  });

  it('accepts legacy supplier codes containing @', () => {
    const result = validateItemImportBody({ items: [row({ barcode: '04694@43983' })] });
    expect(result.items[0].barcode).toBe('04694@43983');
  });

  it('accepts vendor and manufacturer metadata from the ERP sheet', () => {
    const result = validateItemImportBody({
      items: [row({ vendorNo: 'VENDOR-001', manufacturerNo: 'BEESLINE' })],
    });
    expect(result.items[0]).toMatchObject({ vendorNo: 'VENDOR-001', manufacturerNo: 'BEESLINE' });
  });

  it('accepts a registration number and enforces the Item Master 40-character limit', () => {
    const result = validateItemImportBody({ items: [row({ registrationNo: 'REG-123456' })] });
    expect(result.items[0].registrationNo).toBe('REG-123456');
    expect(() => validateItemImportBody({ items: [row({ registrationNo: 'R'.repeat(41) })] }))
      .toThrow(/registration number.*40/i);
  });

  it('accepts and validates the six optional switches and derives taxable from VAT', () => {
    const result = validateItemImportBody({
      items: [row({
        hasExpiry: false,
        requiresSerialNumber: true,
        requiresPrescription: true,
        isControlledDrug: false,
        isNarcotic: true,
        isTemperatureSensitive: true,
      })],
    });
    expect(result.items[0]).toMatchObject({
      hasExpiry: false,
      requiresSerialNumber: true,
      requiresPrescription: true,
      isControlledDrug: false,
      isNarcotic: true,
      isTaxable: true,
      isTemperatureSensitive: true,
    });
    // A blank cell arrives as undefined and must stay undefined so the SQL write can keep an
    // existing value (or use the column default for a new item).
    const blank = validateItemImportBody({ items: [row({ hasExpiry: undefined })] });
    expect(blank.items[0].hasExpiry).toBeUndefined();
    expect(() => validateItemImportBody({ items: [row({ isNarcotic: 'Yes' })] }))
      .toThrow(/narcotic must be true or false/i);
  });

  it('derives Active=true and taxable only for 15% VAT, ignoring posted flags', () => {
    const cases: Array<[number, boolean]> = [[0.15, true], [0.1, false], [0, false]];
    for (const [vatRate, expected] of cases) {
      const result = validateItemImportBody({
        items: [row({ vatRate, isTaxable: !expected, isActive: false })],
      });
      expect(result.items[0], String(vatRate)).toMatchObject({
        isTaxable: expected,
        isActive: true,
      });
    }
  });

  it('accepts extra barcodes as aliases of one item', () => {
    const result = validateItemImportBody({
      items: [row({ barcode: '77777770585', barcodes: ['77777770586', '77777770587'] })],
    });
    expect(result.items[0]).toMatchObject({
      barcode: '77777770585',
      barcodes: ['77777770586', '77777770587'],
    });
  });

  it('keeps an explicitly empty extra barcode list empty so aliases can be cleared', () => {
    const result = validateItemImportBody({
      items: [row({ barcode: '77777770585', barcodes: [] })],
    });
    expect(result.items[0]?.barcodes).toEqual([]);
  });

  it('rejects a malformed or repeated extra barcode', () => {
    expect(() => validateItemImportBody({
      items: [row({ barcodes: ['bad code'] })],
    })).toThrow(/extra barcode/i);
    expect(() => validateItemImportBody({
      items: [row({ barcodes: ['77777770586', '77777770586'] })],
    })).toThrow(/listed twice/i);
    expect(() => validateItemImportBody({
      items: [row({ barcodes: ['6281007320999'] })],
    })).toThrow(/main barcode/i);
  });

  it('rejects duplicate barcodes in one file, including aliases', () => {
    expect(() => validateItemImportBody({ items: [row(), row()] })).toThrow(/more than once/i);
    expect(() => validateItemImportBody({
      items: [row({ barcodes: ['77777770586'] }), row({ barcode: '77777770586' })],
    })).toThrow(/more than once/i);
  });

  it('allows only cosmetics to share a primary barcode in one file', () => {
    const shared = '6281007000099';
    const result = validateItemImportBody({
      items: [
        row({ barcode: shared, nameEn: 'Day Cream', categoryId: 4, category: 'Cosmetics' }),
        row({ barcode: shared, nameEn: 'Night Cream', categoryId: 44, category: 'Medicated Cosmetics' }),
      ],
    });
    expect(result.items.map((item) => item.barcode)).toEqual([shared, shared]);

    // The same repeat on two drugs is still a data error.
    expect(() => validateItemImportBody({
      items: [
        row({ barcode: shared, nameEn: 'Drug A', categoryId: 1, category: 'Medicines' }),
        row({ barcode: shared, nameEn: 'Drug B', categoryId: 1, category: 'Medicines' }),
      ],
    })).toThrow(/more than once/i);

    // Mixing a cosmetic with a drug is never allowed.
    expect(() => validateItemImportBody({
      items: [
        row({ barcode: shared, nameEn: 'Day Cream', categoryId: 4, category: 'Cosmetics' }),
        row({ barcode: shared, nameEn: 'Drug', categoryId: 1, category: 'Medicines' }),
      ],
    })).toThrow(/more than once/i);
  });

  it('keeps extra and GTIN-style aliases unique even between cosmetics', () => {
    expect(() => validateItemImportBody({
      items: [
        row({ barcode: '6281007000099', categoryId: 4, category: 'Cosmetics' }),
        row({ barcode: '6281007000123', barcodes: ['6281007000099'], categoryId: 44, category: 'Medicated Cosmetics' }),
      ],
    })).toThrow(/more than once/i);
  });

  it('rejects an out-of-range VAT rate', () => {
    expect(() => validateItemImportBody({ items: [row({ vatRate: 15 })] })).toThrow(/VAT rate/i);
  });

  it('accepts a positive Categories id', () => {
    const result = validateItemImportBody({ items: [row({ categoryId: 8, category: 'Vitamins & Supplements' })] });
    expect(result.items[0].categoryId).toBe(8);
  });

  it('rejects a malformed Categories id before any write', () => {
    expect(() => validateItemImportBody({ items: [row({ categoryId: 'CAT-008' })] })).toThrow(/category id/i);
  });

  it('accepts a positive Units id', () => {
    const result = validateItemImportBody({ items: [row({ unitId: 12, unit: 'BUTTL' })] });
    expect(result.items[0].unitId).toBe(12);
  });

  it('rejects a malformed Units id before any write', () => {
    expect(() => validateItemImportBody({ items: [row({ unitId: 'UNT-012' })] })).toThrow(/unit id/i);
  });

  it('accepts scientific-material links with strength, defaulting sequence to row order', () => {
    const result = validateItemImportBody({
      items: [row({
        scientificMaterials: [
          { materialId: 7, strengthValue: 875, strengthUnit: 'mg' },
          { materialId: 9, strengthValue: 125.1255, strengthUnit: 'mg', sequence: 5 },
        ],
      })],
    });
    expect(result.items[0].scientificMaterials).toEqual([
      { materialId: 7, strengthValue: 875, strengthUnit: 'mg', sequence: 0 },
      { materialId: 9, strengthValue: 125.126, strengthUnit: 'mg', sequence: 5 },
    ]);
  });

  it('keeps an explicitly empty scientific-material list empty so links can be cleared', () => {
    const result = validateItemImportBody({ items: [row({ scientificMaterials: [] })] });
    expect(result.items[0]?.scientificMaterials).toEqual([]);
    const absent = validateItemImportBody({ items: [row()] });
    expect(absent.items[0]?.scientificMaterials).toBeUndefined();
  });

  it('rejects duplicate, malformed, or negative-strength scientific-material links', () => {
    expect(() => validateItemImportBody({
      items: [row({ scientificMaterials: [{ materialId: 7 }, { materialId: 7 }] })],
    })).toThrow(/linked twice/i);
    expect(() => validateItemImportBody({
      items: [row({ scientificMaterials: [{ materialId: 0 }] })],
    })).toThrow(/material id/i);
    expect(() => validateItemImportBody({
      items: [row({ scientificMaterials: [{ materialId: 'SCI-0007' }] })],
    })).toThrow(/material id/i);
    expect(() => validateItemImportBody({
      items: [row({ scientificMaterials: [{ materialId: 7, strengthValue: -1 }] })],
    })).toThrow(/strength.*negative/i);
    expect(() => validateItemImportBody({
      items: [row({ scientificMaterials: [{ materialId: 7, sequence: -1 }] })],
    })).toThrow(/sequence/i);
    expect(() => validateItemImportBody({
      items: [row({ scientificMaterials: Array.from({ length: 21 }, (_, i) => ({ materialId: i + 1 })) })],
    })).toThrow(/at most 20/i);
  });
});
