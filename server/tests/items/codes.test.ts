import { describe, expect, it, vi } from 'vitest';
import { formatItemCode, nextItemCodes } from '../../src/items/codes.js';

describe('server item codes', () => {
  it('canonicalises stored ITM codes and rejects other codes', () => {
    expect(formatItemCode('itm-7')).toBe('ITM-007');
    expect(formatItemCode(' ITM-0012 ')).toBe('ITM-012');
    expect(formatItemCode('ITEM-012')).toBeUndefined();
    expect(formatItemCode('ITM-0')).toBeUndefined();
    expect(formatItemCode(undefined)).toBeUndefined();
  });

  it('allocates consecutive codes above the highest suffix in SQL', async () => {
    const findMany = vi.fn().mockResolvedValue([
      { itemCode: 'ITM-009' },
      { itemCode: 'itm-2' },
      { itemCode: 'ITM-0010' },
      { itemCode: null },
      { itemCode: 'ERP-999' },
    ]);
    const db = { item: { findMany } } as unknown as Parameters<typeof nextItemCodes>[0];

    expect(await nextItemCodes(db, 3)).toEqual(['ITM-011', 'ITM-012', 'ITM-013']);
    expect(findMany).toHaveBeenCalledWith({ select: { itemCode: true } });
  });

  it('does not query SQL when no code is needed', async () => {
    const findMany = vi.fn();
    const db = { item: { findMany } } as unknown as Parameters<typeof nextItemCodes>[0];

    expect(await nextItemCodes(db, 0)).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });
});
