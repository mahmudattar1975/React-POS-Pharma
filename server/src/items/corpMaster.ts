// Manufacturer master import from the owner's RATEEL corporation file (D:\RATEEL\Corp.txt).
//
// The sheet is a plain three-column tab-separated list - CORP_NO, CORP_NAME_A (Arabic) and
// CORP_NAME_E (English) - saved as UTF-16 LE with a BOM. Every row is one manufacturer: the numeric
// CORP_NO is kept as the legacy CompanyNo alias while the row itself gets a fresh sequential
// MN### CompanyNo, mirroring how the Excel item import treats numeric Manufactured cells.
//
// Unknown companies are created; companies already known (by stable code, legacy alias or bilingual
// name) are reused, never duplicated. The file is data, not a row template: no stock, batches or items
// are touched here, only the Manufacturers master.
import { readFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { manufacturerMaps } from './masters.js';
import { nextMasterCode } from '../routes/masterHelpers.js';

type Database = typeof import('../db/prisma.js')['prisma'];

export interface CorpMasterRow {
  corpNo: string;
  nameAr: string;
  nameEn: string;
}

interface ManufacturerLookupRow {
  manufacturerId: number;
  companyNo: string;
  nameEn: string;
  nameAr: string;
  legacyCodes?: Array<{ legacyCode: string }>;
}

export const CORP_MASTER_FILE_ENV = 'CORP_FILE_PATH';
export const CORP_MASTER_FILE_DEFAULT = 'D:\\RATEEL\\Corp.txt';

const MANUFACTURER_CODE_PREFIX = 'MN';
const MANUFACTURER_CODE_WIDTH = 3;

const manufacturerSelect = {
  manufacturerId: true,
  companyNo: true,
  nameEn: true,
  nameAr: true,
} as const;

const isUniqueConflict = (err: unknown): boolean =>
  !!err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === 'P2002';

const isNumericCorpNo = (value: string): boolean => /^\d+$/.test(value.trim()) && Number(value) > 0;

// The RATEEL sheet is UTF-16 LE with a BOM (FF FE); fall back to UTF-8 for BOM-less / UTF-8 copies.
export function decodeCorpMasterText(bytes: Buffer): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const body = bytes.subarray(2);
    const copy = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    return copy.toString('utf16le');
  }
  return bytes.toString('utf8').replace(/^\uFEFF/, '');
}

// Tab-separated CORP_NO / CORP_NAME_A / CORP_NAME_E sheet. Columns are resolved by header name so a
// reordered sheet still imports; blank lines are skipped and the BOM is stripped before splitting.
export function parseCorpMasterText(text: string): CorpMasterRow[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() !== '');

  const header = (lines[0] ?? '').split('\t').map((cell) => cell.trim().toUpperCase());
  const noIndex = header.indexOf('CORP_NO');
  const arIndex = header.indexOf('CORP_NAME_A');
  const enIndex = header.indexOf('CORP_NAME_E');
  if (noIndex === -1 || arIndex === -1 || enIndex === -1) {
    throw new Error(
      `Corp file header must contain CORP_NO, CORP_NAME_A and CORP_NAME_E; got: ${lines[0] ?? ''}`,
    );
  }

  const rows: CorpMasterRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = lines[i].split('\t').map((cell) => cell.trim());
    const corpNo = cells[noIndex] ?? '';
    if (!corpNo) throw new Error(`Corp file row ${i + 1} is missing its CORP_NO.`);
    rows.push({ corpNo, nameAr: cells[arIndex] ?? '', nameEn: cells[enIndex] ?? '' });
  }
  return rows;
}

export async function readCorpMasterFile(filePath: string): Promise<CorpMasterRow[]> {
  const bytes = await readFile(filePath);
  return parseCorpMasterText(decodeCorpMasterText(bytes));
}

export interface CorpMasterApplyResult {
  // Number of data rows found in the file.
  total: number;
  // Rows that created a new Manufacturers master row.
  created: number;
  // Rows that matched an existing master (code / alias / name) instead of creating a duplicate.
  updated: number;
}

// Load every manufacturer once, then apply the file's rows in order: reuse the known ones, create the
// unknown ones with the next sequential MN### code. Created rows register their numeric CORP_NO as a
// legacy alias so later sheets or item rows carrying the old number resolve to the same company.
export async function applyCorpMasterRows(
  db: Database,
  rows: CorpMasterRow[],
): Promise<CorpMasterApplyResult> {
  const found = (await db.manufacturer.findMany({
    orderBy: { manufacturerId: 'asc' },
    select: {
      ...manufacturerSelect,
      legacyCodes: { select: { legacyCode: true }, orderBy: { legacyCode: 'asc' } },
    },
  })) as ManufacturerLookupRow[];

  const { byName, byKey, byLegacy } = manufacturerMaps(found);
  let created = 0;

  for (const row of rows) {
    const corpKey = row.corpNo.trim().toLowerCase();
    const numeric = isNumericCorpNo(row.corpNo);
    const nameKeyEn = row.nameEn.trim().toLowerCase();
    const nameKeyAr = row.nameAr.trim().toLowerCase();
    const code =
      byKey.get(corpKey) ??
      (nameKeyEn ? byName.get(nameKeyEn) : undefined) ??
      (nameKeyAr ? byName.get(nameKeyAr) : undefined) ??
      (numeric ? byLegacy.get(corpKey) : undefined);

    if (code) continue;

    const candidate = nextMasterCode(
      found.map((entry) => entry.companyNo),
      MANUFACTURER_CODE_PREFIX,
      MANUFACTURER_CODE_WIDTH,
    );
    try {
      const createdRow = await db.manufacturer.create({
        data: {
          companyNo: candidate,
          nameEn: row.nameEn,
          nameAr: row.nameAr,
          ...(numeric ? { legacyCodes: { create: { legacyCode: row.corpNo.trim() } } } : {}),
        },
        select: manufacturerSelect,
      });
      created += 1;
      byKey.set(corpKey, createdRow.companyNo);
      if (nameKeyEn) byName.set(nameKeyEn, createdRow.companyNo);
      if (nameKeyAr) byName.set(nameKeyAr, createdRow.companyNo);
      if (numeric) byLegacy.set(corpKey, createdRow.companyNo);
      found.push({ ...createdRow, legacyCodes: numeric ? [{ legacyCode: row.corpNo.trim() }] : [] });
    } catch (err) {
      // A concurrent import may have claimed the generated code (or the legacy alias) first; reuse
      // the winner instead of failing the whole file, any other error is still fatal.
      if (!isUniqueConflict(err)) throw err;
      const existing = await db.manufacturer.findFirst({
        where: { companyNo: candidate },
        select: manufacturerSelect,
      }) ?? (numeric
        ? await db.manufacturer.findFirst({
            where: { legacyCodes: { some: { legacyCode: row.corpNo.trim() } } },
            select: manufacturerSelect,
          })
        : null);
      if (!existing) throw err;
      byKey.set(corpKey, existing.companyNo);
      if (nameKeyEn) byName.set(nameKeyEn, existing.companyNo);
      if (nameKeyAr) byName.set(nameKeyAr, existing.companyNo);
      if (numeric) byLegacy.set(corpKey, existing.companyNo);
    }
  }

  return { total: rows.length, created, updated: rows.length - created };
}
