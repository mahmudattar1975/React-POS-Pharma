// Vendor master import from the RATEEL customer / vendor files (D:\RATEEL\vendor.txt and
// D:\RATEEL\CosmatcVendor.txt). Mirrors the corporation (manufacturer) import: the structured
// sheet (CUST_NO / CUST_NAME_A / CUST_NAME_E + the FCODCVN-era helper columns) resolves known
// parties by code or bilingual name, and unknown ones are created with the next sequential
// VEN-##### vendor number. The plain one-column company-name list (CosmatcVendor.txt) is treated as
// name-only rows, which then resolve or create from the names alone. The file is data, not a row
// template: no stock, batches or items are touched here, only the CustVendor master.
import { readFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { nextVendorNo, vendorMaps } from './masters.js';

type Database = typeof import('../db/prisma.js')['prisma'];

export interface CustVendorRow {
  custNo: string;
  nameAr: string;
  nameEn: string;
  vatNumber?: string | null;
  vatType?: number | null;
  creditLimit?: number | null;
  settlementDays?: number | null;
  glnNo?: string | null;
  category?: string | null;
  bonusDiscountSetNo?: number | null;
  limitationSetNo?: number | null;
}

export const CUST_VENDOR_FILE_ENV = 'CUST_VENDOR_FILE';
export const CUST_VENDOR_FILE_DEFAULT = 'D:\\RATEEL\\vendor.txt';

interface VendorMasterRow {
  vendorId: number;
  vendorNo: string;
  nameEn: string;
  nameAr: string;
}

const toIntOrNull = (value: string): number | null => {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
};

const toNumberOrNull = (value: string): number | null => {
  const text = value.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
};

const nullableText = (value: string): string | null => {
  const text = value.trim();
  return text === '' || text === '0' ? null : text;
};

// The RATEEL vendor file is UTF-16 LE with a BOM (FF FE); fall back to UTF-8 for BOM-less / UTF-8 copies.
export function decodeCustVendorText(bytes: Buffer): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const body = bytes.subarray(2);
    const copy = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    return copy.toString('utf16le');
  }
  return bytes.toString('utf8').replace(/^\uFEFF/, '');
}

const normalizeHeaderCell = (cell: string) => cell.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

// Tab-separated CUST_NO / CUST_NAME_A / CUST_NAME_E sheet, or a plain one-column company-name list
// (first line may be a title such as "Vendor"). Columns are resolved by normalized header name.
export function parseCustVendorText(text: string): CustVendorRow[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() !== '');

  const header = (lines[0] ?? '').split('\t').map(normalizeHeaderCell);
  const noIndex = header.indexOf('CUSTNO');
  const arIndex = header.indexOf('CUSTNAMEA');
  const enIndex = header.indexOf('CUSTNAMEE');
  if (noIndex === -1 || arIndex === -1 || enIndex === -1) {
    const first = lines[0]?.trim().toUpperCase().replace(/[^A-Z]/g, '') ?? '';
    const start = first === 'VENDOR' ? 1 : 0;
    const rows: CustVendorRow[] = [];
    for (let i = start; i < lines.length; i += 1) {
      const name = lines[i].trim();
      if (!name) continue;
      rows.push({ custNo: '', nameAr: name, nameEn: name });
    }
    return rows;
  }

  const vatIndex = header.indexOf('VATFILENO');
  const vatTypeIndex = header.indexOf('VATTYPE');
  const creditIndex = header.indexOf('CUSTLIMIT');
  const glnIndex = header.indexOf('GLNNO');
  const categoryIndex = header.indexOf('CUSTCATEGORY');
  const bonusIndex = header.indexOf('BONUSDISCOUNTSETNO');
  const limitationIndex = header.indexOf('LIMITATIONSETNO');
  const settlementIndex = header.indexOf('SETTLEMENDAYS');

  const rows: CustVendorRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = lines[i].split('\t').map((cell) => cell.trim());
    const custNo = cells[noIndex] ?? '';
    if (!custNo) throw new Error(`Cust vendor file row ${i + 1} is missing its CUST_NO.`);
    rows.push({
      custNo,
      nameAr: cells[arIndex] ?? '',
      nameEn: cells[enIndex] ?? '',
      vatNumber: vatIndex >= 0 ? nullableText(cells[vatIndex] ?? '') : null,
      vatType: vatTypeIndex >= 0 ? toIntOrNull(cells[vatTypeIndex] ?? '') : null,
      creditLimit: creditIndex >= 0 ? toNumberOrNull(cells[creditIndex] ?? '') : null,
      settlementDays: settlementIndex >= 0 ? toIntOrNull(cells[settlementIndex] ?? '') : null,
      glnNo: glnIndex >= 0 ? nullableText(cells[glnIndex] ?? '') : null,
      category: categoryIndex >= 0 ? nullableText(cells[categoryIndex] ?? '') : null,
      bonusDiscountSetNo: bonusIndex >= 0 ? toIntOrNull(cells[bonusIndex] ?? '') : null,
      limitationSetNo: limitationIndex >= 0 ? toIntOrNull(cells[limitationIndex] ?? '') : null,
    });
  }
  return rows;
}

export async function readCustVendorFile(filePath: string): Promise<CustVendorRow[]> {
  const bytes = await readFile(filePath);
  return parseCustVendorText(decodeCustVendorText(bytes));
}

export interface CustVendorApplyResult {
  total: number;
  created: number;
  updated: number;
}

// Load the vendor master once, then apply the file's rows in order: reuse the known ones, create the
// unknown ones with the next sequential VEN-##### number. Created rows carry the file's VAT, credit,
// GLN and settlement columns; the party type stays the system default (1 = vendor) until the owner
// corrects it on the Vendors screen.
export async function applyCustVendorRows(
  db: Database,
  rows: CustVendorRow[],
): Promise<CustVendorApplyResult> {
  const found = (await db.vendor.findMany({
    select: { vendorId: true, vendorNo: true, nameEn: true, nameAr: true },
  })) as VendorMasterRow[];

  const { byName, byKey } = vendorMaps(found);
  let created = 0;

  for (const row of rows) {
    const custKey = row.custNo.trim().toLowerCase();
    const nameKeyEn = row.nameEn.trim().toLowerCase();
    const nameKeyAr = row.nameAr.trim().toLowerCase();
    const code =
      byKey.get(custKey) ??
      (nameKeyEn ? byName.get(nameKeyEn) : undefined) ??
      (nameKeyAr ? byName.get(nameKeyAr) : undefined);

    if (code) continue;

    const vendorNo = await nextVendorNo(db);
    const createdRow = await db.vendor.create({
      data: {
        vendorNo,
        typeFlag: 1,
        nameEn: row.nameEn || row.nameAr || row.custNo,
        nameAr: row.nameAr || row.nameEn || row.custNo,
        phone: '',
        vatNumber: row.vatNumber ?? null,
        category: row.category ?? null,
        creditLimit: row.creditLimit ?? null,
        settlementDays: row.settlementDays ?? null,
        vatType: row.vatType ?? null,
        glnNo: row.glnNo ?? null,
        bonusDiscountSetNo: row.bonusDiscountSetNo ?? null,
        limitationSetNo: row.limitationSetNo ?? null,
        notes: null,
      },
      select: { vendorId: true, vendorNo: true, nameEn: true, nameAr: true },
    });
    created += 1;
    byKey.set(custKey, createdRow.vendorNo);
    if (nameKeyEn) byName.set(nameKeyEn, createdRow.vendorNo);
    if (nameKeyAr) byName.set(nameKeyAr, createdRow.vendorNo);
  }

  return { total: rows.length, created, updated: rows.length - created };
}
