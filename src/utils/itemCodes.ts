// Pure numbering helpers for the Item Master's text code. `itemCode` is additive: the item id and
// numeric itemNo keep their existing meaning, so none of the ERP/stock logic depends on these
// helpers. Codes are always `ITM-001` style and are only ever generated, never free text.
import type { Item } from '../types/catalog';

const PREFIX = 'ITM-';
const CODE_WIDTH = 3;
const PATTERN = /^ITM-(\d+)$/i;

// Canonical code for a stored/generated value, or undefined when it is not an item code at all.
export function formatItemCode(value: string | number | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const match = PATTERN.exec(String(value).trim().toUpperCase());
  if (!match) return undefined;
  const suffix = Number(match[1]);
  return Number.isSafeInteger(suffix) && suffix > 0
    ? `${PREFIX}${String(suffix).padStart(CODE_WIDTH, '0')}`
    : undefined;
}

export function maxItemCodeSuffix(items: Pick<Item, 'itemCode'>[]): number {
  let max = 0;
  for (const item of items) {
    const code = formatItemCode(item.itemCode);
    if (!code) continue;
    const value = Number(code.slice(PREFIX.length));
    if (value > max) max = value;
  }
  return max;
}

// The code the next saved item gets. Derived from the highest suffix already in the catalogue, so
// a code can never be handed out twice and editing an item never renumbers it.
export function nextItemCode(items: Pick<Item, 'itemCode'>[]): string {
  return `${PREFIX}${String(maxItemCodeSuffix(items) + 1).padStart(CODE_WIDTH, '0')}`;
}
