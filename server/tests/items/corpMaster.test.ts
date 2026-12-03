import { describe, expect, it, vi } from 'vitest';
import { applyCorpMasterRows, decodeCorpMasterText, parseCorpMasterText } from '../../src/items/corpMaster.js';
import type { CorpMasterRow } from '../../src/items/corpMaster.js';

const row = (corpNo: string, nameAr: string, nameEn: string): CorpMasterRow => ({ corpNo, nameAr, nameEn });

function database(existingManufacturers: Array<Record<string, unknown>> = []) {
  const manufacturerFindMany = vi.fn().mockResolvedValue(existingManufacturers);
  const manufacturerCreate = vi.fn(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({ manufacturerId: 7, ...data }),
  );
  const db = {
    manufacturer: { findMany: manufacturerFindMany, create: manufacturerCreate },
  } as unknown as Parameters<typeof applyCorpMasterRows>[0];
  return { db, manufacturerFindMany, manufacturerCreate };
}

describe('corp master file decoding', () => {
  it('decodes the UTF-16 LE BOM sheet and falls back to UTF-8', () => {
    const utf16LeBom = Buffer.from([0xff, 0xfe, 0x43, 0x00, 0x4f, 0x00, 0x52, 0x00], 'latin1');
    expect(decodeCorpMasterText(utf16LeBom)).toBe('COR');
    expect(decodeCorpMasterText(Buffer.from('CORP_NO\tACME\tAcme', 'utf8'))).toBe('CORP_NO\tACME\tAcme');
  });
});

describe('parseCorpMasterText', () => {
  it('parses the three-column tab-separated sheet, trims cells and skips blank lines', () => {
    const rows = parseCorpMasterText('\uFEFFCORP_NO\tCORP_NAME_A\tCORP_NAME_E\r\n1002\tAcme Pharma\tAcino Labs\r\n\r\n');
    expect(rows).toEqual([{ corpNo: '1002', nameAr: 'Acme Pharma', nameEn: 'Acino Labs' }]);
  });

  it('resolves columns by header name, so a reordered sheet still imports', () => {
    const rows = parseCorpMasterText('CORP_NAME_E\tCORP_NO\tCORP_NAME_A\nAcme Pharma\t77\tAcme Co');
    expect(rows).toEqual([{ corpNo: '77', nameAr: 'Acme Co', nameEn: 'Acme Pharma' }]);
  });

  it('throws when a required header column is missing', () => {
    expect(() => parseCorpMasterText('CORP_NO\tCORP_NAME_A\r\n1002\tAcme')).toThrow(/CORP_NAME_E/);
  });

  it('throws when a data row has no CORP_NO', () => {
    expect(() => parseCorpMasterText('CORP_NO\tCORP_NAME_A\tCORP_NAME_E\n\tAcme\tAcme Co')).toThrow(/CORP_NO/);
  });
});

describe('applyCorpMasterRows', () => {
  it('creates a new manufacturer for an unknown numeric corp row and keeps the number as a legacy alias', async () => {
    const { db, manufacturerCreate } = database([
      { manufacturerId: 5, companyNo: 'MN005', nameEn: 'SAJA', nameAr: 'SAJA Pharma' },
    ]);

    const result = await applyCorpMasterRows(db, [row('1002', 'Acme Pharma', 'ACINO')]);

    expect(result).toEqual({ total: 1, created: 1, updated: 0 });
    expect(manufacturerCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        companyNo: 'MN006',
        nameEn: 'ACINO',
        nameAr: 'Acme Pharma',
        legacyCodes: { create: { legacyCode: '1002' } },
      },
    }));
  });

  it('reuses an existing manufacturer matched by its bilingual name instead of creating a duplicate', async () => {
    const { db, manufacturerCreate } = database([
      { manufacturerId: 3, companyNo: 'MN003', nameEn: 'SPIMACO', nameAr: 'SPIMACO Pharma' },
    ]);

    const result = await applyCorpMasterRows(db, [row('1601', 'SPIMACO Pharma', 'SPIMACO')]);

    expect(result).toEqual({ total: 1, created: 0, updated: 1 });
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });

  it('reuses an existing manufacturer through its numeric legacy alias', async () => {
    const { db, manufacturerCreate } = database([
      { manufacturerId: 8, companyNo: 'MN008', nameEn: 'Racing', nameAr: 'Racing', legacyCodes: [{ legacyCode: '1002' }] },
    ]);

    const result = await applyCorpMasterRows(db, [row('1002', 'Unknown Co', 'Totally Unknown Co')]);

    expect(result).toEqual({ total: 1, created: 0, updated: 1 });
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });
});
