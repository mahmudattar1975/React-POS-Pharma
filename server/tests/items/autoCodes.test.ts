import { describe, expect, it, vi } from 'vitest';
import { assignAutoImportCodes, AutoCodeConflict } from '../../src/items/autoCodes.js';
import { MAX_ITEM_NO, type ItemImportInput } from '../../src/items/import.js';

function input(overrides: Partial<ItemImportInput> = {}): ItemImportInput {
  return {
    barcode: '',
    autoBarcode: true,
    nameEn: 'Imported Item',
    nameAr: 'None',
    unit: 'None',
    category: 'None',
    basePrice: 0,
    vatRate: 0,
    requiresBatchTracking: true,
    reorderLevel: 0,
    isActive: true,
    ...overrides,
  };
}

function databases(options: {
  maxItemNo?: number | null;
  appByCode?: unknown;
  appByItemNo?: unknown;
  legacyByCode?: unknown;
} = {}) {
  const appFindFirst = vi.fn((args: { where: Record<string, unknown> }) => {
    if ('itemNo' in args.where) return Promise.resolve(options.appByItemNo ?? null);
    return Promise.resolve(options.appByCode ?? null);
  });
  const aggregate = vi.fn().mockResolvedValue({ _max: { itemNo: options.maxItemNo ?? null } });
  const legacyFindFirst = vi.fn().mockResolvedValue(options.legacyByCode ?? null);
  const appDb = {
    item: { aggregate, findFirst: appFindFirst },
  } as unknown as Parameters<typeof assignAutoImportCodes>[0];
  const legacyDb = {
    item: { findFirst: legacyFindFirst },
  } as unknown as Parameters<typeof assignAutoImportCodes>[1];
  return { appDb, legacyDb, aggregate, appFindFirst, legacyFindFirst };
}

describe('assignAutoImportCodes', () => {
  it('assigns the next SQL Item No and mirrors the cosmetic code into barcode and GTIN', async () => {
    const { appDb, legacyDb } = databases({ maxItemNo: 1000 });
    const rows = [input()];

    await assignAutoImportCodes(appDb, legacyDb, rows);

    expect(rows[0]).toMatchObject({
      itemNo: 1001,
      barcode: 'ITEM-001001',
      gtin: 'ITEM-001001',
    });
  });

  it('gives consecutive rows distinct codes when no Item No was supplied', async () => {
    const { appDb, legacyDb } = databases({ maxItemNo: 1000 });
    const rows = [input(), input({ nameEn: 'Second item' })];

    await assignAutoImportCodes(appDb, legacyDb, rows);

    expect(rows.map((row) => row.barcode)).toEqual(['ITEM-001001', 'ITEM-001002']);
    expect(rows.map((row) => row.itemNo)).toEqual([1001, 1002]);
  });

  it('honours an explicit Item No from the sheet', async () => {
    const { appDb, legacyDb } = databases();
    const rows = [input({ itemNo: 4242 })];

    await assignAutoImportCodes(appDb, legacyDb, rows);

    expect(rows[0]).toMatchObject({ itemNo: 4242, barcode: 'ITEM-004242', gtin: 'ITEM-004242' });
  });

  it('refuses a requested Item No that is already used instead of silently renumbering', async () => {
    const { appDb, legacyDb } = databases({ appByItemNo: { id: 'existing' } });
    const rows = [input({ itemNo: 4242 })];

    await expect(assignAutoImportCodes(appDb, legacyDb, rows)).rejects.toBeInstanceOf(AutoCodeConflict);
    expect(rows[0].barcode).toBe('');
  });

  it('skips SQL lookup entirely for rows with a real barcode', async () => {
    const { appDb, legacyDb, aggregate } = databases();
    const rows = [input({ barcode: '6281007320999', autoBarcode: false })];

    await assignAutoImportCodes(appDb, legacyDb, rows);

    expect(aggregate).not.toHaveBeenCalled();
    expect(rows[0].barcode).toBe('6281007320999');
    expect(rows[0].itemNo).toBeUndefined();
  });

  it('refuses an explicit Item No outside DECIMAL(8,0)', async () => {
    const { appDb, legacyDb } = databases();
    const rows = [input({ itemNo: MAX_ITEM_NO + 1 })];

    await expect(assignAutoImportCodes(appDb, legacyDb, rows)).rejects.toThrow(/No free Item No/);
  });
});
