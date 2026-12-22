// The till contract for shelf labels: whatever value the label prints must resolve back to
// the item through the ordinary POS scan path (cartStore.scan -> findItemsByBarcode over
// itemCodes). These tests pin that round trip for the catalogue's real code shapes -
// sequential numeric codes, DICLON's 14-digit code, and legacy alphanumeric codes -
import { describe, expect, it } from 'vitest';
import type { Item } from '../types/catalog';
import { itemCodes } from './itemMaster';
import { labelBarcode } from './labelBarcode';
import { looksLikeGs1 } from './gs1';

const item = (barcode: string, barcodes: string[] = []): Item => ({
  id: `itm-${barcode}`,
  barcode,
  barcodes,
  nameAr: '',
  nameEn: 'Test',
  unit: 'Box',
  category: 'Drug',
  basePrice: 10,
  vatRate: 0,
  requiresBatchTracking: true,
  reorderLevel: 0,
});

describe('shelf label scan round trip', () => {
  it.each([
    '6281007320014', // sequential 13-digit catalogue code (bad GS1 check - must stay verbatim)
    '05413868100693', // DICLON 14-digit
    'ITEM-100008', // cosmetic auto code
    '04694@43983', // legacy supplier code with @
  ])('printed value %s scans back to the same item via findItemsByBarcode semantics', (code) => {
    const labelled = labelBarcode(code);
    expect(labelled.format).toBe('code128');
    expect(labelled.display).toBe(code);
    // A plain 1D scan is NOT a GS1 DataMatrix payload, so the till uses the exact-code path
    // (cartStore: lookupCodes=[scan]) - the printed value must equal a stored code verbatim.
    expect(looksLikeGs1(code)).toBe(false);
    expect(itemCodes(item(code))).toContain(labelled.display);
  });

  it('an extra (alias) code printed on its own label would also resolve, but the label uses the primary', () => {
    const withAlias = item('6281007320014', ['6281007320015']);
    expect(itemCodes(withAlias)).toContain(labelBarcode(withAlias.barcode).display);
  });
});
