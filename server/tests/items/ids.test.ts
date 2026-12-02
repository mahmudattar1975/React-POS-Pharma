import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  browserItemId, ensureItemId, itemIdToDecimal, itemIdToNumber, nextItemId,
  parseItemRowNumber, resolveItemId,
} from '../../src/items/ids.js';

type ItemRow = {
  id: Prisma.Decimal;
  legacyId: string | null;
  itemCode: string | null;
  barcode: string;
};

const row = (id: number, legacyId: string | null, itemCode: string | null, barcode: string): ItemRow => ({
  id: new Prisma.Decimal(id), legacyId, itemCode, barcode,
});

function fakeDb(rows: ItemRow[], maxId: number | null = rows.length) {
  const findFirst = vi.fn(async ({ where }: { where: Prisma.ItemWhereInput }) => {
    const match = rows.find((candidate) =>
      (where.OR ?? []).some((predicate) => {
        const clause = predicate as {
          legacyId?: string; itemCode?: string; barcode?: string; id?: Prisma.Decimal;
        };
        if (clause.legacyId !== undefined && clause.legacyId === candidate.legacyId) return true;
        if (clause.itemCode !== undefined && clause.itemCode === candidate.itemCode) return true;
        if (clause.barcode !== undefined && clause.barcode === candidate.barcode) return true;
        if (clause.id !== undefined && itemIdToNumber(clause.id) === itemIdToNumber(candidate.id)) return true;
        return false;
      })
    );
    return match ?? null;
  });
  const findMany = vi.fn(async () => rows.map(({ itemCode }) => ({ itemCode })));
  const aggregate = vi.fn(async () => ({
    _max: { id: maxId === null ? null : new Prisma.Decimal(maxId) },
  }));
  const create = vi.fn(async (args: { data: Record<string, unknown> }) => {
    const data = args.data;
    return row(
      Number(data.id),
      String(data.legacyId ?? ''),
      data.itemCode === undefined || data.itemCode === null ? null : String(data.itemCode),
      String(data.barcode ?? ''),
    );
  });
  return { item: { findFirst, findMany, aggregate, create } };
}

describe('item row-number boundary helpers', () => {
  it('parses numeric string row numbers but not codes or zero', () => {
    expect(parseItemRowNumber(' 00000001 ')).toBe(1);
    expect(parseItemRowNumber('99999999')).toBe(99_999_999);
    expect(parseItemRowNumber('0')).toBeUndefined();
    expect(parseItemRowNumber('100000000')).toBeUndefined();
    expect(parseItemRowNumber('000000001')).toBeUndefined();
    expect(parseItemRowNumber('ITM-001')).toBeUndefined();
  });

  it('keeps DECIMAL(8,0) conversions strict', () => {
    expect(itemIdToNumber(new Prisma.Decimal(12))).toBe(12);
    expect(itemIdToDecimal(12).toString()).toBe('12');
    expect(() => itemIdToDecimal(0)).toThrow(/DECIMAL/);
    expect(() => itemIdToDecimal(100_000_000)).toThrow(/DECIMAL/);
  });

  it('resolves browser ids through legacyId, itemCode, barcode and row number', async () => {
    const db = fakeDb([row(1, 'itm-1', 'ITM-001', '6281007320999')]);
    for (const id of ['itm-1', 'itm-001', 'ITM-001', '6281007320999', '1']) {
      expect(await resolveItemId(db as never, id), id).toBe(1);
    }
    expect(await resolveItemId(db as never, 'missing')).toBeUndefined();

    const numericQuery = db.item.findFirst.mock.calls.at(-2)?.[0];
    expect(numericQuery?.where.OR?.some((predicate) => {
      const clause = predicate as { id?: Prisma.Decimal };
      return clause.id?.toString() === '1';
    })).toBe(true);
  });

  it('allocates the next free row number and refuses DECIMAL overflow', async () => {
    expect(await nextItemId(fakeDb([], 7) as never)).toBe(8);
    expect(await nextItemId(fakeDb([], null) as never)).toBe(1);
    await expect(nextItemId(fakeDb([], 99_999_999) as never)).rejects.toThrow(/DECIMAL/);
  });

  it('creates a master row with a numeric id, legacy string id and ITM code', async () => {
    const db = fakeDb([], 4);
    const create = vi.fn((rowNumber: number, legacyId: string) => ({
      barcode: 'NEW-BARCODE',
      nameEn: 'New item',
      nameAr: 'None',
      unit: 'Box',
      category: 'None',
      basePrice: 0,
      vatRate: 0,
      requiresBatchTracking: true,
      reorderLevel: 0,
      isActive: true,
      extra: { rowNumber, legacyId },
    }));

    expect(await ensureItemId(db as never, ' itm-new ', create as never)).toBe(5);
    expect(create).toHaveBeenCalledWith(5, 'itm-new');
    const data = db.item.create.mock.calls[0][0].data;
    expect(String(data.id)).toBe('5');
    expect(data.legacyId).toBe('itm-new');
    expect(data.itemCode).toBe('ITM-001');
  });

  it('returns an existing row without creating another', async () => {
    const db = fakeDb([row(3, 'itm-3', 'ITM-003', 'BARCODE-3')], 3);
    const create = vi.fn();

    expect(await ensureItemId(db as never, 'itm-3', create as never)).toBe(3);
    expect(create).not.toHaveBeenCalled();
  });

  it('prefers the legacy string id for browser display', () => {
    const stored = row(8, 'itm-8', 'ITM-008', 'BARCODE-8');
    expect(browserItemId(stored)).toBe('itm-8');
    expect(browserItemId({ ...stored, legacyId: null })).toBe('ITM-008');
    expect(browserItemId({ ...stored, legacyId: null, itemCode: null })).toBe('BARCODE-8');
    expect(browserItemId({ ...stored, legacyId: null, itemCode: null, barcode: '' })).toBe('8');
  });
});
