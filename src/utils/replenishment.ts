// Phase 1 replenishment (branch screen): pure helpers for the shortage grid.
//
// The server enforces the same rules at submit time (server/src/replenishment/requests.ts); these
// helpers only drive the UI — highlighting rows that need a reason and computing cover bars — so a
// bypassed client still cannot submit an unexplained quantity.
import type { ShortageItem } from '../types/replenishment';

export type ShortageFilter = 'all' | 'out' | 'critical' | 'soon' | 'low' | 'inSupply';

export function matchesFilter(item: ShortageItem, filter: ShortageFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'inSupply') return item.openRequest !== null;
  if (item.openRequest !== null) return false;
  switch (filter) {
    case 'out':
      return item.severity === 'out';
    case 'critical':
      return item.severity === 'critical';
    case 'soon':
      return item.severity === 'soon' || item.coverDays !== null && item.coverDays < 7;
    case 'low':
      return (item.coverDays !== null && item.coverDays < 30) && item.severity !== 'out';
    default:
      return true;
  }
}

export function matchesSearch(item: ShortageItem, query: string): boolean {
  const terms = query.trim().split(/\s+/).filter((t) => t.length > 0);
  if (!terms.length) return true;
  const termsLower = terms.map((t) => t.toLowerCase());
  return termsLower.every((term) =>
    item.nameAr.toLowerCase().includes(term) ||
    item.nameEn.toLowerCase().includes(term) ||
    item.barcode.toLowerCase().includes(term) ||
    (item.itemCode ?? '').toLowerCase().includes(term) ||
    item.itemId.toLowerCase().includes(term)
  );
}

/** Base units for a chosen pack count, clamped to a sane positive whole number. */
export function packsToBase(packs: number, packFactor: number): number {
  const p = Math.max(0, Math.floor(Number.isFinite(packs) ? packs : 0));
  return p * Math.max(1, packFactor);
}

/**
 * True when the chosen quantity may not be submitted without an override reason:
 * a manual line (no suggestion), a deviation of more than 20% from the suggestion, or a quantity
 * that would push sellable stock over the item's maximum level.
 */
export function needsOverrideReason(item: ShortageItem, packs: number): boolean {
  const baseQty = packsToBase(packs, item.packFactor);
  if (baseQty <= 0) return false;
  if (item.suggestedQty <= 0) return true;
  const deviation = Math.abs(baseQty - item.suggestedQty) / item.suggestedQty;
  if (deviation > 0.2) return true;
  if (item.maxLevel !== null && item.maxLevel > 0 && item.sellableQty + baseQty > item.maxLevel) return true;
  return false;
}

/** 0..1 cover bar relative to the policy cover horizon (30 days by default). */
export function coverFraction(item: ShortageItem, horizonDays = 30): number {
  if (item.coverDays === null) return 0;
  if (!Number.isFinite(item.coverDays)) return 1;
  return Math.min(1, Math.max(0, item.coverDays / horizonDays));
}

export function formatCoverDays(item: ShortageItem): string {
  if (item.coverDays === null) return '—';
  return item.coverDays.toFixed(1);
}

export interface DraftLine {
  packs: number;
  overrideReason: string;
}

export type DraftState = Record<string, DraftLine>;

export function rowKey(item: ShortageItem): string {
  return item.itemRowId || item.itemId;
}
