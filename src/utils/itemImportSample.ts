// Downloadable template for the Excel item import. The first sheet is the one the dialog reads, so
// its headers are the exact column names requested for the item master; the second sheet is guidance
// only and is ignored by the importer. Keeping this here (rather than inside the dialog) makes the
// template testable without a browser and keeps `xlsx` out of the initial bundle.
export const ITEM_IMPORT_SAMPLE_HEADERS: string[] = [
  'Barcode',
  'Item No (optional)',
  'Item Name (English)',
  'Arabic Name',
  'Sale Price',
  'Cost Price',
  'VAT %',
  'Category',
  'Unit',
  'Reorder Level',
  'Batch Tracking',
  'Expiry Tracking',
  'Controlled Status',
  'REGISTRATION_NO',
  'Vendor (optional)',
  'Manufactured (optional)',
];

// Two lines with the same English name demonstrate the real sheets: the importer creates ONE item
// and stores the second barcode as an alias in dbo.ItemBarcodes. Switch columns are deliberately
// absent: the importer always sets Active=true and derives taxable from the VAT rate. Other legacy
// switch columns are still accepted from an older sheet, but a blank keeps the existing SQL value.
export const ITEM_IMPORT_SAMPLE_ROW: Record<string, string | number> = {
  Barcode: '5247619187585',
  'Item No (optional)': 1001,
  'Item Name (English)': 'Sample Item - replace or delete these rows',
  'Arabic Name': 'صنف تجريبي - استبدل أو احذف هذه الصفوف',
  'Sale Price': 99,
  'Cost Price': 75,
  'VAT %': 15,
  Category: 'Medicines',
  Unit: 'Box',
  'Reorder Level': 10,
  'Batch Tracking': 'Yes',
  'Expiry Tracking': 'Yes',
  'Controlled Status': 'Prescription',
  REGISTRATION_NO: 'REG-123456',
  'Vendor (optional)': 'Sample Vendor',
  'Manufactured (optional)': 'Sample Pharma',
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
  ['Item No (optional)', 'No', '1001', 'Internal item number written to dbo.items.itemNo (DECIMAL(8,0)). Blank lets the server assign the next free number.'],
  ['Arabic Name', 'No', 'اسم الصنف بالعربية', 'Optional bilingual label shown on invoices and labels.'],
  ['Sale Price', 'No', '99.00', 'Blank becomes 0.00; the preview shows the value before you apply.'],
  ['Cost Price', 'No', '75.00', 'Item-master default cost written to dbo.items.costPrice. Blank keeps the existing value.'],
  ['VAT %', 'No', '15', '15 or 15% means 15%; 0 means zero-rated. Written as a fraction (0.15) to dbo.items.'],
  ['Category', 'No', 'Medicines', 'Free text category label. Add a CategoryID column to link to the Categories master.'],
  ['Unit', 'No', 'Box', 'Free-text unit of measure (Box, Strip, Bottle, ...).'],
  ['Reorder Level', 'No', '10', 'Whole number of 0 or more.'],
  ['Batch Tracking', 'No', 'Yes', 'Yes/No. Blank keeps the existing SQL value (new items default to Yes).'],
  ['Expiry Tracking', 'No', 'Yes', 'Yes/No. Maps to dbo.items.requiresExpiryDate; blank keeps the existing SQL value.'],
  ['Controlled Status', 'No', 'Prescription', 'Prescription or schedule_a … schedule_e. Blank leaves an existing restriction alone.'],
  ['REGISTRATION_NO', 'No', 'REG-123456', 'SFDA / drug registration number; written to dbo.items.sfdaRegistrationNo. Text, max 40 characters. Blank becomes "None".'],
  ['Derived values', 'Automatic', 'Active / taxable', 'No switch columns are needed. Every imported item is Active. Taxable is true only when VAT % is 15% (stored as 0.15); every other VAT rate, including blank, is non-taxable.'],
  ['', '', '', ''],
  ['TIP', '', '', 'Delete both sample rows before importing your own items. Rows 1 and 2 have the same name on purpose: they become one item with two scannable barcodes. A blank Barcode becomes an Item No-based cosmetic code copied to GTIN; blank text fields become "None"; blank numbers become 0. An older sheet may still carry Yes/No, 1/0 or true/false switch columns; a value such as "Yess" blocks the file rather than being silently treated as blank.'],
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
    'Item No (optional)', 'Item No', 'itemNo', 'No', 'Positive whole number (max 99,999,999)',
    'Written to dbo.items.itemNo DECIMAL(8,0). Also used in place of the SQL next number when Barcode is blank; the cosmetic code is ITEM-<padded Item No> and is copied to GTIN.',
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
  [
    'Cost Price', 'Cost price', 'costPrice', 'No', 'Number >= 0; blank keeps the existing value',
    'Item-master default cost, stored as Decimal(12,3). Receiving still writes the authoritative batch cost.',
  ],
  ['VAT %', 'VAT rate', 'vatRate', 'No', '0 to 100; 15 or 15% means 15%', 'Blank becomes 0; stored as a fraction (0.15), Decimal(6,4). Also decides taxable: true only at 15%, false otherwise.'],
  [
    'Batch Tracking', 'Batch tracking', 'requiresBatchTracking', 'No', 'Yes / No (1 / 0, true / false)',
    'New items default to Yes; a blank cell keeps the existing SQL value.',
  ],
  [
    'Expiry Tracking', 'Has expiry (requiresExpiryDate)', 'requiresExpiryDate', 'No', 'Yes / No (1 / 0, true / false)',
    'Stored as the inverse of the frontend hasExpiry flag; a blank cell keeps the existing SQL value.',
  ],
  [
    'Derived values', 'Active / taxable', 'isActive / isTaxable', 'No', 'Automatic',
    'Every import sets Active=true; isTaxable=true only when VAT % is 15 (stored 0.15), otherwise false. Sheet overrides are ignored.',
  ],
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
    'REGISTRATION_NO', 'Registration No (registrationNo)', 'sfdaRegistrationNo', 'No', 'Text, max 40 characters',
    'SFDA / drug registration number. Blank becomes "None"; the Item Master form uses the same 40-character limit.',
  ],
  [
    'Vendor (optional)', 'Preferred vendor', 'vendorNo + dbo.CustVendor', 'No', 'Text, max 50 characters',
    'On the Items sheet. Blank becomes "None". An unknown value is added to the vendor master (type 1) and its stable VendorNo is stored on the item.',
  ],
  [
    'Manufactured (optional)', 'Manufacturer / company', 'manufacturerNo + dbo.Manufacturers', 'No', 'Text, max 50 characters',
    'On the Items sheet. Blank becomes "None". An unknown value is added to Manufacturers and its MN001-style code is stored on the item; numeric legacy cells still resolve through the alias list.',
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
  items['!cols'][ITEM_IMPORT_SAMPLE_HEADERS.length - 1] = { wch: 24 };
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
