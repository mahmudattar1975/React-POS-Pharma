// Downloadable template for the Excel item import. The first sheet is the one the dialog reads, so
// its headers are the exact column names requested for the item master; the second sheet is guidance
// only and is ignored by the importer. Keeping this here (rather than inside the dialog) makes the
// template testable without a browser and keeps `xlsx` out of the initial bundle.
export const ITEM_IMPORT_SAMPLE_HEADERS: string[] = [
  'Barcode',
  'Item Name (English)',
  'Arabic Name',
  'Sale Price',
  'VAT %',
  'Category',
  'Unit',
  'Reorder Level',
  'Controlled Status',
  'Requires Batch Tracking',
  'requires ExpiryDate',
  'requires Serial Number',
  'requiresrescription',
  'isControlledDrug',
  'isNarcotic',
  'isTaxable',
  'isTemperatureSensitive',
  'Active',
];

// Two lines with the same English name demonstrate the real sheets: the importer creates ONE item
// and stores the second barcode as an alias in dbo.ItemBarcodes. The seven master switches are
// written to dbo.items; Yes/No (or 1/0, true/false) are accepted, and a blank keeps the existing
// SQL value on update (or uses the SQL default for a new item).
export const ITEM_IMPORT_SAMPLE_ROW: Record<string, string | number> = {
  Barcode: '5247619187585',
  'Item Name (English)': 'Sample Item - replace or delete these rows',
  'Arabic Name': 'صنف تجريبي - استبدل أو احذف هذه الصفوف',
  'Sale Price': 99,
  'VAT %': 15,
  Category: 'Medicines',
  Unit: 'Box',
  'Reorder Level': 10,
  'Controlled Status': 'Prescription',
  'Requires Batch Tracking': 'Yes',
  'requires ExpiryDate': 'Yes',
  'requires Serial Number': 'No',
  requiresrescription: 'Yes',
  isControlledDrug: 'No',
  isNarcotic: 'No',
  isTaxable: 'Yes',
  isTemperatureSensitive: 'No',
  Active: 'Yes',
};

export const ITEM_IMPORT_SAMPLE_ROWS: Record<string, string | number>[] = [
  ITEM_IMPORT_SAMPLE_ROW,
  {
    ...ITEM_IMPORT_SAMPLE_ROW,
    Barcode: '5281018089071',
  },
];

const GUIDE_ROWS: (string | number)[][] = [
  ['Column', 'Required', 'Example', 'Notes'],
  [
    'Barcode', 'Yes', '6281007320999',
    '4-32 letters/digits/dot/dash/@/underscore. Format the Excel column as Text before pasting; scientific notation such as 6.9442E+12 is expanded on import. Legacy codes like 04694@43983 are accepted.',
  ],
  [
    'Item Name (English)', 'Yes', 'BEESLINE SUN SCREEN F/ FLUID 50 40ML',
    'Case and extra spaces do not matter. Rows with the SAME name become one item; each row barcode is saved as an alias on that item.',
  ],
  ['Arabic Name', 'No', 'اسم الصنف بالعربية', 'Optional bilingual label shown on invoices and labels.'],
  ['Sale Price', 'No', '99.00', 'Blank becomes 0.00; the preview shows the value before you apply.'],
  ['VAT %', 'No', '15', '15 or 15% means 15%; 0 means zero-rated. Written as a fraction (0.15) to dbo.items.'],
  ['Category', 'No', 'Medicines', 'Free text category label. Add a CategoryID column to link to the Categories master.'],
  ['Unit', 'No', 'Box', 'Free-text unit of measure (Box, Strip, Bottle, ...).'],
  ['Reorder Level', 'No', '10', 'Whole number of 0 or more.'],
  ['Controlled Status', 'No', 'Prescription', 'Prescription or schedule_a … schedule_e. Blank leaves an existing restriction alone.'],
  ['Requires Batch Tracking', 'No', 'Yes', 'Default Yes for pharmacy stock.'],
  ['requires ExpiryDate', 'No', 'Yes', 'No for goods without an expiry date. Blank keeps the SQL value.'],
  ['requires Serial Number', 'No', 'No', 'Yes only for SFDA/RSD serialized packs.'],
  ['requiresrescription', 'No', 'Yes', 'Independent of Controlled Status; Yes means dispense only with a prescription.'],
  ['isControlledDrug', 'No', 'No', 'Controlled substance flag; never inferred from Controlled Status.'],
  ['isNarcotic', 'No', 'No', 'Narcotic flag; deliberately not derived from a schedule value.'],
  ['isTaxable', 'No', 'Yes', 'Defaults to Yes even for zero-rated medicines (VAT % = 0).'],
  ['isTemperatureSensitive', 'No', 'No', 'Yes for cold-chain/refrigerated products.'],
  ['Active', 'No', 'Yes', 'No discontinues the item in the POS catalogue.'],
  ['', '', '', ''],
  ['TIP', '', '', 'Delete both sample rows before importing your own items. Rows 1 and 2 have the same name on purpose: they become one item with two scannable barcodes. A blank Barcode becomes an Item No-based cosmetic code copied to GTIN; blank text fields become "None"; blank numbers become 0 and blank switches keep the SQL default/existing value. Yes/No, 1/0 and true/false are all accepted for the switch columns; a value such as "Yess" blocks the file rather than being silently treated as blank.'],
];

// The owner asked for an explicit Excel → Item Master mapping. This sheet is guidance only (the
// importer reads only the first sheet) and mirrors the real detection/validation rules in
// utils/itemImport.ts and server/src/items/import.ts.
export const ITEM_IMPORT_FIELD_MAPPING_ROWS: string[][] = [
  ['Excel column', 'Item Master field', 'dbo.items column', 'Required', 'Accepted values / format', 'Notes'],
  [
    'Barcode', 'Barcode / code', 'barcode', 'Yes', '4-32 letters, digits, ., -, @ or _ (format as Text)',
    'Primary scannable code. If blank, the server assigns an Item No-based cosmetic code; other rows with the same English name become aliases in dbo.ItemBarcodes.',
  ],
  [
    'Item No (optional)', 'Item No', 'itemNo', 'No', 'Positive whole number',
    'Used in place of the SQL next number when Barcode is blank; the cosmetic code is ITEM-<padded Item No> and is copied to GTIN.',
  ],
  [
    'GTIN (optional)', 'GTIN', 'gtin', 'No', 'Text, max 32 characters',
    'Blank becomes "None"; a generated cosmetic barcode is copied here instead.',
  ],
  [
    'Item Name (English)', 'Item Name (English)', 'nameEn', 'Yes', 'Text, max 150 characters',
    'Case and repeated spaces are ignored when merging rows into one item.',
  ],
  ['Arabic Name', 'Arabic Name', 'nameAr', 'No', 'Text, max 150 characters', 'Shown on invoices and labels; blank becomes "None".'],
  [
    'Sale Price', 'Sale price (basePrice)', 'basePrice', 'No', 'Number >= 0; blank becomes 0',
    'VAT-exclusive SAR price, stored as Decimal(12,3).',
  ],
  ['VAT %', 'VAT rate', 'vatRate', 'No', '0 to 100; 15 or 15% means 15%', 'Blank becomes 0; stored as a fraction (0.15), Decimal(6,4).'],
  [
    'Category', 'Category (free text)', 'category', 'No', 'Text, max 100 characters',
    'Blank becomes "None". Add a CategoryID column to link dbo.Categories; the canonical label then replaces this text.',
  ],
  ['Unit', 'Unit', 'unit', 'No', 'Text, max 100 characters', 'Free-text POS/receipt label; blank becomes "None" and no Units FK is set by the import.'],
  ['Reorder Level', 'Reorder level', 'reorderLevel', 'No', 'Whole number >= 0', 'Stock trigger point.'],
  [
    'Controlled Status', 'Controlled status', 'controlledStatus', 'No', 'Prescription or schedule_a … schedule_e',
    'Detailed control class; a blank cell leaves an existing restriction alone.',
  ],
  [
    'Requires Batch Tracking', 'Batch tracking', 'requiresBatchTracking', 'No', 'Yes/No, 1/0, true/false',
    'Blank falls back to Yes for pharmacy stock.',
  ],
  [
    'requires ExpiryDate', 'Has expiry (hasExpiry)', 'requiresExpiryDate', 'No', 'Yes/No, 1/0, true/false',
    'Frontend wire name is hasExpiry. Blank keeps the SQL value (default true).',
  ],
  [
    'requires Serial Number', 'Requires serial number', 'requiresSerialNumber', 'No', 'Yes/No, 1/0, true/false',
    'Only for SFDA/RSD serialized packs. Blank keeps the SQL value (default false).',
  ],
  [
    'requiresrescription', 'Requires prescription', 'requiresPrescription', 'No', 'Yes/No, 1/0, true/false',
    'Independent of Controlled Status. Blank keeps the SQL value (default false).',
  ],
  [
    'isControlledDrug', 'Controlled drug', 'isControlledDrug', 'No', 'Yes/No, 1/0, true/false',
    'Never inferred from Controlled Status. Default false.',
  ],
  [
    'isNarcotic', 'Narcotic', 'isNarcotic', 'No', 'Yes/No, 1/0, true/false',
    'Deliberately not derived from a schedule value. Default false.',
  ],
  [
    'isTaxable', 'Taxable', 'isTaxable', 'No', 'Yes/No, 1/0, true/false',
    'Default true even for zero-rated medicines (VAT % = 0).',
  ],
  [
    'isTemperatureSensitive', 'Temperature sensitive', 'isTemperatureSensitive', 'No', 'Yes/No, 1/0, true/false',
    'For cold-chain / refrigerated products. Default false.',
  ],
  [
    'Active', 'Active', 'isActive', 'No', 'Yes/No, 1/0, true/false',
    'Also written to the .NET dbo.item master; each terminal keeps its own branch-local flag.',
  ],
  [
    'Vendor (optional)', 'Preferred vendor', 'vendorNo + dbo.CustVendor', 'No', 'Text, max 50 characters',
    'Blank becomes "None". An unknown value is added to the vendor master (type 1) and its stable VendorNo is stored on the item.',
  ],
  [
    'Manufactured (optional)', 'Manufacturer / company', 'manufacturerNo + dbo.Manufacturers', 'No', 'Text, max 50 characters',
    'Blank becomes "None". An unknown value is added to Manufacturers and its CompanyNo is stored on the item.',
  ],
  [
    'Extra Barcodes (optional)', 'Extra barcodes / aliases', 'dbo.ItemBarcodes', 'No', 'Codes separated by ; , | or Arabic comma',
    'Not on the Items sheet. Every code stays scannable for the same item.',
  ],
  [
    'CategoryID (optional)', 'CategoryID', 'categoryId + category', 'No', '8, CAT-008 or a bilingual category name',
    'Not on the Items sheet. Must resolve to dbo.Categories or the file is blocked.',
  ],
];

// Exported for tests so the template's sheets can be inspected without downloading a file.
export async function buildItemImportSampleWorkbook() {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();

  const items = XLSX.utils.aoa_to_sheet([
    ITEM_IMPORT_SAMPLE_HEADERS,
    ...ITEM_IMPORT_SAMPLE_ROWS.map((row) => ITEM_IMPORT_SAMPLE_HEADERS.map((header) => row[header] ?? '')),
  ]);
  items['!cols'] = ITEM_IMPORT_SAMPLE_HEADERS.map(() => ({ wch: 22 }));
  items['!cols'][0] = { wch: 18 };
  items['!cols'][1] = { wch: 42 };
  items['!cols'][2] = { wch: 30 };
  items['!cols'][ITEM_IMPORT_SAMPLE_HEADERS.length - 1] = { wch: 10 };
  XLSX.utils.book_append_sheet(workbook, items, 'Items');

  const guide = XLSX.utils.aoa_to_sheet(GUIDE_ROWS);
  guide['!cols'] = [{ wch: 26 }, { wch: 10 }, { wch: 40 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(workbook, guide, 'How to fill');

  const mapping = XLSX.utils.aoa_to_sheet(ITEM_IMPORT_FIELD_MAPPING_ROWS);
  mapping['!cols'] = [{ wch: 26 }, { wch: 28 }, { wch: 26 }, { wch: 10 }, { wch: 42 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(workbook, mapping, 'Field mapping');

  return workbook;
}

export async function downloadItemImportSample(): Promise<void> {
  const XLSX = await import('xlsx');
  const workbook = await buildItemImportSampleWorkbook();
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([bytes as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'item-import-sample.xlsx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
