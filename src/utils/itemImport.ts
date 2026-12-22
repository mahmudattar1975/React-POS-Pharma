// Excel → item master: column detection and plan building. No React, no store, no network.
//
// The pharmacy's spreadsheet may use English or Arabic headers, and different branches export the
// same catalogue with slightly different names. The dialog lets the owner override every detected
// column, but these aliases cover the common cases so most files need no adjustment. Nothing here
// writes anything: every row becomes a reviewable `create`, `update` or `error` before Apply.
import type { ControlledStatus, Item, ItemCategory, PackConfig } from '../types/catalog';
import { isValidBarcode, itemCodes } from './itemMaster';
import { isCosmeticItem, isIgnoredItemCategoryValue, itemCategoryLabel, resolveItemCategory } from './itemCategories';
import { seedItemCategories } from './seedData';

export type ItemImportField =
  | 'barcode'
  | 'itemNo'
  | 'gtin'
  | 'extraBarcodes'
  | 'nameEn'
  | 'nameAr'
  | 'basePrice'
  | 'costPrice'
  | 'vatRate'
  | 'category'
  | 'itemCategories'
  | 'unit'
  | 'reorderLevel'
  | 'controlledStatus'
  | 'requiresBatchTracking'
  | 'requiresExpiryDate'
  | 'requiresSerialNumber'
  | 'requiresPrescription'
  | 'isControlledDrug'
  | 'isNarcotic'
  | 'isTemperatureSensitive'
  | 'registrationNo'
  | 'vendorNo'
  | 'manufacturerNo';

export const ITEM_IMPORT_FIELDS: readonly ItemImportField[] = [
  'barcode',
  'itemNo',
  'gtin',
  'extraBarcodes',
  'nameEn',
  'nameAr',
  'basePrice',
  'costPrice',
  'vatRate',
  'category',
  'itemCategories',
  'unit',
  'reorderLevel',
  'controlledStatus',
  'requiresBatchTracking',
  'requiresExpiryDate',
  'requiresSerialNumber',
  'requiresPrescription',
  'isControlledDrug',
  'isNarcotic',
  'isTemperatureSensitive',
  'registrationNo',
  'vendorNo',
  'manufacturerNo',
];

export const ITEM_IMPORT_REQUIRED: readonly ItemImportField[] = ['nameEn'];

// Literal used for every blank TEXT field the item master can store. Numeric cells stay 0; the two
// derived switches are Active=true and taxable from VAT, while the other switch cells keep their
// existing SQL value (or the column default for a new item).
export const ITEM_IMPORT_NONE = 'None';

// dbo.items.itemNo is DECIMAL(8,0). Accepting the old INT upper bound would let a sheet pass the
// browser check and then fail the SQL write (or be truncated), so both sides use the same limit.
export const MAX_ITEM_NO = 99_999_999;

// The standard Saudi VAT rate is the only rate marked taxable by an import. The value is compared
// after rounding to the SQL Decimal(6,4) fraction, so 15, 15% and 0.15 all resolve to 0.15.
export const ITEM_IMPORT_TAXABLE_VAT_RATE = 0.15;
export function isTaxableFromVatRate(vatRate: number): boolean {
  return Math.abs(vatRate - ITEM_IMPORT_TAXABLE_VAT_RATE) < 1e-9;
}

export const ITEM_IMPORT_ALIASES: Record<ItemImportField, string[]> = {
  barcode: [
    'barcode', 'bar code', 'gtin', 'gtin no', 'item code', 'item no', 'item number', 'sku',
    'product code', 'code', 'الباركود', 'رمز الصنف', 'كود الصنف', 'رقم الصنف', 'الرمز',
  ],
  itemNo: [
    'item no', 'item no optional', 'item number', 'item code', 'internal item no', 'internal code',
    'رقم الصنف', 'كود الصنف', 'رقم الصنف الداخلي',
  ],
  gtin: ['gtin', 'gtin optional', 'gtin no', 'pack gtin', 'barcode gtin', 'الباركود', 'رقم GTIN'],
  // One row stays one item even when the pack prints several codes. The column may hold one code or
  // several separated by ; , | or the Arabic comma, so legacy sheets with "Barcode 2 / Barcode 3"
  // columns can be merged into one cell without losing a code.
  extraBarcodes: [
    'extra barcodes', 'extra barcodes optional', 'extra barcode', 'additional barcodes', 'additional barcode',
    'alternate barcode', 'alternative barcode', 'secondary barcode', 'other barcodes',
    'barcode 2', 'barcode2', 'barcode 3', 'barcode3', 'barcodes',
    'الباركود الإضافي', 'باركود إضافي', 'كود إضافي', 'رموز إضافية', 'الباركود 2', 'الباركود 3',
  ],
  nameEn: [
    'name english', 'english name', 'name en', 'nameen', 'item name', 'item name english',
    'product name', 'description', 'name', 'الاسم بالانجليزي', 'الاسم الانجليزي',
    'اسم الصنف بالانجليزي', 'الوصف بالانجليزي',
  ],
  nameAr: [
    'name arabic', 'arabic name', 'name ar', 'namear', 'item name arabic', 'اسم الصنف',
    'الاسم العربي', 'اسم المنتج', 'الوصف', 'الاسم',
  ],
  basePrice: [
    'sale price', 'sales price', 'price', 'unit price', 'retail price', 'base price',
    'sale price sar', 'price sar', 'سعر البيع', 'السعر', 'سعر الوحدة', 'سعر القطعة',
  ],
  costPrice: [
    'cost price', 'purchase price', 'purchase cost', 'cost', 'buying price', 'تكلفة',
    'سعر التكلفة', 'سعر الشراء',
  ],
  vatRate: [
    'vat', 'vat rate', 'vat %', 'vat percent', 'tax rate', 'customer taxes', 'customer tax',
    'ضريبة', 'نسبة الضريبة', 'ضريبة القيمة المضافة',
  ],
  category: [
    'category', 'product category', 'item category', 'group', 'item group', 'تصنيف',
    'مجموعة الصنف', 'المجموعة',
  ],
  itemCategories: [
    'itemcategories', 'item categories', 'item category id', 'itemcategoryid', 'category id',
    'categoryid', 'categoryid optional', 'category code', 'item category code', 'category name', 'category name english',
    'category name arabic', 'فئات الصنف', 'فئة الصنف', 'الفئات', 'كود الفئة', 'رقم الفئة', 'اسم الفئة',
  ],
  unit: [
    'unit', 'uom', 'packing', 'unit of measure', 'وحدة', 'الوحدة', 'وحدة القياس',
  ],
  reorderLevel: [
    'reorder level', 'reorder point', 'min level', 'minimum level', 'minimum',
    'الحد الأدنى', 'مستوى إعادة الطلب', 'نقطة إعادة الطلب',
  ],
  controlledStatus: [
    'controlled', 'controlled status', 'controlled substance', 'prescription status',
    'مخدر', 'مؤثرات عقلية', 'وصف طبي',
  ],
  requiresBatchTracking: [
    'batch tracking', 'track batch', 'requires batch', 'requires batch tracking', 'batch tracked',
    'تتبع الدفعات', 'تتبع الدفعة',
  ],
  // The sample uses the owner's exact spellings (including the missing "p" in requiresrescription
  // and the camel-case SQL names); friendlier variants are accepted from other sheets too.
  requiresExpiryDate: [
    'requires expirydate', 'requires expiry date', 'require expirydate', 'requires expiry',
    'expiry date required', 'expiry required', 'expiry tracking', 'تتبع الصلاحية',
    'يتطلب تاريخ الصلاحية', 'تاريخ صلاحية مطلوب',
  ],
  requiresSerialNumber: [
    'requires serial number', 'require serial number', 'requires serial', 'serial number required',
    'يتطلب رقم تسلسلي', 'رقم تسلسلي مطلوب',
  ],
  requiresPrescription: [
    'requiresrescription', 'requiresprescription', 'requires prescription', 'prescription required',
    'prescription only', 'is prescription only', 'isprescription', 'يتطلب وصفة طبية', 'يصرف بوصفة طبية',
  ],
  isControlledDrug: [
    'iscontrolleddrug', 'controlled drug', 'is controlled', 'دواء خاضع للرقابة',
  ],
  isNarcotic: ['isnarcotic', 'narcotic', 'مخدر'],
  isTemperatureSensitive: [
    'istemperaturesensitive', 'temperature sensitive', 'حساس لدرجة الحرارة',
  ],
  // The owner's sheet uses REGISTRATION_NO. normaliseItemHeader turns it into "registration no",
  // so that exact spelling is the first alias; friendlier ERP exports are accepted too.
  registrationNo: [
    'registration no', 'registration number', 'reg no', 'reg number',
    'sfda registration no', 'sfda registration number',
    'رقم التسجيل', 'رقم تسجيل الدواء', 'رقم تسجيل هيئة الغذاء والدواء',
  ],
  vendorNo: [
    'vendor', 'vendor optional', 'vendor no', 'vendor name', 'preferred vendor', 'المورد', 'اسم المورد',
  ],
  manufacturerNo: [
    'manufactured', 'manufactured optional', 'manufacturer', 'manufacturer no', 'manufacturer name',
    'company', 'الشركة المصنعة', 'الشركة',
  ],
};

export type ItemColumnMapping = Partial<Record<ItemImportField, string>>;

export type ItemImportStatus = 'create' | 'update' | 'error';

// The shape sent to POST /api/items/import. `id` is deliberately absent: the server owns the SQL
// primary key. A supplied `itemNo` is only an optional sheet value used to build a generated code;
// the server still decides the final identity.
export interface ItemScientificMaterialPayloadRow {
  materialId: number;
  strengthValue?: number;
  strengthUnit?: string;
  sequence: number;
  // Catalogue-sync denormalized fields (server ignores them on import).
  materialCode?: string;
  nameEn?: string;
  nameAr?: string;
}

export interface ItemImportPayloadRow {
  preferredId?: string;
  // Blank in the sheet means "let the server assign a cosmetic code from the item number". The
  // preview keeps it blank so the owner is not shown a number that another branch might already use.
  barcode: string;
  autoBarcode?: boolean;
  // Item No / GTIN are optional sheet columns. A generated code is copied into both on the server.
  itemNo?: number;
  // Generated itm-N code from the shared master. Sent back by the server on boot sync; never
  // supplied by the Excel sheet.
  itemCode?: string;
  // Legacy pack GTIN column: a real code preserves it, explicit null clears it in SQL
  // (Item Master sync-out always sends one or the other - absent would leave a deleted
  // GTIN 2 in the column to resurrect on reopen).
  gtin?: string | null;
  // Other codes printed on the same pack: either from the Extra Barcodes column or from later rows
  // with the same English name. The server mirrors them into ItemBarcodes for every branch.
  barcodes?: string[];
  nameEn: string;
  nameAr: string;
  unit: string;
  // Optional dbo.Units link. Imported sheets carry text only, so the server resolves it to this id
  // using the current code, bilingual name and legacy aliases before writing dbo.items.
  unitId?: number | null;
  category: string;
  // Resolved from the Categories column; the canonical English name is written to `category`.
  categoryId?: number;
  basePrice: number;
  // Optional cost from the Excel sheet; written to dbo.items.costPrice (Item Master default cost).
  costPrice?: number | null;
  vatRate: number;
  requiresBatchTracking: boolean;
  // Six optional item-master switches from legacy sheets. A blank cell keeps an existing SQL value
  // on update and falls back to the database default on create. `hasExpiry` is the frontend name for
  // the "requires ExpiryDate" column (SQL requiresExpiryDate). Active and taxable are not columns:
  // they are derived below and always sent explicitly.
  hasExpiry?: boolean;
  requiresSerialNumber?: boolean;
  requiresPrescription?: boolean;
  isControlledDrug?: boolean;
  isNarcotic?: boolean;
  isTemperatureSensitive?: boolean;
  reorderLevel: number;
  controlledStatus?: ControlledStatus | null;
  isTaxable: boolean;
  isActive: boolean;
  // Optional item-master metadata from the owner's sheet. Blank text cells migrate as "None" so
  // every terminal shows the same value; numeric fields keep their zero defaults.
  registrationNo?: string;
  vendorNo?: string;
  manufacturerNo?: string;
  // Scientific-material links: present (possibly empty) replaces the item's links in SQL;
  // absent leaves them untouched (Excel imports never send this field).
  scientificMaterials?: ItemScientificMaterialPayloadRow[];
  // Multi-level pack ladder (1 box = boxSize strips, 1 strip = stripSize tablets): present
  // replaces the SQL ladder and explicit null clears it; absent (Excel rows) leaves it
  // untouched. The Item Master form always sends it - collapsing it here is what made the
  // ladder vanish on save.
  pack?: PackConfig | null;
}

export interface ItemImportRow extends ItemImportPayloadRow {
  row: number; // 1-based file row, including the header, so the owner can find it in Excel
  status: ItemImportStatus;
  note?: string;
}

export interface ItemImportPlan {
  rows: ItemImportRow[];
  create: number;
  update: number;
  errors: number;
  apply: ItemImportPayloadRow[];
}

const FALSE_VALUES = new Set([
  'no', 'false', '0', 'n', 'off', 'inactive', 'discontinued', 'disabled',
  'لا', 'غير نشط', 'موقف', 'متوقف', 'غير مفعل',
]);
const TRUE_VALUES = new Set(['yes', 'true', '1', 'y', 'on', 'active', 'نعم', 'نشط', 'مفعل']);

export function normaliseItemHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[()%]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function arabicDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function numberFrom(value: string): number {
  const cleaned = arabicDigits(value)
    .replace(/[٬,\sSARsar%٪]/g, '')
    .replace(/[٫]/g, '.');
  // Spreadsheet apps sometimes store a numeric code as a float ("6281007320014.0").
  const numeric = /^(\d+)\.0+$/.exec(cleaned);
  return Number(numeric ? numeric[1] : cleaned);
}

function cell(row: Record<string, unknown>, column?: string): string {
  if (!column) return '';
  const value = row[column];
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

// Item No is an internal identifier, not a price: no thousands separators, no decimals, no text.
// NaN means the cell was filled with something the item master cannot store.
function parseItemNumber(value: string): number | undefined {
  const text = arabicDigits(value).trim();
  if (!text) return undefined;
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > MAX_ITEM_NO) return Number.NaN;
  return parsed;
}

// Excel turns long numeric-looking barcodes into strings like "6.9442E+12" when the column is
// General. Expand that back to the full integer using string arithmetic (not Number.toString, which
// can round long codes). Fractional exponents stay invalid so the preview can tell the owner to
// format the column as Text instead of silently importing a truncated barcode.
export function normaliseBarcodeCell(value: string): string {
  const cleaned = arabicDigits(value).replace(/^\u0027/, '').replace(/\s+/g, '');
  const scientific = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(cleaned);
  if (!scientific) {
    // Spreadsheet apps also write numeric codes as "6281007320014.0".
    return /^(\d+)\.0+$/.exec(cleaned)?.[1] ?? cleaned;
  }

  const [, whole, fraction = '', exponentText] = scientific;
  const exponent = Number(exponentText);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 32) return cleaned;

  const digits = whole + fraction;
  const decimalPoint = whole.length + exponent;
  let expanded: string;
  if (decimalPoint <= 0) expanded = `0.${'0'.repeat(-decimalPoint)}${digits}`;
  else if (decimalPoint >= digits.length) expanded = digits + '0'.repeat(decimalPoint - digits.length);
  else expanded = `${digits.slice(0, decimalPoint)}.${digits.slice(decimalPoint)}`;
  return /^(\d+)\.0+$/.exec(expanded)?.[1] ?? expanded;
}

// One cell can carry several alternate codes; the separators cover both Excel habits and the
// Arabic comma. Whitespace is removed inside normaliseBarcodeCell, so "77777770585; 77777770586"
// and "77777770585;77777770586" behave the same.
const EXTRA_BARCODE_SEPARATORS = /[;|،,]+/;

function extraBarcodesFromCell(value: string): string[] {
  if (!value.trim()) return [];
  return value
    .split(EXTRA_BARCODE_SEPARATORS)
    .map((code) => normaliseBarcodeCell(code))
    .filter((code) => code !== '');
}

// The owner's sheets repeat one product on several lines, each line with its own printed barcode.
// English name is the merge key (confirmed with the owner); case and repeated spaces are ignored so
// "AL SHAROUQ  LOOFA" and "al sharouq loofa" stay one item.
function itemNameKey(nameEn: string): string {
  return nameEn.trim().replace(/\s+/g, ' ').toLowerCase();
}

function appendNote(existing: string | undefined, addition?: string): string | undefined {
  if (!addition) return existing;
  return existing ? `${existing} ${addition}` : addition;
}

export function detectItemColumns(headers: string[]): ItemColumnMapping {
  const byNormalised = new Map(headers.map((header) => [normaliseItemHeader(header), header]));
  const mapping: ItemColumnMapping = {};
  for (const field of ITEM_IMPORT_FIELDS) {
    mapping[field] = ITEM_IMPORT_ALIASES[field]
      .map(normaliseItemHeader)
      .map((alias) => byNormalised.get(alias))
      .find((header): header is string => header !== undefined);
  }
  return mapping;
}

function parseBoolean(value: string, fallback: boolean): boolean {
  const text = value.trim().toLowerCase();
  if (!text) return fallback;
  if (FALSE_VALUES.has(text)) return false;
  if (TRUE_VALUES.has(text)) return true;
  return fallback;
}

// Unlike the older batch column (which falls back to its default on an unreadable cell), a typo in
// one of the six optional master switches blocks the file: silently treating "Yess" as blank would
// overwrite a real prescription/narcotic flag on update.
function invalidBooleanCell(value: string): boolean {
  const text = value.trim().toLowerCase();
  return text !== '' && !TRUE_VALUES.has(text) && !FALSE_VALUES.has(text);
}

function optionalBoolean(value: string): boolean | undefined {
  const text = value.trim().toLowerCase();
  if (TRUE_VALUES.has(text)) return true;
  if (FALSE_VALUES.has(text)) return false;
  return undefined;
}

function parseRate(value: string): number {
  const text = arabicDigits(value).trim();
  const isPercent = /[%٪]/.test(text);
  // The owner's ERP exports values like "15 Sales": take the numeric part and ignore the trailing
  // tax-type label instead of treating the whole cell as malformed.
  const match = text.replace(/[٫]/g, '.').match(/[-+]?\d+(?:\.\d+)?/);
  if (!match) return Number.NaN;
  const parsed = Number(match[0]);
  if (!Number.isFinite(parsed)) return Number.NaN;
  // Excel stores 15% either as 0.15 or as the displayed number 15. Both mean the same rate.
  return isPercent || parsed > 1 ? parsed / 100 : parsed;
}

function parseControlled(value: string): ControlledStatus | undefined {
  const text = arabicDigits(value).trim().toLowerCase();
  if (!text || FALSE_VALUES.has(text)) return undefined;
  if (/schedule[\s_-]*a|مخدر/.test(text)) return 'schedule_a';
  if (/schedule[\s_-]*b/.test(text)) return 'schedule_b';
  if (/schedule[\s_-]*c/.test(text)) return 'schedule_c';
  if (/schedule[\s_-]*d/.test(text)) return 'schedule_d';
  if (/schedule[\s_-]*e/.test(text)) return 'schedule_e';
  if (/prescription|وصف طبي|مؤثرات عقلية/.test(text)) return 'prescription';
  return undefined;
}

// Several items can legitimately share a primary barcode when they are cosmetics, so the lookup
// keeps every owner instead of silently keeping the last one.
function localItemsByCode(items: Item[]): Map<string, Item[]> {
  const map = new Map<string, Item[]>();
  for (const item of items) {
    for (const code of itemCodes(item)) {
      const key = code.trim().toLowerCase();
      const owners = map.get(key) ?? [];
      if (!owners.some((owner) => owner.id === item.id)) owners.push(item);
      map.set(key, owners);
    }
  }
  return map;
}

// A shared code is legal only when every holder (including the incoming row) is a cosmetic and the
// code is the PRIMARY barcode of each. GTIN/alias codes never become shared.
function sharedCosmeticPrimary(owners: Item[], incomingCosmetic: boolean, code: string): boolean {
  if (!incomingCosmetic || owners.length === 0) return false;
  return owners.every(
    (owner) => owner.barcode.trim().toLowerCase() === code && isCosmeticItem(owner),
  );
}

function rowError(row: number, note: string, barcode: string): ItemImportRow {
  return {
    row,
    status: 'error',
    note,
    barcode,
    nameEn: '',
    nameAr: '',
    unit: '',
    category: '',
    basePrice: 0,
    vatRate: 0,
    requiresBatchTracking: true,
    reorderLevel: 0,
    isTaxable: false,
    isActive: true,
  };
}

// Builds the full review plan from sheet_to_json rows. The caller may pass a row offset when it
// filtered blank rows before planning; +2 is the normal "header is row 1" case.
export function planItemImport(
  sheetRows: Record<string, unknown>[],
  columns: ItemColumnMapping,
  items: Item[],
  rowOffset = 2,
  rowNumbers?: number[],
  categories: ItemCategory[] = seedItemCategories,
): ItemImportPlan {
  const byCode = localItemsByCode(items);
  const byLocalName = new Map<string, Item>();
  for (const item of items) {
    const nameKey = itemNameKey(item.nameEn);
    if (nameKey && !byLocalName.has(nameKey)) byLocalName.set(nameKey, item);
  }
  // Primary codes claimed by this file. A repeated primary is only legal when every claimant is a
  // cosmetic (the shared printed-code case); a drug conflict is always an error.
  const seen = new Map<string, Array<{ row: number; cosmetic: boolean; nameKey: string }>>();
  // Alternate codes claim a barcode too: a file must never make two items answer to the same code,
  // whether it is printed as a main barcode or in the extra-barcode column.
  const seenExtras = new Map<string, number>();
  // Repeated English names are the same product. The first line supplies the master fields; every
  // later line only contributes its barcode(s), so the file creates one dbo.items row per name.
  const byName = new Map<string, ItemImportRow>();
  const mergedRows = new Map<ItemImportRow, number[]>();
  const rows: ItemImportRow[] = [];

  sheetRows.forEach((sheetRow, index) => {
    const row = rowNumbers?.[index] ?? index + rowOffset;
    const rawBarcode = cell(sheetRow, columns.barcode).replace(/\s+/g, '');
    const barcode = normaliseBarcodeCell(rawBarcode);
    const key = barcode.toLowerCase();
    // A blank barcode is not an error any more: the server assigns an Item No-based cosmetic code
    // and mirrors it into GTIN. Leave the preview blank rather than inventing a number locally.
    const autoBarcode = barcode === '';
    const scientific = /^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(rawBarcode);
    if (!autoBarcode) {
      // A fractional scientific value (e.g. 1.23E-2 -> 0.0123) is not a barcode; the dots allowed by
      // the general barcode validator are for codes, not decimal points.
      if (scientific && !/^\d+$/.test(barcode)) {
        rows.push(rowError(
          row,
          'Barcode was shown in scientific notation with decimals. Format the Excel column as Text and re-enter the full digits.',
          barcode,
        ));
        return;
      }
      if (!isValidBarcode(barcode)) {
        rows.push(rowError(row, 'Barcode must be 4-32 letters, digits, dots, dashes, @ or underscores.', barcode));
        return;
      }
      const extraRow = seenExtras.get(key);
      if (extraRow !== undefined) {
        rows.push(rowError(row, `Barcode already used as an extra code on row ${extraRow}.`, barcode));
        return;
      }
    }

    const itemNo = parseItemNumber(cell(sheetRow, columns.itemNo));
    if (Number.isNaN(itemNo)) {
      rows.push(rowError(row, 'Item No must be a positive whole number.', barcode));
      return;
    }
    const gtin = cell(sheetRow, columns.gtin);
    if (gtin.length > 32) {
      rows.push(rowError(row, 'GTIN is longer than 32 characters.', barcode));
      return;
    }

    const nameEn = cell(sheetRow, columns.nameEn);
    const nameAr = cell(sheetRow, columns.nameAr);
    if (!nameEn) {
      rows.push(rowError(row, 'English name is missing (map the Name column).', barcode));
      return;
    }
    if (nameEn.length > 150 || nameAr.length > 150) {
      rows.push(rowError(row, 'A name is longer than 150 characters.', barcode));
      return;
    }
    const nameKey = itemNameKey(nameEn);

    // Category resolves before duplicate checks: whether two rows may share a printed code depends
    // on the incoming item's classification.
    const itemCategoriesCell = cell(sheetRow, columns.itemCategories);
    const matchedCategory = resolveItemCategory(itemCategoriesCell, categories);
    if (itemCategoriesCell && !matchedCategory && !isIgnoredItemCategoryValue(itemCategoriesCell)) {
      rows.push(rowError(
        row,
        `CategoryID value "${itemCategoriesCell}" is not in the category master.`,
        barcode,
      ));
      return;
    }
    const category = matchedCategory
      ? itemCategoryLabel(matchedCategory)
      : cell(sheetRow, columns.category) || ITEM_IMPORT_NONE;
    if (category.length > 100) {
      rows.push(rowError(row, 'Category is longer than 100 characters.', barcode));
      return;
    }
    const incomingCosmetic = isCosmeticItem({
      categoryId: matchedCategory?.categoryId,
      category,
    });

    if (!autoBarcode) {
      const claims = seen.get(key) ?? [];
      // Different names sharing a primary code need two cosmetics. A repeated name is the SAME item
      // and is handled by the merge step below, which rejects a repeated code explicitly.
      const clash = claims.find(
        (claim) => claim.nameKey !== nameKey && (!claim.cosmetic || !incomingCosmetic),
      );
      if (clash) {
        rows.push(rowError(row, `Barcode already used on row ${clash.row}.`, barcode));
        return;
      }
      claims.push({ row, cosmetic: incomingCosmetic, nameKey });
      seen.set(key, claims);
    }

    // Resolve the local item this row updates. A normal code has one owner. A shared cosmetic
    // primary can have several: the same English name (or Item No) identifies which one is being
    // edited, otherwise the row is a new cosmetic item that prints the same code.
    const owners = autoBarcode ? [] : byCode.get(key) ?? [];
    const matchedOwner = owners.find(
      (owner) =>
        (byLocalName.get(nameKey)?.id === owner.id) ||
        (itemNo !== undefined && owner.itemNo === itemNo),
    );
    let existing: Item | undefined;
    if (owners.length === 1) {
      const owner = owners[0];
      // A cosmetic product may print the same primary code as another product. When the names
      // differ, this row is a new product, not a rename of the existing one.
      const sharedPrimary =
        owner.barcode.trim().toLowerCase() === key &&
        isCosmeticItem(owner) &&
        incomingCosmetic &&
        itemNameKey(owner.nameEn) !== nameKey;
      existing = sharedPrimary ? undefined : owner;
    } else if (owners.length > 1) {
      if (matchedOwner) {
        existing = matchedOwner;
      } else if (!sharedCosmeticPrimary(owners, incomingCosmetic, key)) {
        rows.push(rowError(
          row,
          `Barcode ${barcode} is already used by more than one item and cannot be resolved safely.`,
          barcode,
        ));
        return;
      }
    }
    // Editing one of several cosmetic holders must not turn it into a drug while another cosmetic
    // still prints the same primary code.
    if (existing) {
      const otherOwners = owners.filter((owner) => owner.id !== existing!.id);
      if (otherOwners.length > 0 && !sharedCosmeticPrimary(otherOwners, incomingCosmetic, key)) {
        rows.push(rowError(
          row,
          `Barcode ${barcode} is shared with another cosmetic item; keep both items cosmetics or give this one a unique code.`,
          barcode,
        ));
        return;
      }
    }

    const barcodes = extraBarcodesFromCell(cell(sheetRow, columns.extraBarcodes));
    const claimed = new Set<string>(autoBarcode ? [] : [key]);
    for (const extra of barcodes) {
      const extraKey = extra.toLowerCase();
      if (!isValidBarcode(extra)) {
        rows.push(rowError(
          row,
          `Extra barcode "${extra}" must be 4-32 letters, digits, dots, dashes, @ or underscores.`,
          barcode,
        ));
        return;
      }
      if (claimed.has(extraKey)) {
        rows.push(rowError(
          row,
          `Extra barcode "${extra}" is the main barcode or is listed twice on this row.`,
          barcode,
        ));
        return;
      }
      const claim = seen.get(extraKey)?.[0];
      const ownerRow = claim?.row ?? seenExtras.get(extraKey);
      if (ownerRow !== undefined) {
        rows.push(rowError(row, `Barcode "${extra}" is already used on row ${ownerRow}.`, barcode));
        return;
      }
      // Extra codes are never shared, not even between cosmetics.
      const foreignOwner = (byCode.get(extraKey) ?? []).find((owner) => owner.id !== existing?.id);
      if (foreignOwner) {
        rows.push(rowError(row, `Extra barcode "${extra}" already belongs to ${foreignOwner.nameEn}.`, barcode));
        return;
      }
      claimed.add(extraKey);
      seenExtras.set(extraKey, row);
    }

    const registrationNo = cell(sheetRow, columns.registrationNo);
    const vendorNo = cell(sheetRow, columns.vendorNo);
    const manufacturerNo = cell(sheetRow, columns.manufacturerNo);
    // sfdaRegistrationNo is NVARCHAR(50), but the Item Master form stops at 40; blocking a longer
    // value here keeps an imported row editable on the form instead of failing validation later.
    if (registrationNo.length > 40) {
      rows.push(rowError(row, 'Registration number is longer than 40 characters.', barcode));
      return;
    }
    if (vendorNo.length > 50 || manufacturerNo.length > 50) {
      rows.push(rowError(row, 'Vendor or Manufactured is longer than 50 characters.', barcode));
      return;
    }

    const rawPrice = cell(sheetRow, columns.basePrice);
    const basePrice = rawPrice ? numberFrom(rawPrice) : 0;
    if (!Number.isFinite(basePrice) || basePrice < 0) {
      rows.push(rowError(row, 'Sale price must be 0 or more.', barcode));
      return;
    }

    // Cost price is optional. A supplied value goes to the item master so receiving can prefill it;
    // a blank cell leaves an existing SQL value alone (or NULL on create).
    const rawCost = cell(sheetRow, columns.costPrice);
    const costPrice = rawCost ? numberFrom(rawCost) : undefined;
    if (costPrice !== undefined && (!Number.isFinite(costPrice) || costPrice < 0)) {
      rows.push(rowError(row, 'Cost price must be 0 or more.', barcode));
      return;
    }

    const rawVat = cell(sheetRow, columns.vatRate);
    const vatRate = rawVat ? parseRate(rawVat) : 0;
    if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 1) {
      rows.push(rowError(row, 'VAT must be between 0% and 100%.', barcode));
      return;
    }

    const rawReorder = cell(sheetRow, columns.reorderLevel);
    const reorderLevel = rawReorder ? numberFrom(rawReorder) : 0;
    if (!Number.isInteger(reorderLevel) || reorderLevel < 0) {
      rows.push(rowError(row, 'Reorder level must be a whole number of 0 or more.', barcode));
      return;
    }

    const flagCells: Array<[string, string]> = [
      ['requires ExpiryDate', cell(sheetRow, columns.requiresExpiryDate)],
      ['requires Serial Number', cell(sheetRow, columns.requiresSerialNumber)],
      ['requiresrescription', cell(sheetRow, columns.requiresPrescription)],
      ['isControlledDrug', cell(sheetRow, columns.isControlledDrug)],
      ['isNarcotic', cell(sheetRow, columns.isNarcotic)],
      ['isTemperatureSensitive', cell(sheetRow, columns.isTemperatureSensitive)],
    ];
    const invalidFlag = flagCells.find(([, value]) => invalidBooleanCell(value));
    if (invalidFlag) {
      rows.push(rowError(row, `${invalidFlag[0]} must be Yes or No.`, barcode));
      return;
    }

    const priceNote = rawPrice ? undefined : 'No price column/value — imported at 0.';
    const target = byName.get(nameKey);
    if (target) {
      // A repeated name is not a second item. Its data fields are ignored; only its codes are
      // attached to the first row, which keeps one item master and one stock ledger per product.
      if (existing && (!target.preferredId || existing.id !== target.preferredId)) {
        rows.push(rowError(row, `Barcode ${barcode} already belongs to ${existing.nameEn}.`, barcode));
        return;
      }
      const claimed = new Set<string>([
        target.barcode.toLowerCase(),
        ...(target.barcodes ?? []).map((code) => code.toLowerCase()),
      ]);
      for (const code of [...(autoBarcode ? [] : [barcode]), ...barcodes]) {
        const codeKey = code.toLowerCase();
        if (claimed.has(codeKey)) {
          rows.push(rowError(row, `Barcode ${code} is already listed on row ${target.row}.`, barcode));
          return;
        }
        const foreignOwner = (byCode.get(codeKey) ?? []).find(
          (owner) => !target.preferredId || owner.id !== target.preferredId,
        );
        if (foreignOwner) {
          rows.push(rowError(row, `Barcode ${code} already belongs to ${foreignOwner.nameEn}.`, barcode));
          return;
        }
        claimed.add(codeKey);
        target.barcodes = [...(target.barcodes ?? []), code];
        if (codeKey !== key) seenExtras.set(codeKey, row);
      }
      const sources = [...(mergedRows.get(target) ?? []), row];
      mergedRows.set(target, sources);
      target.note = appendNote(
        target.note,
        `Rows ${sources.join(', ')} have the same English name; their barcodes are aliases on this item.`,
      );
      return;
    }

    const autoNote = autoBarcode
      ? 'Barcode was blank; the server will assign an Item No-based cosmetic code and copy it to GTIN.'
      : undefined;
    const newRow: ItemImportRow = {
      row,
      status: existing ? 'update' : 'create',
      preferredId: existing?.id,
      barcode,
      autoBarcode,
      itemNo,
      // A blank GTIN is a real item-master text field, so it migrates as "None" too. For a generated
      // barcode the server overwrites this with the cosmetic code.
      gtin: autoBarcode ? undefined : gtin || ITEM_IMPORT_NONE,
      barcodes: barcodes.length > 0 ? barcodes : undefined,
      nameEn,
      nameAr: nameAr || ITEM_IMPORT_NONE,
      unit: cell(sheetRow, columns.unit) || ITEM_IMPORT_NONE,
      category,
      categoryId: matchedCategory?.categoryId,
      basePrice: Math.round((basePrice + Number.EPSILON) * 1000) / 1000,
      costPrice: costPrice === undefined ? undefined : Math.round((costPrice + Number.EPSILON) * 1000) / 1000,
      vatRate: Math.round((vatRate + Number.EPSILON) * 10000) / 10000,
      requiresBatchTracking: parseBoolean(cell(sheetRow, columns.requiresBatchTracking), true),
      hasExpiry: optionalBoolean(cell(sheetRow, columns.requiresExpiryDate)),
      requiresSerialNumber: optionalBoolean(cell(sheetRow, columns.requiresSerialNumber)),
      requiresPrescription: optionalBoolean(cell(sheetRow, columns.requiresPrescription)),
      isControlledDrug: optionalBoolean(cell(sheetRow, columns.isControlledDrug)),
      isNarcotic: optionalBoolean(cell(sheetRow, columns.isNarcotic)),
      isTemperatureSensitive: optionalBoolean(cell(sheetRow, columns.isTemperatureSensitive)),
      reorderLevel,
      controlledStatus: parseControlled(cell(sheetRow, columns.controlledStatus)),
      // Derived, never read from a column: the sample omits switch columns and the server enforces
      // the same rule for direct POSTs.
      isTaxable: isTaxableFromVatRate(vatRate),
      isActive: true,
      // Blank text fields migrate as the literal "None" so every terminal sees the same value.
      registrationNo: registrationNo || ITEM_IMPORT_NONE,
      vendorNo: vendorNo || ITEM_IMPORT_NONE,
      manufacturerNo: manufacturerNo || ITEM_IMPORT_NONE,
      note: appendNote(priceNote, autoNote),
    };
    rows.push(newRow);
    byName.set(nameKey, newRow);
  });

  const apply = rows
    .filter((row): row is ItemImportRow & { status: 'create' | 'update' } => row.status !== 'error')
    .map(({
      preferredId, barcode, autoBarcode, itemNo, gtin, barcodes, nameEn, nameAr, unit, category,
      categoryId, basePrice, costPrice, vatRate, requiresBatchTracking, hasExpiry, requiresSerialNumber,
      requiresPrescription, isControlledDrug, isNarcotic, isTaxable, isTemperatureSensitive,
      reorderLevel, controlledStatus, isActive, registrationNo, vendorNo, manufacturerNo,
    }) => ({
      preferredId,
      barcode,
      autoBarcode,
      itemNo,
      gtin,
      barcodes,
      nameEn,
      nameAr,
      unit,
      category,
      categoryId,
      basePrice,
      costPrice,
      vatRate,
      requiresBatchTracking,
      hasExpiry,
      requiresSerialNumber,
      requiresPrescription,
      isControlledDrug,
      isNarcotic,
      isTaxable,
      isTemperatureSensitive,
      reorderLevel,
      controlledStatus,
      isActive,
      registrationNo,
      vendorNo,
      manufacturerNo,
    }));

  return {
    rows,
    create: rows.filter((row) => row.status === 'create').length,
    update: rows.filter((row) => row.status === 'update').length,
    errors: rows.filter((row) => row.status === 'error').length,
    apply,
  };
}

// Local item -> import payload for the Item Master sync-out queue. The Item Master form used
// to save only into this terminal's localStorage, so extra barcodes never reached
// dbo.ItemBarcodes (or any other terminal). The queued payload goes through the same
// POST /api/items/import writer as the Excel dialog, so validation, alias replacement,
// legacy dbo.item sync and conflict checks all behave identically. `preferredId` is the
// existing legacy id for edits of SQL-backed items; new items leave it undefined and adopt
// the server-assigned identity from the response (see importedRecordToItem).
export function itemToImportPayload(item: Item, preferredId?: string): ItemImportPayloadRow {
  const barcode = item.barcode.trim();
  return {
    preferredId,
    barcode,
    autoBarcode: barcode === '' || undefined,
    itemNo: item.itemNo !== undefined && item.itemNo > 0 ? Math.trunc(item.itemNo) : undefined,
    // Explicit clear when there is no usable GTIN (including the literal "None"
    // placeholder): absent would keep the stale SQL value on update.
    gtin: item.gtin?.trim() && item.gtin.trim().toLowerCase() !== 'none' ? item.gtin.trim() : null,
    // Present (possibly empty) whenever the local item carries an alias list, so removing
    // every extra barcode in the form clears the SQL aliases instead of leaving them stale.
    // Items predating alias support have no list and keep their server aliases untouched.
    barcodes: item.barcodes ? item.barcodes.map((code) => code.trim()).filter(Boolean) : undefined,
    nameEn: item.nameEn,
    nameAr: item.nameAr ?? '',
    unit: item.unit ?? '',
    unitId: item.unitId ?? undefined,
    category: item.category ?? '',
    categoryId: item.categoryId ?? undefined,
    basePrice: item.basePrice ?? 0,
    costPrice: item.costPrice ?? undefined,
    vatRate: item.vatRate ?? 0,
    requiresBatchTracking: item.requiresBatchTracking ?? true,
    hasExpiry: item.hasExpiry,
    requiresSerialNumber: item.requiresSerialNumber,
    requiresPrescription: item.requiresPrescription,
    isControlledDrug: item.isControlledDrug,
    isNarcotic: item.isNarcotic,
    isTemperatureSensitive: item.isTemperatureSensitive,
    reorderLevel: item.reorderLevel ?? 0,
    controlledStatus: item.controlledStatus ?? null,
    isTaxable: isTaxableFromVatRate(item.vatRate ?? 0),
    isActive: true,
    registrationNo: item.registrationNo || undefined,
    vendorNo: item.vendorNo || undefined,
    manufacturerNo: item.manufacturerNo || undefined,
    // Always sent (null = no ladder) so a ladder removed on the form clears SQL instead of
    // surviving as the previous value on every terminal.
    pack: item.pack ? { ...item.pack } : null,
    // Present whenever the local item carries a link list (possibly empty = clear all links),
    // mirroring the alias-list contract above.
    scientificMaterials: item.scientificMaterials
      ? item.scientificMaterials.map((link) => ({
        materialId: link.materialId,
        strengthValue: link.strengthValue ?? undefined,
        strengthUnit: link.strengthUnit ?? undefined,
        sequence: link.sequence,
      }))
      : undefined,
  };
}

// Server-returned import row -> local catalogue item. The server owns the generated cosmetic
// code and its Item No, so adopting its identity keeps every terminal on the same row.
export function importedRecordToItem(record: ItemImportPayloadRow & { id: string }): Item {
  return {
    id: record.id,
    barcode: record.barcode,
    itemNo: record.itemNo,
    gtin: record.gtin ?? undefined,
    barcodes: record.barcodes ?? [],
    nameAr: record.nameAr,
    nameEn: record.nameEn,
    unit: record.unit,
    category: record.category,
    categoryId: record.categoryId,
    basePrice: record.basePrice,
    costPrice: record.costPrice ?? undefined,
    vatRate: record.vatRate,
    requiresBatchTracking: record.requiresBatchTracking,
    // The server is authoritative for these item-master switches; blank cells come back
    // undefined and the store keeps the existing local default instead of inventing a value.
    hasExpiry: record.hasExpiry,
    requiresSerialNumber: record.requiresSerialNumber,
    requiresPrescription: record.requiresPrescription,
    isControlledDrug: record.isControlledDrug,
    isNarcotic: record.isNarcotic,
    isTaxable: record.isTaxable,
    isTemperatureSensitive: record.isTemperatureSensitive,
    reorderLevel: record.reorderLevel,
    controlledStatus: record.controlledStatus ?? undefined,
    isActive: record.isActive,
    registrationNo: record.registrationNo ?? undefined,
    vendorNo: record.vendorNo ?? undefined,
    manufacturerNo: record.manufacturerNo ?? undefined,
    // Server ladder (or null/undefined when cleared/absent) becomes the local ladder.
    pack: record.pack ? { ...record.pack } : undefined,
    scientificMaterials: record.scientificMaterials ?? undefined,
  };
}
