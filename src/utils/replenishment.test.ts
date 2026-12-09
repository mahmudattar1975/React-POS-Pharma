import { describe, expect, it } from 'vitest';
import type { ShortageItem } from '../types/replenishment';
import {
  coverFraction,
  formatCoverDays,
  matchesFilter,
  matchesSearch,
  needsOverrideReason,
  packsToBase,
} from './replenishment';

function item(overrides: Partial<ShortageItem> = {}): ShortageItem {
  return {
    itemId: 'itm-42',
    itemRowId: '42',
    itemCode: 'ITM-042',
    barcode: '6281000000017',
    nameAr: 'بانادول أدفانس',
    nameEn: 'Panadol Advance',
    orderUnit: 'كرتون',
    packFactor: 25,
    stockQty: 45,
    expiringQty: 7,
    sellableQty: 38,
    qtySold: 300,
    qtyReturned: 0,
    netQty: 300,
    avgDaily: 10,
    coverDays: 3.8,
    targetQty: 330,
    suggestedQty: 300,
    packCount: 12,
    inboundQty: 0,
    openRequest: null,
    reorderLevel: 0,
    maxLevel: null,
    severity: 'soon',
    reasonCode: 'cover_lt_7',
    abcClass: 'C',
    fsnClass: 'S',
    seasonalFactor: 1,
    isNewItem: false,
    targetCoverDays: 30,
    ...overrides,
  };
}

describe('needsOverrideReason', () => {
  it('accepts the exact suggestion and small edits within 20%', () => {
    expect(needsOverrideReason(item(), 12)).toBe(false); // 300 base = suggestion
    expect(needsOverrideReason(item(), 10)).toBe(false); // 250 base, -16.7%
    expect(needsOverrideReason(item(), 14)).toBe(false); // 350 base, +16.7%
  });

  it('requires a reason beyond ±20% of the suggestion', () => {
    expect(needsOverrideReason(item(), 9)).toBe(true); // 225 base, -25%
    expect(needsOverrideReason(item(), 15)).toBe(true); // 375 base, +25%
  });

  it('requires a reason when the quantity would exceed maximumStock', () => {
    const capped = item({ maxLevel: 200, suggestedQty: 150, packCount: 6 });
    expect(needsOverrideReason(capped, 6)).toBe(false); // 38 + 150 <= 200
    expect(needsOverrideReason(capped, 8)).toBe(true); // 38 + 200 > 200
  });

  it('always requires a reason for a manual line with no suggestion', () => {
    expect(needsOverrideReason(item({ suggestedQty: 0, packCount: 0, reasonCode: 'manual' }), 1)).toBe(true);
  });

  it('never requires a reason for a zero quantity (nothing will be sent)', () => {
    expect(needsOverrideReason(item({ suggestedQty: 0 }), 0)).toBe(false);
  });
});

describe('packsToBase / cover helpers', () => {
  it('converts packs with the snapshot factor and clamps negatives', () => {
    expect(packsToBase(12, 25)).toBe(300);
    expect(packsToBase(-3, 25)).toBe(0);
    expect(packsToBase(2.9, 10)).toBe(20);
  });

  it('scales the cover bar to the horizon and formats one decimal', () => {
    expect(coverFraction(item())).toBeCloseTo(3.8 / 30);
    expect(coverFraction(item({ coverDays: 90 }))).toBe(1);
    expect(formatCoverDays(item())).toBe('3.8');
    expect(formatCoverDays(item({ coverDays: null }))).toBe('—');
  });
});

describe('filters and search', () => {
  it('routes in-supply items only to the inSupply filter', () => {
    const inSupply = item({ openRequest: { id: 'r1', requestNo: 'BR-REQ-1', status: 'submitted' }, suggestedQty: 0 });
    expect(matchesFilter(inSupply, 'inSupply')).toBe(true);
    expect(matchesFilter(inSupply, 'all')).toBe(true);
    expect(matchesFilter(inSupply, 'soon')).toBe(false);
  });

  it('matches Arabic, English, barcode and item code', () => {
    const row = item();
    expect(matchesSearch(row, 'بانادول')).toBe(true);
    expect(matchesSearch(row, 'panadol')).toBe(true);
    expect(matchesSearch(row, '6281000')).toBe(true);
    expect(matchesSearch(row, 'ITM-042')).toBe(true);
    expect(matchesSearch(row, 'أوجمنتين')).toBe(false);
    expect(matchesSearch(row, '')).toBe(true);
  });
});
