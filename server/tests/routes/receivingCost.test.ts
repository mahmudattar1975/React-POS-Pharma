// Item-card average cost: quantity-weighted over batches still on hand (company-wide in SQL).
// Each batch keeps its own purchase invoice's actual cost; only the master average moves.
import { describe, expect, it } from 'vitest';
import { weightedAverageBatchCost } from '../../src/routes/receiving.js';

describe('weightedAverageBatchCost', () => {
  it('weights by quantity on hand', () => {
    expect(
      weightedAverageBatchCost([
        { qtyOnHand: 10, costPrice: 10 },
        { qtyOnHand: 30, costPrice: 20 },
      ]),
    ).toBe(17.5);
  });

  it('ignores empty batches and accepts Decimal-like costs', () => {
    expect(
      weightedAverageBatchCost([
        { qtyOnHand: 0, costPrice: 99 },
        { qtyOnHand: 5, costPrice: { toString: () => '10.000' } as unknown as number },
      ]),
    ).toBe(10);
  });

  it('returns null when nothing is on hand (previous average stands)', () => {
    expect(weightedAverageBatchCost([])).toBeNull();
    expect(weightedAverageBatchCost([{ qtyOnHand: 0, costPrice: 10 }])).toBeNull();
  });
});
