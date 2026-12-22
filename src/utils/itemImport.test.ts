import { describe, expect, it } from 'vitest';
import type { Item } from '../types/catalog';
import {
  detectItemColumns, importedRecordToItem, itemToImportPayload, MAX_ITEM_NO, normaliseBarcodeCell,
  planItemImport, type ItemColumnMapping,
} from './itemImport';
import {
  buildItemImportSampleWorkbook, ITEM_IMPORT_FIELD_MAPPING_ROWS, ITEM_IMPORT_SAMPLE_HEADERS,
  ITEM_IMPORT_SAMPLE_ROWS,
} from './itemImportSample';

function item(barcode: string, nameEn: string): Item {
  return {
    id: `itm-${barcode}`,
    barcode,
    nameEn,
    nameAr: '',
    unit: 'Box',
    category: 'Test',
    basePrice: 1,
    vatRate: 0,
    requiresBatchTracking: true,
    reorderLevel: 0,
  };
}

const headers = ['Barcode', 'Item Name', 'Arabic name', 'Sale Price', 'VAT %', 'Category', 'Unit'];
const columns: ItemColumnMapping = detectItemColumns(headers);
const flagColumns: ItemColumnMapping = detectItemColumns([
  ...headers,
  'requires ExpiryDate', 'requires Serial Number', 'requiresrescription',
  'isControlledDrug', 'isNarcotic', 'isTemperatureSensitive',
]);

describe('itemImport column detection', () => {
  it('maps common English and Arabic headers without manual setup', () => {
    expect(columns.barcode).toBe('Barcode');
    expect(columns.nameEn).toBe('Item Name');
    expect(columns.nameAr).toBe('Arabic name');
    expect(columns.basePrice).toBe('Sale Price');
    expect(columns.vatRate).toBe('VAT %');
    expect(detectItemColumns(['الباركود', 'اسم الصنف', 'سعر البيع', 'ضريبة القيمة المضافة'])).toMatchObject({
      barcode: 'الباركود',
      nameAr: 'اسم الصنف',
      basePrice: 'سعر البيع',
      vatRate: 'ضريبة القيمة المضافة',
    });
  });

  it('maps REGISTRATION_NO and its common aliases to the SFDA registration field', () => {
    expect(detectItemColumns(['REGISTRATION_NO']).registrationNo).toBe('REGISTRATION_NO');
    for (const header of ['Registration Number', 'SFDA Registration No', 'رقم التسجيل']) {
      expect(detectItemColumns([header]).registrationNo, header).toBe(header);
    }
  });
});

describe('itemImport planning', () => {
  const row = (overrides: Record<string, unknown> = {}) => ({
    Barcode: '6281007320999',
    'Item Name': 'Imported Item',
    'Arabic name': 'صنف مستورد',
    'Sale Price': '12.50',
    'VAT %': '15%',
    Category: 'Analgesics',
    Unit: 'Box',
    ...overrides,
  });

  it('creates a row and parses price, percent VAT and defaults', () => {
    const plan = planItemImport([row()], columns, []);
    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(1);
    expect(plan.apply[0]).toMatchObject({
      barcode: '6281007320999',
      basePrice: 12.5,
      vatRate: 0.15,
      requiresBatchTracking: true,
      isTaxable: true,
      isActive: true,
      reorderLevel: 0,
    });
  });

  it('derives Active=true and taxable only for 15% VAT', () => {
    const rates = ['15', '15%', '0.15', '10', '0', ''];
    const plans = rates.map((vat) => planItemImport([row({ 'VAT %': vat })], columns, []));
    expect(plans.map((plan) => plan.errors)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(plans.map((plan) => plan.apply[0].isTaxable)).toEqual([true, true, true, false, false, false]);
    expect(plans.every((plan) => plan.apply[0].isActive)).toBe(true);
  });

  it('ignores any posted Boolean overrides for the two derived fields', () => {
    const plan = planItemImport([row({ isTaxable: 'No', Active: 'No' })], columns, []);
    expect(plan.errors).toBe(0);
    expect(plan.apply[0]).toMatchObject({ isTaxable: true, isActive: true });
  });

  it('accepts a blank barcode and sends Item No / GTIN / masters for server assignment', () => {
    const withMasters = detectItemColumns([...headers, 'Item No', 'GTIN', 'Vendor', 'Manufactured']);
    const plan = planItemImport([row({
      Barcode: '',
      'Item No': 4242,
      GTIN: '',
      Vendor: '',
      Manufactured: '',
      'Arabic name': '',
      Category: '',
      Unit: '',
    })], withMasters, []);
    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(1);
    expect(plan.apply[0]).toMatchObject({
      barcode: '',
      autoBarcode: true,
      itemNo: 4242,
      nameAr: 'None',
      category: 'None',
      unit: 'None',
      vendorNo: 'None',
      manufacturerNo: 'None',
    });
    // The generated cosmetic code is assigned in SQL, so the preview stays blank instead of
    // inventing a number that another branch might already own.
    expect(plan.apply[0].gtin).toBeUndefined();
    expect(plan.rows[0].note).toMatch(/server will assign/i);
  });

  it('allows several blank barcodes because the server assigns a unique code to each', () => {
    const plan = planItemImport([
      row({ Barcode: '', 'Item Name': 'First item' }),
      row({ Barcode: '', 'Item Name': 'Second item' }),
    ], columns, []);
    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(2);
  });

  it('rejects a non-integer Item No before the file reaches the server', () => {
    const withItemNo = detectItemColumns([...headers, 'Item No']);
    const plan = planItemImport([row({ Barcode: '', 'Item No': '12.5' })], withItemNo, []);
    expect(plan.errors).toBe(1);
    expect(plan.rows[0].note).toMatch(/positive whole number/i);
    expect(plan.apply).toHaveLength(0);
  });

  it('enforces the DECIMAL(8,0) Item No limit on both sides of the boundary', () => {
    const withItemNo = detectItemColumns([...headers, 'Item No']);
    const atLimit = planItemImport([row({ 'Item No': MAX_ITEM_NO })], withItemNo, []);
    expect(atLimit.errors).toBe(0);
    expect(atLimit.apply[0].itemNo).toBe(MAX_ITEM_NO);

    const overLimit = planItemImport([row({ 'Item No': MAX_ITEM_NO + 1 })], withItemNo, []);
    expect(overLimit.errors).toBe(1);
    expect(overLimit.rows[0].note).toMatch(/positive whole number/i);
    expect(overLimit.apply).toHaveLength(0);
  });

  it('carries an optional Cost Price into the applied payload', () => {
    const withCost = detectItemColumns([...headers, 'Cost Price']);
    const valid = planItemImport([row({ 'Cost Price': '12.3456' })], withCost, []);
    expect(valid.errors).toBe(0);
    expect(valid.apply[0].costPrice).toBe(12.346);

    const blank = planItemImport([row({ 'Cost Price': '' })], withCost, []);
    expect(blank.errors).toBe(0);
    expect(blank.apply[0].costPrice).toBeUndefined();

    const negative = planItemImport([row({ 'Cost Price': '-1' })], withCost, []);
    expect(negative.errors).toBe(1);
    expect(negative.rows[0].note).toMatch(/cost price must be 0 or more/i);
    expect(negative.apply).toHaveLength(0);
  });

  it('writes None into blank text fields while numbers keep their zero defaults', () => {
    const withOptional = detectItemColumns([...headers, 'GTIN', 'REGISTRATION_NO', 'Vendor', 'Manufactured']);
    const plan = planItemImport([row({
      GTIN: '',
      REGISTRATION_NO: '',
      Vendor: '',
      Manufactured: '',
      'Arabic name': '',
      Category: '',
      Unit: '',
      'Sale Price': '',
      'VAT %': '',
    })], withOptional, []);
    expect(plan.errors).toBe(0);
    expect(plan.apply[0]).toMatchObject({
      barcode: '6281007320999',
      gtin: 'None',
      registrationNo: 'None',
      nameAr: 'None',
      category: 'None',
      unit: 'None',
      vendorNo: 'None',
      manufacturerNo: 'None',
      basePrice: 0,
      vatRate: 0,
    });
  });

  it('carries REGISTRATION_NO into the applied row and blocks values over 40 characters', () => {
    const withRegistration = detectItemColumns([...headers, 'REGISTRATION_NO']);
    const valid = planItemImport([row({ REGISTRATION_NO: 'REG-123456' })], withRegistration, []);
    expect(valid.errors).toBe(0);
    expect(valid.apply[0].registrationNo).toBe('REG-123456');

    const tooLong = planItemImport([row({ REGISTRATION_NO: 'R'.repeat(41) })], withRegistration, []);
    expect(tooLong.errors).toBe(1);
    expect(tooLong.rows[0].note).toMatch(/registration number is longer than 40/i);
    expect(tooLong.apply).toHaveLength(0);
  });

  it('keeps several printed codes on one row and parses ; and , separators', () => {
    const extraColumns = detectItemColumns([...headers, 'Extra Barcodes']);
    expect(extraColumns.extraBarcodes).toBe('Extra Barcodes');
    const plan = planItemImport([
      row({
        Barcode: '77777770585',
        'Extra Barcodes': '77777770586; 77777770587',
        'Item Name': 'AL SHAROUQ LOOFA 418',
      }),
      row({ Barcode: '8850851510607', 'Extra Barcodes': '8850851510584, 8850851510591', 'Item Name': 'ANGEL SILICONE NIPPLE 3 PCS' }),
    ], extraColumns, []);
    expect(plan.errors).toBe(0);
    expect(plan.apply).toHaveLength(2);
    expect(plan.apply[0]).toMatchObject({
      barcode: '77777770585',
      barcodes: ['77777770586', '77777770587'],
    });
    expect(plan.apply[1]).toMatchObject({
      barcode: '8850851510607',
      barcodes: ['8850851510584', '8850851510591'],
    });
  });

  it('merges repeated English names into one item and keeps every row barcode as an alias', () => {
    const plan = planItemImport([
      row({ Barcode: '77777770585', 'Item Name': 'AL SHAROUQ LOOFA 418' }),
      row({ Barcode: '77777770586', 'Item Name': 'AL SHAROUQ LOOFA 418' }),
      row({ Barcode: '8850851510607', 'Item Name': 'ANGEL SILICONE NIPPLE 3 PCS' }),
      row({ Barcode: '8850851510584', 'Item Name': 'Angel Silicone Nipple 3 PCS' }),
    ], columns, []);
    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(2);
    expect(plan.apply).toHaveLength(2);
    expect(plan.apply[0]).toMatchObject({
      barcode: '77777770585',
      barcodes: ['77777770586'],
    });
    expect(plan.apply[1]).toMatchObject({
      barcode: '8850851510607',
      barcodes: ['8850851510584'],
    });
    expect(plan.rows[0].note).toMatch(/Rows 3 .*same English name/i);
    expect(plan.rows.find((row) => row.barcode === '8850851510607')?.note)
      .toMatch(/Rows 5 .*same English name/i);
  });

  it('does not let one row list the same code twice or use its main barcode as an alias', () => {
    const extraColumns = detectItemColumns([...headers, 'Extra Barcodes']);
    const plan = planItemImport([
      row({ Barcode: '6281007320666', 'Extra Barcodes': '77777770586;77777770586' }),
      row({ Barcode: '6281007320777', 'Extra Barcodes': '6281007320777', 'Item Name': 'Second Item' }),
    ], extraColumns, []);
    expect(plan.errors).toBe(2);
    expect(plan.rows[0].note).toMatch(/listed twice/i);
    expect(plan.rows[1].note).toMatch(/main barcode or is listed twice/i);
    expect(plan.apply).toHaveLength(0);
  });

  it('blocks the file when an extra code is also used as another row main barcode', () => {
    const extraColumns = detectItemColumns([...headers, 'Extra Barcodes']);
    const plan = planItemImport([
      row({ 'Extra Barcodes': '6281007320888' }),
      row({ Barcode: '6281007320888', 'Item Name': 'Second Item' }),
    ], extraColumns, []);
    expect(plan.errors).toBe(1);
    expect(plan.rows[1].note).toMatch(/already used as an extra code on row/i);
  });

  it('blocks an extra code that already belongs to a different local item', () => {
    const extraColumns = detectItemColumns([...headers, 'Extra Barcodes']);
    const other = { ...item('77777770586', 'Other Item'), barcodes: [] };
    const plan = planItemImport([
      row({ 'Extra Barcodes': '77777770586' }),
    ], extraColumns, [other]);
    expect(plan.errors).toBe(1);
    expect(plan.rows[0].note).toMatch(/already belongs to Other Item/i);
    expect(plan.apply).toHaveLength(0);
  });

  it('marks a known barcode as an update and carries the local id for the API', () => {
    const existing = item('6281007320999', 'Old Name');
    const plan = planItemImport([row({ 'Item Name': 'New Name' })], columns, [existing]);
    expect(plan.errors).toBe(0);
    expect(plan.update).toBe(1);
    expect(plan.apply[0]).toMatchObject({ preferredId: existing.id, nameEn: 'New Name' });
  });

  it('blocks the entire import when a file repeats one barcode', () => {
    const plan = planItemImport([row(), row({ 'Item Name': 'Second Name' })], columns, []);
    expect(plan.errors).toBe(1);
    expect(plan.rows[1].note).toMatch(/already used on row/i);
    expect(plan.apply).toHaveLength(1);
  });

  it('lets different cosmetic products share one printed barcode in the same file', () => {
    const categoryColumns = detectItemColumns([...headers, 'CategoryID']);
    const shared = '6281007000099';
    const plan = planItemImport([
      row({ Barcode: shared, 'Item Name': 'Day Cream', CategoryID: '4', Category: 'Cosmetics' }),
      row({ Barcode: shared, 'Item Name': 'Night Cream', CategoryID: '44', Category: 'Medicated Cosmetics' }),
    ], categoryColumns, []);

    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(2);
    expect(plan.apply.map((entry) => entry.categoryId)).toEqual([4, 44]);
    expect(plan.apply.map((entry) => entry.barcode)).toEqual([shared, shared]);
  });

  it('still blocks a drug from sharing a barcode with another drug', () => {
    const categoryColumns = detectItemColumns([...headers, 'CategoryID']);
    const plan = planItemImport([
      row({ Barcode: '6281007000099', 'Item Name': 'Drug A', CategoryID: '1', Category: 'Medicines' }),
      row({ Barcode: '6281007000099', 'Item Name': 'Drug B', CategoryID: '1', Category: 'Medicines' }),
    ], categoryColumns, []);

    expect(plan.errors).toBe(1);
    expect(plan.rows[1].note).toMatch(/already used on row/i);
  });

  it('creates a new cosmetic item when the shared code already belongs to a cosmetic', () => {
    const categoryColumns = detectItemColumns([...headers, 'CategoryID']);
    const shared = '6281007000099';
    const local: Item = {
      ...item(shared, 'Existing Cream'),
      category: 'Cosmetics',
      categoryId: 4,
    };
    const plan = planItemImport([
      row({ Barcode: shared, 'Item Name': 'New Cream', CategoryID: '4', Category: 'Cosmetics' }),
    ], categoryColumns, [local]);

    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(1);
    expect(plan.apply[0]).toMatchObject({ barcode: shared, preferredId: undefined });
  });

  it('always rejects an extra code that already belongs to another cosmetic', () => {
    const extraColumns = detectItemColumns([...headers, 'Extra Barcodes', 'CategoryID']);
    const local: Item = {
      ...item('77777770586', 'Other Cream'),
      category: 'Cosmetics',
      categoryId: 4,
    };
    const plan = planItemImport([
      row({
        'Extra Barcodes': '77777770586',
        CategoryID: '4',
        Category: 'Cosmetics',
      }),
    ], extraColumns, [local]);

    expect(plan.errors).toBe(1);
    expect(plan.rows[0].note).toMatch(/already belongs to Other Cream/i);
  });

  it('rejects a bad VAT rate instead of silently importing it', () => {
    const plan = planItemImport([row({ 'VAT %': '150' })], columns, []);
    expect(plan.errors).toBe(1);
    expect(plan.apply).toHaveLength(0);
  });

  it('parses six optional master switches and leaves blank cells undefined', () => {
    const plan = planItemImport([
      row({
        'requires ExpiryDate': 'No',
        'requires Serial Number': 'Yes',
        requiresrescription: 'true',
        isControlledDrug: '1',
        isNarcotic: '0',
        isTemperatureSensitive: 'Y',
      }),
      row({
        Barcode: '6281007320888',
        'Item Name': 'Blank switches item',
        'requires ExpiryDate': '',
        'requires Serial Number': '',
        requiresrescription: '',
        isControlledDrug: '',
        isNarcotic: '',
        isTemperatureSensitive: '',
      }),
    ], flagColumns, []);
    expect(plan.errors).toBe(0);
    expect(plan.apply[0]).toMatchObject({
      hasExpiry: false,
      requiresSerialNumber: true,
      requiresPrescription: true,
      isControlledDrug: true,
      isNarcotic: false,
      isTaxable: true,
      isTemperatureSensitive: true,
    });
    for (const flag of [
      'hasExpiry', 'requiresSerialNumber', 'requiresPrescription', 'isControlledDrug',
      'isNarcotic', 'isTemperatureSensitive',
    ] as const) {
      expect(plan.apply[1][flag], flag).toBeUndefined();
    }
    expect(plan.apply[1].isTaxable).toBe(true);
  });

  it('blocks the whole file when a master switch cannot be read as Yes or No', () => {
    const plan = planItemImport([row({ isNarcotic: 'Yess' })], flagColumns, []);
    expect(plan.errors).toBe(1);
    expect(plan.rows[0].note).toMatch(/isNarcotic must be Yes or No/i);
    expect(plan.apply).toHaveLength(0);
  });

  it('resolves Item Categories by id, code or bilingual name and syncs the free-text label', () => {
    const categoryColumns = detectItemColumns([...headers, 'CategoryID']);
    const values = ['8', 'CAT-008', 'Vitamins & Supplements', 'الفيتامينات والمكملات الغذائية'];
    const plans = values.map((value) =>
      planItemImport([row({ 'CategoryID': value, Category: 'Ignored text' })], categoryColumns, [])
    );
    for (const plan of plans) {
      expect(plan.errors).toBe(0);
      expect(plan.apply[0]).toMatchObject({ categoryId: 8, category: 'Vitamins & Supplements' });
    }
  });

  it('blocks the file when a CategoryID value is not in the master', () => {
    const categoryColumns = detectItemColumns([...headers, 'CategoryID']);
    const plan = planItemImport([row({ 'CategoryID': 'CAT-999' })], categoryColumns, []);
    expect(plan.errors).toBe(1);
    expect(plan.rows[0].note).toMatch(/not in the category master/i);
    expect(plan.apply).toHaveLength(0);
  });

  it('resolves legacy category descriptions but still writes the canonical English label', () => {
    const categoryColumns = detectItemColumns([...headers, 'CategoryID']);
    const cases: Array<[string, number, string]> = [
      ['RX - riadh', 1, 'Medicines'],
      ['DIAPPERS', 3, 'Diapers'],
      ['COSMOTICS', 4, 'Cosmetics'],
      ['BODY CARE', 11, 'Personal Hygiene, Body Care'],
      ['MILK', 43, 'Milk'],
      ['MEDICATED COSMOTICS', 44, 'Medicated Cosmetics'],
    ];
    for (const [value, categoryId, category] of cases) {
      const plan = planItemImport([row({ CategoryID: value, Category: 'Ignored text' })], categoryColumns, []);
      expect(plan.errors, value).toBe(0);
      expect(plan.apply[0], value).toMatchObject({ categoryId, category });
    }
  });

  it('treats legacy scope flags as unlinked instead of blocking the whole file', () => {
    const categoryColumns = detectItemColumns([...headers, 'CategoryID']);
    for (const value of ['All', 'Saleable / PoS']) {
      const plan = planItemImport([row({ CategoryID: value, Category: 'Walk-ins' })], categoryColumns, []);
      expect(plan.errors, value).toBe(0);
      expect(plan.apply[0], value).toMatchObject({ category: 'Walk-ins' });
      expect(plan.apply[0].categoryId, value).toBeUndefined();
    }
  });
});

describe('Excel sample template', () => {
  const sampleColumns = detectItemColumns(ITEM_IMPORT_SAMPLE_HEADERS);
  const legacyBooleanHeaders = [
    'Requires Batch Tracking', 'requires ExpiryDate', 'requires Serial Number',
    'requiresrescription', 'isControlledDrug', 'isNarcotic', 'isTaxable',
    'isTemperatureSensitive', 'Active',
  ];

  it('contains every requested column and detects each one', () => {
    expect(ITEM_IMPORT_SAMPLE_HEADERS).toEqual([
      'Barcode', 'Item No (optional)', 'Item Name (English)', 'Arabic Name', 'Sale Price',
      'Cost Price', 'VAT %', 'Category', 'Unit', 'Reorder Level', 'Batch Tracking',
      'Expiry Tracking', 'Controlled Status', 'REGISTRATION_NO', 'Vendor (optional)',
      'Manufactured (optional)',
    ]);
    expect(sampleColumns).toMatchObject({
      barcode: 'Barcode',
      itemNo: 'Item No (optional)',
      nameEn: 'Item Name (English)',
      nameAr: 'Arabic Name',
      basePrice: 'Sale Price',
      costPrice: 'Cost Price',
      vatRate: 'VAT %',
      category: 'Category',
      unit: 'Unit',
      reorderLevel: 'Reorder Level',
      requiresBatchTracking: 'Batch Tracking',
      requiresExpiryDate: 'Expiry Tracking',
      controlledStatus: 'Controlled Status',
      registrationNo: 'REGISTRATION_NO',
      vendorNo: 'Vendor (optional)',
      manufacturerNo: 'Manufactured (optional)',
    });
    // Yes/No tracking columns are intentional; the old switch-column spellings are not.
    for (const header of legacyBooleanHeaders) {
      expect(ITEM_IMPORT_SAMPLE_HEADERS, header).not.toContain(header);
      expect(Object.values(sampleColumns), header).not.toContain(header);
    }
  });

  it('imports the example rows and derives active/taxable values', () => {
    const plan = planItemImport(ITEM_IMPORT_SAMPLE_ROWS, sampleColumns, []);
    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(1);
    expect(plan.apply[0]).toMatchObject({
      barcode: '5247619187585',
      barcodes: ['5281018089071'],
      itemNo: 1001,
      category: 'Medicines',
      basePrice: 99,
      costPrice: 75,
      vatRate: 0.15,
      unit: 'Box',
      reorderLevel: 10,
      requiresBatchTracking: true,
      hasExpiry: true,
      controlledStatus: 'prescription',
      registrationNo: 'REG-123456',
      vendorNo: 'Sample Vendor',
      manufacturerNo: 'Sample Pharma',
      isTaxable: true,
      isActive: true,
    });
    for (const flag of [
      'requiresSerialNumber', 'requiresPrescription', 'isControlledDrug',
      'isNarcotic', 'isTemperatureSensitive',
    ] as const) {
      expect(plan.apply[0][flag], flag).toBeUndefined();
    }
  });

  it('builds a workbook with the importable Items sheet and a field-mapping guide', async () => {
    const workbook = await buildItemImportSampleWorkbook();
    expect(workbook.SheetNames).toEqual(['Items', 'How to fill', 'Field mapping']);
    const XLSX = await import('xlsx');
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets.Items, { defval: '' });
    expect(rows).toHaveLength(ITEM_IMPORT_SAMPLE_ROWS.length);
    rows.forEach((row, index) => expect(row).toMatchObject(ITEM_IMPORT_SAMPLE_ROWS[index]));

    // The mapping sheet is guidance only; it must cover every Items column and name the real
    // Item Master field and SQL column the importer writes.
    const mapping = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Field mapping'], { header: 1 });
    expect(mapping[0]).toEqual([
      'Excel column', 'Item Master field', 'dbo.items column', 'Required',
      'Accepted values / format', 'Notes',
    ]);
    expect(mapping).toEqual(ITEM_IMPORT_FIELD_MAPPING_ROWS);
    for (const header of ITEM_IMPORT_SAMPLE_HEADERS) {
      expect(mapping.some((row) => row[0] === header), header).toBe(true);
    }
    // Optional columns are documented even though they are not on the first sheet by default.
    for (const optional of [
      'Item No (optional)', 'GTIN (optional)', 'Vendor (optional)', 'Manufactured (optional)',
    ]) {
      expect(mapping.some((row) => row[0] === optional), optional).toBe(true);
    }
    const guide = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['How to fill'], { header: 1 });
    for (const header of legacyBooleanHeaders) {
      expect(mapping.some((row) => row[0] === header), header).toBe(false);
      expect(guide.some((row) => row[0] === header), header).toBe(false);
    }
    for (const header of ['Cost Price', 'Batch Tracking', 'Expiry Tracking']) {
      expect(mapping.some((row) => row[0] === header), header).toBe(true);
      expect(guide.some((row) => row[0] === header), header).toBe(true);
    }
    expect(mapping).toContainEqual(expect.arrayContaining([
      'Derived values', 'Active / taxable', 'isActive / isTaxable',
    ]));
    expect(mapping).toContainEqual(expect.arrayContaining([
      'REGISTRATION_NO', 'Registration No (registrationNo)', 'sfdaRegistrationNo',
    ]));
  });

  it('still merges the owner ERP export into four items and keeps @ and 15 Sales codes valid', () => {
    // Older ERP sheets use these headers; the importer keeps supporting them through aliases even
    // though the downloadable sample now shows the full item-master column list.
    const erpColumns = detectItemColumns([
      'Barcode', 'Name', 'Product Category', 'Brand', 'Vendor', 'Manufactured', 'Cost',
      'Sales Price', 'Customer Taxes',
    ]);
    const erpRow = (
      barcode: string,
      name: string,
      category: string,
      brand: string,
      price: number,
      taxes: string,
    ) => ({
      Barcode: barcode,
      Name: name,
      'Product Category': category,
      Brand: brand,
      Vendor: '',
      Manufactured: brand,
      Cost: 0,
      'Sales Price': price,
      'Customer Taxes': taxes,
    });

    const plan = planItemImport([
      erpRow('5247619187585', 'BEESLINE SUN SCREEN F/ FLUID 50 40ML', 'All / COSMOTICS', 'BEESLINE', 99, '15 Sales'),
      erpRow('5281018089071', 'BEESLINE SUN SCREEN F/ FLUID 50 40ML', 'All / COSMOTICS', 'BEESLINE', 99, '15 Sales'),
      erpRow('04694@43983', 'BODY CARE SLIMMING MASSAGE BELT', 'All / MEDICAL SUPPLIES', '', 250, '0 Sales'),
      erpRow('6947349600925', 'body care slimming massage belt', 'All / MEDICAL SUPPLIES', 'BODY', 0, '0 Sales'),
      ...['6974482590271', '6974482590257', '6974482590240', '6974482590301', '6974482590295']
        .map((code) => erpRow(code, 'Christine Lip Gloss and Plumper', 'All / COSMOTICS', 'CHRISTINE', 0, '0 Sales')),
      ...['746092082240', '746092082226', '746092081618', '746092082233', '746092081601', '746092081625', '746092082257']
        .map((code) => erpRow(code, 'Christine Liquid Concealer', 'All / COSMOTICS', 'CHRISTINE', 0, '0 Sales')),
    ], erpColumns, []);

    expect(plan.errors).toBe(0);
    expect(plan.create).toBe(4);
    expect(plan.apply).toHaveLength(4);
    expect(plan.apply.map((row) => row.barcode)).toEqual([
      '5247619187585',
      '04694@43983',
      '6974482590271',
      '746092082240',
    ]);
    expect(plan.apply.map((row) => row.barcodes)).toEqual([
      ['5281018089071'],
      ['6947349600925'],
      ['6974482590257', '6974482590240', '6974482590301', '6974482590295'],
      ['746092082226', '746092081618', '746092082233', '746092081601', '746092081625', '746092082257'],
    ]);
    expect(plan.apply[0]).toMatchObject({
      basePrice: 99, vatRate: 0.15, category: 'All / COSMOTICS', isTaxable: true,
    });
    expect(plan.apply[1]).toMatchObject({
      basePrice: 250, vatRate: 0, category: 'All / MEDICAL SUPPLIES', isTaxable: false,
    });
  });
});

describe('Excel barcode normalisation', () => {
  const sheetRow = (barcode: string, nameEn: string) => ({
    Barcode: barcode,
    'Item Name': nameEn,
    'Arabic name': '',
    'Sale Price': '1',
    'VAT %': '0',
    Category: '',
    Unit: '',
  });

  it('expands scientific notation and numeric .0 codes to full barcodes', () => {
    const plan = planItemImport([
      sheetRow('6.9442E+12', 'Scientific barcode'),
      sheetRow('6281007320014.0', 'Float barcode'),
    ], columns, []);
    expect(plan.errors).toBe(0);
    expect(plan.apply.map((item) => item.barcode)).toEqual(['6944200000000', '6281007320014']);
  });

  it('keeps fractional scientific values as an error with spreadsheet guidance', () => {
    expect(normaliseBarcodeCell('1.23E-2')).toBe('0.0123');
    const plan = planItemImport([sheetRow('1.23E-2', 'Fractional barcode')], columns, []);
    expect(plan.errors).toBe(1);
    expect(plan.rows[0].note).toMatch(/scientific notation/i);
    expect(plan.apply).toHaveLength(0);
  });

  it('leaves ordinary alphanumeric barcodes and apostrophe-prefixed text untouched', () => {
    expect(normaliseBarcodeCell('SAMPLE-0001')).toBe('SAMPLE-0001');
    expect(normaliseBarcodeCell("'6944200000000")).toBe('6944200000000');
  });
});

describe('item sync-out payload', () => {
  it('maps a local item to an import payload with alias replacement semantics', () => {
    const local = {
      ...item('06285112000030', '*ARAPENTA 0.5ML VIAL'),
      id: 'imp-1746e356-faa5-4a6e-b698-79c4639af872',
      itemNo: 100026,
      gtin: '06285112000030',
      barcodes: [' 06285112000031 '],
      vatRate: 0.15,
      categoryId: 1,
    };

    const payload = itemToImportPayload(local, local.id);

    expect(payload).toMatchObject({
      preferredId: local.id,
      barcode: '06285112000030',
      itemNo: 100026,
      gtin: '06285112000030',
      barcodes: ['06285112000031'],
      isTaxable: true,
      isActive: true,
    });
  });

  it('keeps an explicit empty alias list empty (clear-all syncs) but omits unknown lists', () => {
    const base = item('6281007320999', 'No Aliases');
    expect(itemToImportPayload({ ...base, barcodes: [] }).barcodes).toEqual([]);
    expect(itemToImportPayload(base).barcodes).toBeUndefined();
  });

  // Regression: the multi-level pack ladder typed on the item card (box = 2 strips,
  // strip = 16 tablets) was silently dropped on save because the sync-out payload
  // never carried it - reopening item 05413868100693 showed a blank ladder again.
  it('carries the multi-level pack ladder to the server and clears it explicitly when blank', () => {
    const packed = {
      ...item('05413868100693', 'Packed Item'),
      pack: { cartonSize: 1, boxSize: 2, stripSize: 16 },
    };
    expect(itemToImportPayload(packed).pack).toEqual({ cartonSize: 1, boxSize: 2, stripSize: 16 });

    // No ladder on the form must reach the server as an explicit clear (null), never
    // as an absent field - absent means "leave the SQL value untouched" for imports.
    expect(itemToImportPayload(item('05413868100693', 'Packed Item')).pack).toBeNull();
  });

  it('restores the pack ladder from a server record and maps a cleared ladder to undefined', () => {
    const serverRow = {
      id: 'imp-1',
      barcode: '05413868100693',
      nameEn: 'Packed Item',
      nameAr: '',
      unit: 'Box',
      category: 'Drug',
      basePrice: 10,
      vatRate: 0,
      requiresBatchTracking: true,
      reorderLevel: 0,
      isTaxable: false,
      isActive: true,
    };
    expect(importedRecordToItem({ ...serverRow, pack: { cartonSize: 1, boxSize: 2, stripSize: 16 } }).pack)
      .toEqual({ cartonSize: 1, boxSize: 2, stripSize: 16 });
    expect(importedRecordToItem({ ...serverRow, pack: null }).pack).toBeUndefined();
    expect(importedRecordToItem(serverRow).pack).toBeUndefined();
  });

  // Regression: deleting GTIN 2 on the item card must clear the legacy dbo.items.gtin
  // column - sending gtin as absent left the old value in SQL and it came back on reopen.
  it('sends an explicit gtin clear when the item has no (or placeholder) gtin, and preserves a real one', () => {
    expect(itemToImportPayload(item('05413868100693', 'DICLON EMULGEL 45GM')).gtin).toBeNull();
    expect(itemToImportPayload({ ...item('05413868100693', 'DICLON EMULGEL 45GM'), gtin: 'None' }).gtin).toBeNull();
    expect(itemToImportPayload({ ...item('05413868100693', 'DICLON EMULGEL 45GM'), gtin: ' 0628000000001 ' }).gtin)
      .toBe('0628000000001');
  });

  it('marks a blank barcode for server assignment and derives taxability from VAT', () => {
    const payload = itemToImportPayload({ ...item('', 'Blank Code'), vatRate: 0 });
    expect(payload.autoBarcode).toBe(true);
    expect(payload.isTaxable).toBe(false);
    expect(payload.preferredId).toBeUndefined();
  });

  it('maps a server record back to a local item with the server identity', () => {
    const mapped = importedRecordToItem({
      id: 'imp-1',
      barcode: '06285112000030',
      itemNo: 100026,
      gtin: '06285112000030',
      barcodes: ['06285112000031'],
      nameEn: '*ARAPENTA 0.5ML VIAL',
      nameAr: 'لقاح',
      unit: 'Buttl',
      category: 'Drug',
      categoryId: 1,
      basePrice: 10,
      vatRate: 0,
      requiresBatchTracking: true,
      reorderLevel: 0,
      isTaxable: false,
      isActive: true,
    });
    expect(mapped).toMatchObject({
      id: 'imp-1',
      itemNo: 100026,
      barcode: '06285112000030',
      barcodes: ['06285112000031'],
    });
  });
});
