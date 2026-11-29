// Excel item import: resolve free-text Vendor / Manufactured cells to the SQL masters, creating a
// row when the value is not known yet. The item import endpoint is the only writer; a created master
// is snapshotted so a later failure in either catalogue rolls it back with the item rows.
import type { ItemImportInput } from './import.js';
import { nextMasterCode } from '../routes/masterHelpers.js';

type Database = typeof import('../db/prisma.js')['prisma'];

export interface ImportMasterSnapshot {
  kind: 'vendor' | 'manufacturer';
  id: number;
}

interface VendorMasterRow {
  vendorId: number;
  vendorNo: string;
  nameEn: string;
  nameAr: string;
}

interface ManufacturerMasterRow {
  manufacturerId: number;
  manufacturerCode: string;
  nameEn: string;
  nameAr: string;
  legacyCodes?: Array<{ legacyCode: string }>;
}

export interface ResolvedImportMasters {
  // Key is the lower-cased text from the sheet; value is the stable key stored on dbo.items.
  vendors: Map<string, string>;
  manufacturers: Map<string, string>;
  snapshots: ImportMasterSnapshot[];
  createdVendors: number;
  createdManufacturers: number;
}

const VENDOR_NO_PREFIX = 'VEN-';
const MANUFACTURER_CODE_PREFIX = 'MN';
const MANUFACTURER_CODE_WIDTH = 3;
const manufacturerSelect = {
  manufacturerId: true,
  manufacturerCode: true,
  nameEn: true,
  nameAr: true,
} as const;
const textKey = (value: string) => value.trim().toLowerCase();
const isUniqueConflict = (err: unknown): boolean =>
  !!err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === 'P2002';

function distinct(values: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = value?.trim();
    if (!text) continue;
    const key = textKey(text);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

// Name matches keep an existing master from being duplicated when the sheet carries a label instead
// of a code. A stable-key match wins, so "MN003" always resolves to that exact manufacturer. Old
// numeric cells such as "3" resolve through ManufacturerLegacyCodes to the same row.
function vendorMaps(rows: VendorMasterRow[]): { byName: Map<string, string>; byKey: Map<string, string> } {
  const byName = new Map<string, string>();
  const byKey = new Map<string, string>();
  for (const row of rows) {
    byName.set(textKey(row.nameEn), row.vendorNo);
    byName.set(textKey(row.nameAr), row.vendorNo);
  }
  for (const row of rows) byKey.set(textKey(row.vendorNo), row.vendorNo);
  return { byName, byKey };
}

function manufacturerMaps(rows: ManufacturerMasterRow[]): {
  byName: Map<string, string>;
  byKey: Map<string, string>;
  byLegacy: Map<string, string>;
} {
  const byName = new Map<string, string>();
  const byKey = new Map<string, string>();
  const byLegacy = new Map<string, string>();
  for (const row of rows) {
    const code = row.manufacturerCode.trim().toUpperCase();
    byName.set(textKey(row.nameEn), code);
    byName.set(textKey(row.nameAr), code);
    byKey.set(textKey(code), code);
    for (const alias of row.legacyCodes ?? []) byLegacy.set(textKey(alias.legacyCode), code);
  }
  return { byName, byKey, byLegacy };
}

async function nextVendorNo(db: Database): Promise<string> {
  const rows = await db.vendor.findMany({ select: { vendorNo: true } });
  let max = 0;
  const pattern = new RegExp(`^${VENDOR_NO_PREFIX}(\\d+)$`);
  for (const row of rows) {
    const match = pattern.exec(row.vendorNo.trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${VENDOR_NO_PREFIX}${String(max + 1).padStart(6, '0')}`;
}

async function vendorByKey(db: Database, vendorNo: string): Promise<VendorMasterRow | null> {
  return db.vendor.findFirst({
    where: { vendorNo },
    select: { vendorId: true, vendorNo: true, nameEn: true, nameAr: true },
  });
}

async function manufacturerByCode(db: Database, manufacturerCode: string): Promise<ManufacturerMasterRow | null> {
  return db.manufacturer.findFirst({ where: { manufacturerCode }, select: manufacturerSelect });
}

async function manufacturerByLegacyCode(db: Database, legacyCode: string): Promise<ManufacturerMasterRow | null> {
  return db.manufacturer.findFirst({
    where: { legacyCodes: { some: { legacyCode } } },
    select: manufacturerSelect,
  });
}

// Resolve every distinct cell once, before any item write. `None` is a normal master row: the
// owner asked blank text fields to migrate with that value, not to stay NULL.
export async function resolveImportMasters(
  db: Database,
  inputs: ItemImportInput[],
): Promise<ResolvedImportMasters> {
  const vendorValues = distinct(inputs.map((row) => row.vendorNo));
  const manufacturerValues = distinct(inputs.map((row) => row.manufacturerNo));
  const resolved: ResolvedImportMasters = {
    vendors: new Map(), manufacturers: new Map(), snapshots: [],
    createdVendors: 0, createdManufacturers: 0,
  };

  if (vendorValues.length > 0) {
    const found = await db.vendor.findMany({
      where: {
        OR: vendorValues.flatMap((value) => [
          { vendorNo: value }, { nameEn: value }, { nameAr: value },
        ]),
      },
      select: { vendorId: true, vendorNo: true, nameEn: true, nameAr: true },
    });
    const { byName, byKey } = vendorMaps(found);
    for (const value of vendorValues) {
      const key = textKey(value);
      let vendorNo = byKey.get(key) ?? byName.get(key);
      if (!vendorNo) {
        vendorNo = await nextVendorNo(db);
        try {
          const created = await db.vendor.create({
            data: {
              vendorNo,
              typeFlag: 1,
              // The sheet carries one label; write it to both name columns so bilingual screens can
              // display it until the master is edited properly. Phone is required but not in the file.
              nameEn: value,
              nameAr: value,
              phone: '',
            },
            select: { vendorId: true, vendorNo: true, nameEn: true, nameAr: true },
          });
          resolved.snapshots.push({ kind: 'vendor', id: created.vendorId });
          resolved.createdVendors += 1;
        } catch (err) {
          // A concurrent import may have claimed the generated number first. Reuse its row instead
          // of failing the whole file; another error is still fatal.
          if (!isUniqueConflict(err)) throw err;
          const created = await vendorByKey(db, vendorNo);
          if (!created) throw err;
          byKey.set(textKey(created.vendorNo), created.vendorNo);
        }
      }
      resolved.vendors.set(key, vendorNo);
    }
  }

  if (manufacturerValues.length > 0) {
    const found = await db.manufacturer.findMany({
      orderBy: { manufacturerId: 'asc' },
      select: {
        ...manufacturerSelect,
        legacyCodes: { select: { legacyCode: true }, orderBy: { legacyCode: 'asc' } },
      },
    });
    const { byName, byKey, byLegacy } = manufacturerMaps(found);
    const nextCode = nextMasterCode(
      found.map((row) => row.manufacturerCode),
      MANUFACTURER_CODE_PREFIX,
      MANUFACTURER_CODE_WIDTH,
    );
    let nextSuffix = Number(nextCode.slice(MANUFACTURER_CODE_PREFIX.length));

    for (const value of manufacturerValues) {
      const key = textKey(value);
      const numeric = Number(value);
      const numericCell = Number.isInteger(numeric) && numeric > 0 && numeric <= 2_147_483_647;
      let code = byKey.get(key) ?? byName.get(key) ?? (numericCell ? byLegacy.get(key) : undefined);

      if (!code) {
        const candidate = `${MANUFACTURER_CODE_PREFIX}${String(nextSuffix++).padStart(MANUFACTURER_CODE_WIDTH, '0')}`;
        try {
          const created = await db.manufacturer.create({
            data: {
              manufacturerCode: candidate,
              nameEn: value,
              nameAr: value,
              // A numeric cell is an old CompanyNo: keep it as an alias so later sheets that still
              // carry the number resolve to the newly created row instead of creating another one.
              ...(numericCell ? { legacyCodes: { create: { legacyCode: String(numeric) } } } : {}),
            },
            select: manufacturerSelect,
          });
          code = created.manufacturerCode;
          resolved.snapshots.push({ kind: 'manufacturer', id: created.manufacturerId });
          resolved.createdManufacturers += 1;
          found.push({ ...created, legacyCodes: numericCell ? [{ legacyCode: String(numeric) }] : [] });
        } catch (err) {
          // A concurrent import may have claimed the generated code (or the legacy alias) first.
          if (!isUniqueConflict(err)) throw err;
          const byCode = await manufacturerByCode(db, candidate);
          const existing = byCode ?? (numericCell ? await manufacturerByLegacyCode(db, String(numeric)) : null);
          if (!existing) throw err;
          code = existing.manufacturerCode;
        }
      }

      // Reuse this resolution if another cell in the same file names the same row.
      byKey.set(textKey(code), code);
      byName.set(key, code);
      if (numericCell) byLegacy.set(key, code);
      resolved.manufacturers.set(key, code);
    }
  }

  return resolved;
}

export async function rollbackImportMasters(
  db: Database,
  snapshots: ImportMasterSnapshot[],
): Promise<string[]> {
  const errors: string[] = [];
  for (const snapshot of [...snapshots].reverse()) {
    try {
      if (snapshot.kind === 'vendor') await db.vendor.delete({ where: { vendorId: snapshot.id } });
      else await db.manufacturer.delete({ where: { manufacturerId: snapshot.id } });
    } catch (err) {
      errors.push(`${snapshot.kind} ${snapshot.id}: ${String(err)}`);
    }
  }
  return errors;
}
