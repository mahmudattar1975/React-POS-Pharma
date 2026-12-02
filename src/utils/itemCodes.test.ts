import { describe, expect, it } from 'vitest';
import { formatItemCode, maxItemCodeSuffix, nextItemCode } from './itemCodes';

describe('itemCode helpers', () => {
  it('normalises only ITM-nnn codes', () => {
    expect(formatItemCode('itm-1')).toBe('ITM-001');
    expect(formatItemCode(' ITM-00042 ')).toBe('ITM-042');
    expect(formatItemCode('ITM-7')).toBe('ITM-007');
    expect(formatItemCode('ITM-0')).toBeUndefined();
    expect(formatItemCode('ITEM-001')).toBeUndefined();
    expect(formatItemCode(null)).toBeUndefined();
  });

  it('uses the highest suffix already stored, ignoring non-item codes', () => {
    const items = [
      { itemCode: 'ITM-009' },
      { itemCode: 'itm-2' },
      { itemCode: 'ITEM-500' },
      { itemCode: undefined },
    ];
    expect(maxItemCodeSuffix(items)).toBe(9);
    expect(nextItemCode(items)).toBe('ITM-010');
  });

  it('starts at ITM-001 for an empty catalogue and pads beyond three digits', () => {
    expect(nextItemCode([])).toBe('ITM-001');
    expect(nextItemCode([{ itemCode: 'ITM-999' }])).toBe('ITM-1000');
  });
});
