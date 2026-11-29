import { describe, expect, it, vi } from 'vitest';
import { resolveImportUnits } from '../../src/items/units.js';
import type { ItemImportInput } from '../../src/items/import.js';

const units = [
  { unitId: 1, unitCode: 'UNT-001', nameEn: 'Box', nameAr: 'علبة', legacyCodes: [{ legacyCode: 'BOX' }] },
  { unitId: 12, unitCode: 'UNT-012', nameEn: 'Bottle (ERP)', nameAr: 'زجاجة', legacyCodes: [{ legacyCode: 'BUTTL' }] },
];

function database() {
  const findMany = vi.fn().mockResolvedValue(units);
  const db = { unit: { findMany } } as unknown as Parameters<typeof resolveImportUnits>[0];
  return { db, findMany };
}

const inputs = (...rows: Array<Partial<ItemImportInput>>): ItemImportInput[] =>
  rows as ItemImportInput[];

describe('resolveImportUnits', () => {
  it('resolves current codes, labels and legacy ERP aliases to the same UnitID', async () => {
    const { db } = database();

    const result = await resolveImportUnits(db, inputs({ unit: 'BOX' }, { unit: 'buttl' }, { unit: 'UNT-012' }));

    expect(result.byText.get('box')).toBe(1);
    expect(result.byText.get('buttl')).toBe(12);
    expect(result.byText.get('unt-012')).toBe(12);
    expect(result.byText.get('bottle (erp)')).toBe(12);
    expect(result.validIds.has(12)).toBe(true);
  });

  it('accepts an explicit master id only when that unit exists', async () => {
    const { db } = database();

    await expect(resolveImportUnits(db, inputs({ unit: 'Box', unitId: 12 }))).resolves.toMatchObject({
      validIds: new Set([1, 12]),
    });
    await expect(resolveImportUnits(db, inputs({ unit: 'Box', unitId: 99 })))
      .rejects.toThrow(/Unknown Units id 99/);
  });

  it('leaves unmatched free text without a link instead of inventing a master row', async () => {
    const { db } = database();

    const result = await resolveImportUnits(db, inputs({ unit: 'None' }));

    expect(result.byText.has('none')).toBe(false);
  });
});
