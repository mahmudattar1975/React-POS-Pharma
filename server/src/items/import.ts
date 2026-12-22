// Validation for the Excel item import. The browser plans the import (column detection, previews,
// duplicate detection) and sends the normalised rows here; these rules run again on the server so a
// direct POST cannot write a malformed row into dbo.items, the single item master.
// '@' is valid in the owner's legacy supplier codes (04694@43983).
const BARCODE_RE = /^[0-9A-Za-z._@-]{4,32}$/;
const CONTROLLED_STATUSES = new Set([
  'prescription',
  'schedule_a',
  'schedule_b',
  'schedule_c',
  'schedule_d',
  'schedule_e',
]);
const MAX_ROWS = 1000;

// Blank TEXT cells migrate as this literal, matching the browser planner. Numbers stay 0; Active is
// always true and taxable is derived from VAT. The other switch cells keep their SQL default/existing
// value.
export const ITEM_IMPORT_NONE = 'None';

// dbo.items.itemNo is DECIMAL(8,0); the browser planner uses the same bound so a sheet cannot pass
// preview validation and then be rejected (or truncated) by SQL.
export const MAX_ITEM_NO = 99_999_999;

const TAXABLE_VAT_RATE = 0.15;

// The importer uses the standard 15% VAT rate as the taxable marker. The browser rounds to the same
// Decimal(6,4) fraction before sending, so 15, 15% and 0.15 all resolve to 0.15 here too.
export function isTaxableFromVatRate(vatRate: number): boolean {
  return Math.abs(vatRate - TAXABLE_VAT_RATE) < 1e-9;
}

// Blank barcodes are replaced by a clearly cosmetic internal code so an item with no printed GTIN
// still has one stable scannable key. The same value is copied to gtin when requested.
export const AUTO_BARCODE_PREFIX = 'ITEM-';
export function autoBarcodeFor(itemNo: number): string {
  return `${AUTO_BARCODE_PREFIX}${String(itemNo).padStart(6, '0')}`;
}

// One scientific-material link row (dbo.ItemScientificMaterials). Present (possibly empty)
// replaces the item's links; absent leaves existing links untouched - same contract as barcodes.
export interface ItemScientificMaterialInput {
  materialId: number;
  strengthValue?: number;
  strengthUnit?: string;
  sequence: number;
}

// Multi-level pack ladder from the Item Master form (dbo.items pack*Size columns):
// 1 carton = cartonSize boxes, 1 box = boxSize strips, 1 strip = stripSize tablets.
export interface ItemPackInput {
  cartonSize: number;
  boxSize: number;
  stripSize: number;
}

export interface ItemImportInput {
  preferredId?: string;
  barcode: string;
  // Set by the browser when the Excel barcode cell was blank. The server reassigns the final code
  // from SQL so every terminal sees the same cosmetic identity.
  autoBarcode?: boolean;
  itemNo?: number;
  // GTIN column: a real code sets it, explicit null clears it (Item Master deletions),
  // absent (Excel rows without the column) leaves the stored value untouched.
  gtin?: string | null;
  // Other printed codes for the same item, stored in the app's ItemBarcodes child table.
  barcodes?: string[];
  nameEn: string;
  nameAr: string;
  unit: string;
  // Optional link to dbo.Units. When absent the route resolves the free-text unit by current code,
  // bilingual name or legacy alias; a blank cell leaves unmatched rows unlinked.
  unitId?: number;
  category: string;
  // Optional link to dbo.Categories. Blank Excel cells leave an existing link untouched.
  categoryId?: number;
  basePrice: number;
  // Optional cost from the Excel sheet; a blank cell keeps the existing SQL value.
  costPrice?: number;
  vatRate: number;
  requiresBatchTracking: boolean;
  // Optional switches from legacy sheets. Undefined means the cell was blank: keep an existing SQL
  // value on update, or use the column default when creating. `hasExpiry` is the frontend/wire name
  // for the "requires ExpiryDate" column (dbo.items.requiresExpiryDate). Active and taxable are
  // derived here and always sent explicitly, even if a direct POST supplies different values.
  hasExpiry?: boolean;
  requiresSerialNumber?: boolean;
  requiresPrescription?: boolean;
  isControlledDrug?: boolean;
  isNarcotic?: boolean;
  isTemperatureSensitive?: boolean;
  reorderLevel: number;
  controlledStatus?: string | null;
  isTaxable: boolean;
  isActive: boolean;
  // Optional item-master metadata. Blank cells stay undefined here; the route applies the shared
  // "None" literal before writing, matching the browser planner.
  registrationNo?: string;
  vendorNo?: string;
  manufacturerNo?: string;
  scientificMaterials?: ItemScientificMaterialInput[];
  // Pack ladder: present object sets it, explicit null clears it, absent (Excel rows)
  // leaves the SQL value untouched - same contract as barcodes/scientificMaterials.
  pack?: ItemPackInput | null;
}

function text(value: unknown, label: string, max: number, required = false): string {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${label} is required.`);
    return '';
  }
  if (typeof value !== 'string') throw new Error(`${label} must be text.`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new Error(`${label} is required.`);
  if (trimmed.length > max) throw new Error(`${label} is too long (max ${max}).`);
  return trimmed;
}

function number(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} must be a number.`);
  return value;
}

function boolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${label} must be true or false.`);
  return value;
}

function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return boolean(value, label);
}

function extraBarcodes(value: unknown, barcode: string, at: (label: string) => string): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new Error(`${at('extra barcodes')} must be an array of codes.`);
  // The browser planner merges every row sharing an English name into one item's alias list
  // with no cap (e.g. 60 nail-polish shades under one name), so the server guard must allow
  // the same groups instead of rejecting a file the preview accepted.
  if (value.length > 100) throw new Error(`${at('extra barcodes')} can contain at most 100 codes.`);

  const seen = new Set<string>([barcode.toLowerCase()]);
  const codes: string[] = [];
  for (const raw of value) {
    const code = text(raw, at('extra barcode'), 32, true);
    if (!BARCODE_RE.test(code)) {
      throw new Error(`${at('extra barcode')} ${code} must be 4-32 letters, digits, dots, dashes, @ or underscores.`);
    }
    const key = code.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`${at('extra barcode')} ${code} is the main barcode or is listed twice.`);
    }
    seen.add(key);
    codes.push(code);
  }
  // An explicitly empty list stays [] so the route replaces (clears) the item's aliases;
  // only an absent field (undefined) leaves existing aliases untouched. The Item Master
  // sync-out sends [] when the user removed every extra barcode in the form.
  return codes;
}

function scientificMaterials(value: unknown, at: (label: string) => string): ItemScientificMaterialInput[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new Error(`${at('scientific materials')} must be an array.`);
  if (value.length > 20) throw new Error(`${at('scientific materials')} can contain at most 20 materials.`);
  const seen = new Set<number>();
  const links: ItemScientificMaterialInput[] = [];
  value.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`${at('scientific material')} ${i + 1} is not an object.`);
    }
    const entry = raw as Record<string, unknown>;
    const materialId = entry.materialId;
    if (typeof materialId !== 'number' || !Number.isInteger(materialId) || materialId <= 0) {
      throw new Error(`${at('scientific material')} ${i + 1} must have a positive whole-number material id.`);
    }
    if (seen.has(materialId)) {
      throw new Error(`${at('scientific material')} ${materialId} is linked twice to the same item.`);
    }
    seen.add(materialId);
    let strengthValue: number | undefined;
    const rawStrength = entry.strengthValue;
    if (rawStrength !== undefined && rawStrength !== null && rawStrength !== '') {
      strengthValue = number(rawStrength, at('strength'));
      if (strengthValue < 0) throw new Error(`${at('strength')} cannot be negative.`);
      strengthValue = Math.round((strengthValue + Number.EPSILON) * 1000) / 1000;
    }
    const strengthUnit = text(entry.strengthUnit, at('strength unit'), 20) || undefined;
    const rawSequence = entry.sequence;
    let sequence = i;
    if (rawSequence !== undefined && rawSequence !== null && rawSequence !== '') {
      if (typeof rawSequence !== 'number' || !Number.isInteger(rawSequence) || rawSequence < 0) {
        throw new Error(`${at('sequence')} must be a whole number of 0 or more.`);
      }
      sequence = rawSequence;
    }
    links.push({ materialId, strengthValue, strengthUnit, sequence });
  });
  return links;
}

function packLadder(value: unknown, at: (label: string) => string): ItemPackInput | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${at('pack ladder')} must be an object with cartonSize, boxSize and stripSize, or null to clear it.`);
  }
  const pack = value as Record<string, unknown>;
  const whole = (raw: unknown, label: string): number => {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 2_147_483_647) {
      throw new Error(`${at(label)} must be a whole number of 1 or more.`);
    }
    return raw;
  };
  if (pack.boxSize === undefined) {
    throw new Error(`${at('pack ladder')} must include strips per box (boxSize).`);
  }
  if (pack.stripSize === undefined) {
    throw new Error(`${at('pack ladder')} must include tablets per strip (stripSize).`);
  }
  return {
    // A blank carton row on the form arrives as cartonSize 1 (ladder stops at the box).
    cartonSize: pack.cartonSize === undefined ? 1 : whole(pack.cartonSize, 'boxes per carton'),
    boxSize: whole(pack.boxSize, 'strips per box'),
    stripSize: whole(pack.stripSize, 'tablets per strip'),
  };
}

function validateRow(raw: unknown, index: number): ItemImportInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Row ${index + 2} is not an object.`);
  }
  const row = raw as Record<string, unknown>;
  const at = (label: string) => `Row ${index + 2}: ${label}`;

  const autoBarcode = row.autoBarcode === undefined ? false : boolean(row.autoBarcode, at('auto barcode'));
  const barcode = text(row.barcode, at('barcode'), 32);
  if (!barcode && !autoBarcode) throw new Error(`${at('barcode')} is required.`);
  if (barcode && !BARCODE_RE.test(barcode)) {
    throw new Error(`${at('barcode')} must be 4-32 letters, digits, dots, dashes, @ or underscores.`);
  }
  const rawItemNo = row.itemNo;
  let itemNo: number | undefined;
  if (rawItemNo !== undefined && rawItemNo !== null && rawItemNo !== '') {
    if (typeof rawItemNo !== 'number' || !Number.isInteger(rawItemNo) || rawItemNo <= 0 || rawItemNo > MAX_ITEM_NO) {
      throw new Error(`${at('item no')} must be a positive whole number up to ${MAX_ITEM_NO}.`);
    }
    itemNo = rawItemNo;
  }
  // The literal "None" is the blank-cell placeholder the Excel planner migrates (see
  // ITEM_IMPORT_NONE): it means "no GTIN", never a scannable code. Normalize it - and an
  // explicit null from the Item Master - to a clear so the placeholder cannot be stored
  // and resurface as a phantom second code. Absent stays undefined (leave untouched).
  const gtinText = row.gtin === null ? null : text(row.gtin, at('gtin'), 32);
  const gtin = gtinText === null || gtinText.toLowerCase() === ITEM_IMPORT_NONE.toLowerCase()
    ? null
    : gtinText || undefined;
  const barcodes = extraBarcodes(row.barcodes, barcode, at);
  const nameEn = text(row.nameEn, at('English name'), 150, true);
  const nameAr = text(row.nameAr, at('Arabic name'), 150);
  const unit = text(row.unit, at('unit'), 100);
  const category = text(row.category, at('category'), 100);

  const rawUnitId = row.unitId;
  let unitId: number | undefined;
  if (rawUnitId !== undefined && rawUnitId !== null && rawUnitId !== '') {
    if (typeof rawUnitId !== 'number' || !Number.isInteger(rawUnitId) || rawUnitId <= 0) {
      throw new Error(`${at('unit id')} must be a positive whole number.`);
    }
    unitId = rawUnitId;
  }

  const rawCategoryId = row.categoryId;
  let categoryId: number | undefined;
  if (rawCategoryId !== undefined && rawCategoryId !== null && rawCategoryId !== '') {
    if (typeof rawCategoryId !== 'number' || !Number.isInteger(rawCategoryId) || rawCategoryId <= 0) {
      throw new Error(`${at('category id')} must be a positive whole number.`);
    }
    categoryId = rawCategoryId;
  }

  const basePrice = number(row.basePrice, at('sale price'));
  if (basePrice < 0) throw new Error(`${at('sale price')} cannot be negative.`);

  const rawCostPrice = row.costPrice;
  let costPrice: number | undefined;
  if (rawCostPrice !== undefined && rawCostPrice !== null && rawCostPrice !== '') {
    costPrice = number(rawCostPrice, at('cost price'));
    if (costPrice < 0) throw new Error(`${at('cost price')} cannot be negative.`);
  }

  const vatRate = number(row.vatRate, at('VAT rate'));
  if (vatRate < 0 || vatRate > 1) throw new Error(`${at('VAT rate')} must be between 0 and 1.`);

  const reorderLevel = number(row.reorderLevel, at('reorder level'));
  if (!Number.isInteger(reorderLevel) || reorderLevel < 0 || reorderLevel > 2_147_483_647) {
    throw new Error(`${at('reorder level')} must be a whole number of 0 or more.`);
  }

  const controlledRaw = row.controlledStatus;
  if (controlledRaw !== undefined && controlledRaw !== null && controlledRaw !== '') {
    if (typeof controlledRaw !== 'string' || !CONTROLLED_STATUSES.has(controlledRaw)) {
      throw new Error(`${at('controlled status')} is not recognised.`);
    }
  }
  const preferredId = row.preferredId === undefined || row.preferredId === null
    ? undefined
    : text(row.preferredId, at('preferred id'), 80, true);
  if (preferredId && !/^[A-Za-z0-9._:-]+$/.test(preferredId)) {
    throw new Error(`${at('preferred id')} contains unsupported characters.`);
  }
  // dbo.items.sfdaRegistrationNo is NVARCHAR(50), but the Item Master form enforces 40 characters;
  // use the stricter limit so an imported value remains editable on that form.
  const registrationNo = text(row.registrationNo, at('registration number'), 40) || undefined;
  const vendorNo = text(row.vendorNo, at('vendor'), 50) || undefined;
  const manufacturerNo = text(row.manufacturerNo, at('manufactured'), 50) || undefined;
  const scientificMaterialsInput = scientificMaterials(row.scientificMaterials, at);
  const packInput = packLadder(row.pack, at);

  return {
    preferredId,
    barcode,
    autoBarcode,
    itemNo,
    gtin,
    barcodes,
    nameEn,
    nameAr,
    unit,
    unitId,
    category,
    categoryId,
    basePrice: Math.round((basePrice + Number.EPSILON) * 1000) / 1000,
    costPrice: costPrice === undefined ? undefined : Math.round((costPrice + Number.EPSILON) * 1000) / 1000,
    vatRate: Math.round((vatRate + Number.EPSILON) * 10000) / 10000,
    requiresBatchTracking: boolean(row.requiresBatchTracking, at('batch tracking')),
    hasExpiry: optionalBoolean(row.hasExpiry, at('requires ExpiryDate')),
    requiresSerialNumber: optionalBoolean(row.requiresSerialNumber, at('requires Serial Number')),
    requiresPrescription: optionalBoolean(row.requiresPrescription, at('requires prescription')),
    isControlledDrug: optionalBoolean(row.isControlledDrug, at('controlled drug')),
    isNarcotic: optionalBoolean(row.isNarcotic, at('narcotic')),
    isTemperatureSensitive: optionalBoolean(row.isTemperatureSensitive, at('temperature sensitive')),
    reorderLevel,
    controlledStatus: controlledRaw ? String(controlledRaw) : null,
    // Derived defaults: a direct POST cannot keep an item inactive or mark a zero-rated item taxable.
    isTaxable: isTaxableFromVatRate(vatRate),
    isActive: true,
    registrationNo,
    vendorNo,
    manufacturerNo,
    scientificMaterials: scientificMaterialsInput,
    pack: packInput,
  };
}

// Cosmetics may legally share a printed primary barcode (the same manufacturer often prints one
// code on several products). Drugs and every other category must stay unique. Keep this allowlist in
// sync with src/utils/itemCategories.ts and the SQL migration's barcode flag.
const COSMETIC_CATEGORY_IDS = new Set([4, 39, 44]);
const COSMETIC_CATEGORY_LABELS = new Set([
  'cosmetics',
  'medicated cosmetics',
  'facial cream',
  'مستحضرات تجميل',
  'مستحضرات تجميل طبية',
  'كريمات الوجه',
]);

export function isCosmeticCategory(
  categoryId: number | null | undefined,
  category: string,
): boolean {
  if (categoryId != null && COSMETIC_CATEGORY_IDS.has(categoryId)) return true;
  const label = category.trim().toLowerCase().replace(/\s+/g, ' ');
  return COSMETIC_CATEGORY_LABELS.has(label);
}

export function isCosmeticImport(item: ItemImportInput): boolean {
  return isCosmeticCategory(item.categoryId, item.category);
}

// Anything the client sends must pass here before a single write happens. Duplicate codes are
// rejected rather than "last row wins" - except repeated PRIMARY barcodes on cosmetic items.
// GTIN and extra/alias codes remain globally unique in every category.
export function validateItemImportBody(body: unknown): { items: ItemImportInput[] } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Expected an object with an items array.');
  }
  const rows = (body as Record<string, unknown>).items;
  if (!Array.isArray(rows)) throw new Error('Expected an items array.');
  if (rows.length === 0) throw new Error('There are no items to import.');
  if (rows.length > MAX_ROWS) throw new Error(`An import can contain at most ${MAX_ROWS} rows.`);

  const items = rows.map(validateRow);
  // Blank barcodes are placeholder values; the server assigns the real code in SQL preflight.
  const primary = new Map<string, ItemImportInput[]>();
  for (const item of items) {
    if (!item.barcode) continue;
    const key = item.barcode.toLowerCase();
    const owners = primary.get(key) ?? [];
    owners.push(item);
    primary.set(key, owners);
  }

  const extras = new Set<string>();
  for (const item of items) {
    for (const code of item.barcodes ?? []) {
      const key = code.toLowerCase();
      // An alias is never shared: it must resolve to exactly one item.
      if (primary.has(key) || extras.has(key)) {
        throw new Error(`Barcode ${code} appears more than once in this import (as a main or extra code).`);
      }
      extras.add(key);
    }
  }

  for (const [code, owners] of primary) {
    if (owners.length > 1 && !owners.every(isCosmeticImport)) {
      throw new Error(`Barcode ${code} appears more than once in this import; only cosmetics may share a primary barcode.`);
    }
  }
  return { items };
}

export function barcodeKey(barcode: string): string {
  return barcode.trim().toLowerCase();
}
