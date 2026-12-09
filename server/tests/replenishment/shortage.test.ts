// Phase 0 replenishment: pure suggestion math and policy precedence.
// These tests pin the formula the branch screen depends on: base-unit stock, near-expiry excluded,
// cover = sellable / average daily net sales, target capped by maxCoverDays and maximumStock, and
// pack rounding upward (never suggest a partial pack).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  resolvePolicy,
  type PolicyRow,
} from '../../src/replenishment/policy.js';
import {
  computeSeasonalFactor,
  computeShortage,
  computeShortageItem,
  fsnClassFor,
  resolveShortageBranch,
  sortShortageItems,
  zForServiceLevel,
  type ShortageSourceRow,
} from '../../src/replenishment/shortage.js';
import { RequestError } from '../../src/validation/common.js';

function row(overrides: Partial<ShortageSourceRow> = {}): ShortageSourceRow {
  return {
    itemId: 42,
    legacyId: 'itm-42',
    itemCode: 'ITM-042',
    barcode: '6281000000017',
    nameAr: 'بانادول',
    nameEn: 'Panadol',
    unit: 'كرتون',
    packSize: 25,
    reorderLevel: 0,
    maximumStock: null,
    qtySold: 300,
    qtyReturned: 0,
    netQty: 300,
    stockQty: 45,
    expiringQty: 7,
    ...overrides,
  };
}

describe('computeShortageItem', () => {
  it('matches the reference Panadol case: 45 on hand, 7 near expiry, 300 sold in 30 days', () => {
    const item = computeShortageItem(row(), DEFAULT_POLICY);
    expect(item).not.toBeNull();
    expect(item!).toMatchObject({
      itemId: 'itm-42',
      itemRowId: '42',
      stockQty: 45,
      expiringQty: 7,
      sellableQty: 38,
      avgDaily: 10,
      coverDays: 3.8,
      // target = 10/day * (30 cover + 3 safety) = 330; 330 - 38 = 292 -> 12 packs of 25 = 300
      targetQty: 330,
      suggestedQty: 300,
      packCount: 12,
      severity: 'soon',
      reasonCode: 'cover_lt_7',
    });
  });

  it('reports out-of-stock even when the item had sales', () => {
    const item = computeShortageItem(row({ stockQty: 0, expiringQty: 0 }), DEFAULT_POLICY);
    expect(item).toMatchObject({ severity: 'out', reasonCode: 'out_of_stock', sellableQty: 0 });
  });

  it('never suggests for items with no positive net demand', () => {
    expect(computeShortageItem(row({ qtySold: 0, netQty: 0 }), DEFAULT_POLICY)).toBeNull();
    expect(computeShortageItem(row({ qtySold: 10, qtyReturned: 12, netQty: -2 }), DEFAULT_POLICY)).toBeNull();
  });

  it('returns null when sellable stock already covers the target', () => {
    expect(computeShortageItem(row({ stockQty: 500, expiringQty: 0 }), DEFAULT_POLICY)).toBeNull();
  });

  it('caps the target at maximumStock and at maxCoverDays', () => {
    const cappedByMax = computeShortageItem(
      row({ maximumStock: 200, stockQty: 0, expiringQty: 0 }),
      DEFAULT_POLICY,
    );
    expect(cappedByMax!.targetQty).toBe(200);
    expect(cappedByMax!.suggestedQty).toBe(200);

    const cappedByCover = computeShortageItem(
      row({ stockQty: 0, expiringQty: 0 }),
      { ...DEFAULT_POLICY, coverDays: 60, safetyDays: 5, maxCoverDays: 45 },
    );
    // 10/day * min(65, 45) = 450, rounded up to a 25-pack.
    expect(cappedByCover!.targetQty).toBe(450);
    expect(cappedByCover!.suggestedQty).toBe(450);
  });

  it('rounds up to whole packs and respects minOrderQty / order multiple', () => {
    const small = computeShortageItem(
      row({ qtySold: 30, netQty: 30, stockQty: 0, expiringQty: 0, packSize: 12 }),
      DEFAULT_POLICY,
    );
    // 1/day * 33 = 33 -> 3 packs of 12 = 36
    expect(small!.suggestedQty).toBe(36);
    expect(small!.packCount).toBe(3);

    const withMin = computeShortageItem(
      row({ qtySold: 30, netQty: 30, stockQty: 0, expiringQty: 0, packSize: 12 }),
      { ...DEFAULT_POLICY, minOrderQty: 50 },
    );
    expect(withMin!.suggestedQty).toBe(60);
  });

  it('prefers legacyId for the browser id and falls back to itemCode then the row id', () => {
    expect(computeShortageItem(row({ legacyId: null }), DEFAULT_POLICY)!.itemId).toBe('ITM-042');
    expect(
      computeShortageItem(row({ legacyId: null, itemCode: null }), DEFAULT_POLICY)!.itemId,
    ).toBe('42');
  });

  it('never re-suggests an item already on an open request (in-supply)', () => {
    const item = computeShortageItem(
      row({
        inboundQty: 100,
        openRequestId: 'rr-9',
        openRequestNo: 'BR-REQ-000009',
        openRequestStatus: 'submitted',
      }),
      DEFAULT_POLICY,
    );
    expect(item).toMatchObject({
      suggestedQty: 0,
      packCount: 0,
      inboundQty: 100,
      openRequest: { id: 'rr-9', requestNo: 'BR-REQ-000009', status: 'submitted' },
    });
  });

  it('sorts by severity, then shortest cover', () => {
    const out = computeShortageItem(row({ stockQty: 0, expiringQty: 0 }), DEFAULT_POLICY)!;
    const low = computeShortageItem(row({ stockQty: 260, expiringQty: 0, nameAr: 'ب' }), DEFAULT_POLICY)!;
    const soon = computeShortageItem(row({ nameAr: 'أ' }), DEFAULT_POLICY)!;
    const sorted = sortShortageItems([low, soon, out]);
    expect(sorted.map((item) => item.severity)).toEqual(['out', 'soon', 'low']);
  });
});

describe('statistical safety stock', () => {
  it('maps service levels to z values with interpolation and clamping', () => {
    expect(zForServiceLevel(0.95)).toBeCloseTo(1.645, 5);
    expect(zForServiceLevel(0.9)).toBeCloseTo(1.282, 5);
    expect(zForServiceLevel(0.99)).toBeCloseTo(2.326, 5);
    expect(zForServiceLevel(0.925)).toBeGreaterThan(1.282);
    expect(zForServiceLevel(0.925)).toBeLessThan(1.645);
    expect(zForServiceLevel(0.9999)).toBe(2.576);
  });

  it('targets cover demand plus z*sigma*sqrt(lead+1) in statistical mode', () => {
    const item = computeShortageItem(
      row({ sigmaDaily: 10 }),
      { ...DEFAULT_POLICY, safetyMode: 'statistical' },
    );
    // avg 10/day; cover 30d = 300; safety = 1.645 * 10 * sqrt(3) ≈ 28.49 -> target ≈ 328.5
    expect(item!.targetQty).toBeCloseTo(328.49, 1);
    // 328.5 - 38 sellable = 290.5 -> 12 packs of 25 = 300, same suggestion as days mode here.
    expect(item!.suggestedQty).toBe(300);
  });

  it('uses zero sigma gracefully (falls back to plain cover demand)', () => {
    const item = computeShortageItem(row({ sigmaDaily: null }), {
      ...DEFAULT_POLICY,
      safetyMode: 'statistical',
    });
    expect(item!.targetQty).toBe(300);
  });
});

describe('Phase 4 classification & seasonality', () => {
  it('falls back to the 90-day average for slow movers with no window sales', () => {
    const item = computeShortageItem(
      row({ qtySold: 0, netQty: 0, netQty90: 90, stockQty: 10, expiringQty: 0 }),
      DEFAULT_POLICY,
    );
    // avg = 90/90 = 1/day -> target 33; 33 - 10 sellable = 23 -> 1 pack of 25 = 25
    expect(item).toMatchObject({ avgDaily: 1, suggestedQty: 25, reasonCode: 'slow_mover_90d' });
  });

  it('bounds the seasonal factor to [0.7, 1.3] and requires a year of history', () => {
    expect(computeSeasonalFactor({ windowAvgDaily: 20, yearNetQty: 3650, daysOfHistory: 400 })).toBe(1.3);
    expect(computeSeasonalFactor({ windowAvgDaily: 2, yearNetQty: 3650, daysOfHistory: 400 })).toBe(0.7);
    expect(computeSeasonalFactor({ windowAvgDaily: 20, yearNetQty: 3650, daysOfHistory: 100 })).toBe(1);
    expect(computeSeasonalFactor({ windowAvgDaily: 0, yearNetQty: 3650, daysOfHistory: 400 })).toBe(1);
  });

  it('classifies FSN by selling days and suppresses suggestions when autoSuggest is off', () => {
    expect(fsnClassFor(45)).toBe('F');
    expect(fsnClassFor(10)).toBe('S');
    expect(fsnClassFor(2)).toBe('N');
    expect(computeShortageItem(row({ daysActive90: 45 }), DEFAULT_POLICY)!.fsnClass).toBe('F');
    expect(
      computeShortageItem(row(), { ...DEFAULT_POLICY, autoSuggest: false }),
    ).toBeNull();
  });

  it('assigns ABC by cumulative revenue share (crossing item stays in the higher class)', () => {
    const rows = [
      row({ itemId: 1, legacyId: 'a', revenue: 900, nameAr: 'أ' }),
      row({ itemId: 2, legacyId: 'b', revenue: 60, nameAr: 'ب' }),
      row({ itemId: 3, legacyId: 'c', revenue: 40, nameAr: 'ج' }),
    ];
    const items = computeShortage(rows, DEFAULT_POLICY);
    const byId = new Map(items.map((i) => [i.itemRowId, i.abcClass]));
    expect(byId.get('1')).toBe('A');
    expect(byId.get('2')).toBe('B');
    expect(byId.get('3')).toBe('C');
  });

  it('differentiates cover by movement: fast 30d, medium 21d, slow 7d (design §16 Q1)', () => {
    const fast = computeShortageItem(row({ daysActive90: 45 }), DEFAULT_POLICY);
    expect(fast).toMatchObject({ targetCoverDays: 30, targetQty: 330, suggestedQty: 300, fsnClass: 'F' });

    const medium = computeShortageItem(row({ daysActive90: 10 }), DEFAULT_POLICY);
    // cover 21 + safety 3 = 24d x 10 = 240 target; 240-38=202 -> 9 packs of 25 = 225
    expect(medium).toMatchObject({ targetCoverDays: 21, targetQty: 240, suggestedQty: 225, fsnClass: 'S' });

    const slow = computeShortageItem(row({ daysActive90: 2 }), DEFAULT_POLICY);
    // cover 7 + safety 3 = 10d x 10 = 100 target; 100-38=62 -> 3 packs of 25 = 75
    expect(slow).toMatchObject({ targetCoverDays: 7, targetQty: 100, suggestedQty: 75, fsnClass: 'N' });

    // No movement data at all (older callers) keeps the full policy cover — backward compatible.
    const unknown = computeShortageItem(row({ daysActive90: undefined }), DEFAULT_POLICY);
    expect(unknown).toMatchObject({ targetCoverDays: 30, suggestedQty: 300 });
  });

  it('flags new items (first sale <14 days ago) with the new_item reason', () => {
    const item = computeShortageItem(row({ isNewItem: true, stockQty: 100, expiringQty: 0 }), DEFAULT_POLICY);
    expect(item).toMatchObject({ isNewItem: true, reasonCode: 'new_item' });
  });
});

describe('resolvePolicy', () => {
  const company: PolicyRow = {
    scopeType: 'company',
    scopeId: null,
    coverDays: 30,
    safetyDays: 3,
    salesWindowDays: 30,
  };

  it('lets a branch override only the fields it defines', () => {
    const branch: PolicyRow = { scopeType: 'branch', scopeId: 'cc-br-002', coverDays: 14 };
    const resolved = resolvePolicy([branch, company]);
    expect(resolved.coverDays).toBe(14);
    expect(resolved.safetyDays).toBe(3);
    expect(resolved.salesWindowDays).toBe(30);
  });

  it('applies company < branch < item precedence regardless of query order', () => {
    const resolved = resolvePolicy([
      { scopeType: 'item', scopeId: 'itm-1', coverDays: 7 },
      { scopeType: 'branch', scopeId: 'cc-br-001', coverDays: 21 },
      company,
    ]);
    expect(resolved.coverDays).toBe(7);
  });

  it('falls back to documented defaults when no row exists', () => {
    expect(resolvePolicy([])).toEqual(DEFAULT_POLICY);
  });

  it('ignores an unknown scope instead of trusting it', () => {
    const resolved = resolvePolicy([{ scopeType: 'warehouse', scopeId: 'x', coverDays: 1 } as PolicyRow]);
    expect(resolved.coverDays).toBe(DEFAULT_POLICY.coverDays);
  });
});

describe('resolveShortageBranch', () => {
  const tenant = { companyId: 'cc-co-001', branchId: 'cc-br-001' };

  it('pins a cashier to the terminal branch even when nothing is requested', () => {
    expect(resolveShortageBranch(tenant, false, undefined)).toBe('cc-br-001');
  });

  it('refuses a cashier asking for another branch', () => {
    expect(() => resolveShortageBranch(tenant, false, 'cc-br-002')).toThrow(RequestError);
    try {
      resolveShortageBranch(tenant, false, 'cc-br-002');
    } catch (err) {
      expect((err as RequestError).status).toBe(403);
    }
  });

  it('lets an admin choose a branch and defaults to their own', () => {
    expect(resolveShortageBranch(tenant, true, 'cc-br-002')).toBe('cc-br-002');
    expect(resolveShortageBranch(tenant, true, '')).toBe('cc-br-001');
  });
});
