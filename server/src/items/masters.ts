// Excel item import: resolve free-text Vendor / Manufactured cells to the SQL masters, creating a
// row when the value is not known yet. The item import endpoint is the only writer; a created master
// is snapshotted so a later failure in either catalogue rolls it back with the item rows.
import type { ItemImportInput } from './import.js';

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
  companyNo: number;
  nameEn: string;
  nameAr: string;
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
// of a number. A stable-key match wins, so "VEN-000001" always resolves to that exact vendor row.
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

function manufacturerMaps(rows: ManufacturerMasterRow[]): { byName: Map<string, string>; byKey: Map<string, string> } {
  const byName = new Map<string, string>();
  const byKey = new Map<string, string>();
  for (const row of rows) {
    const company = String(row.companyNo);
    byName.set(textKey(row.nameEn), company);
    byName.set(textKey(row.nameAr), company);
  }
  for (const row of rows) byKey.set(textKey(String(row.companyNo)), String(row.companyNo));
  return { byName, byKey };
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

async function manufacturerByCompanyNo(db: Database, companyNo: number): Promise<ManufacturerMasterRow | null> {
  return db.manufacturer.findFirst({
    where: { companyNo },
    select: { manufacturerId: true, companyNo: true, nameEn: true, nameAr: true },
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
    const numericValues = manufacturerValues
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0 && value <= 2_147_483_647);
    const found = await db.manufacturer.findMany({
      where: {
        OR: [
          ...numericValues.map((companyNo) => ({ companyNo })),
          ...manufacturerValues.flatMap((value) => [{ nameEn: value }, { nameAr: value }]),
        ],
      },
      select: { manufacturerId: true, companyNo: true, nameEn: true, nameAr: true },
    });
    const { byName, byKey } = manufacturerMaps(found);
    // Reuse duplicate companies if the file ever sends both a name and its numeric key.
    for (const value of manufacturerValues) {
      const key = textKey(value);
      const seller = byName.get(key) ?? byKey.get(key);
      if (seller) byKey.set(key, seller);
    }
    const max = await db.manufacturer.aggregate({ _max: { companyNo: true } });
    let nextCompanyNo = (max._max.companyNo ?? 0) + 1;
    for (const value of manufacturerValues) {
      const key = textKey(value);
      const numeric = Number(value);
      const numericCell = Number.isInteger(numeric) && numeric > 0 && numeric <= 2_147_483_647;
      let companyNo = byKey.get(key);
      if (!companyNo) {
        // A numeric cell is already the stable CompanyNo; a name-like cell needs a new number.
        companyNo = numericCell ? String(numeric) : String(nextCompanyNo++);
        try {
          const created = await db.manufacturer.create({
            data: {
              companyNo: Number(companyNo),
              nameEn: value,
              nameAr: value,
            },
            select: { manufacturerId: true, companyNo: true, nameEn: true, nameAr: true },
          });
          resolved.snapshots.push({ kind: 'manufacturer', id: created.manufacturerId });
          resolved.createdManufacturers += 1;
        } catch (err) {
          if (!isUniqueConflict(err)) throw err;
          const existing = await manufacturerByCompanyNo(db, Number(companyNo));
          if (!existing) throw err;
          companyNo = String(existing.companyNo);
        }
      }
      resolved.manufacturers.set(key, companyNo);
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
