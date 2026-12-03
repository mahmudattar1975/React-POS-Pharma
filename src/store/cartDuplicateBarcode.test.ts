// A printed cosmetic barcode may belong to several products, while a drug barcode must stay unique.
// Scanning such a code must never sell the first match silently: the till returns every candidate and
// the cashier's pick becomes the only item added to the basket.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Batch, Item } from '../types/catalog';

type CatalogModule = typeof import('./catalogStore');
type CartModule = typeof import('./cartStore');

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
});
vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
);

let catalog: CatalogModule['useCatalogStore'];
let cart: CartModule['useCartStore'];

const SHARED = '6281007000099';

const dayCream: Item = {
  id: 'itm-day-cream',
  barcode: SHARED,
  nameAr: 'كريم نهاري',
  nameEn: 'Day Cream 50ml',
  unit: 'Box',
  category: 'Cosmetics',
  categoryId: 4,
  basePrice: 39,
  vatRate: 0.15,
  requiresBatchTracking: true,
  reorderLevel: 3,
};

const nightCream: Item = {
  id: 'itm-night-cream',
  barcode: SHARED,
  nameAr: 'كريم ليلي',
  nameEn: 'Night Cream 50ml',
  unit: 'Box',
  category: 'Facial Cream',
  categoryId: 39,
  basePrice: 45,
  vatRate: 0.15,
  requiresBatchTracking: true,
  reorderLevel: 3,
};

const lipstick: Item = {
  id: 'itm-lipstick',
  barcode: '6281007000105',
  nameAr: 'أحمر شفاه',
  nameEn: 'Lipstick Rose',
  unit: 'Piece',
  category: 'Cosmetics',
  categoryId: 4,
  basePrice: 22,
  vatRate: 0.15,
  requiresBatchTracking: true,
  reorderLevel: 5,
};

function batchFor(item: Item, id: string, batchNo: string): Batch {
  return {
    id,
    itemId: item.id,
    batchNo,
    expiryDate: '2027-06-01',
    receivedDate: '2026-01-01',
    qtyOnHand: 6,
    purchasePrice: 20,
    purchaseDiscountPercent: 0,
    costPrice: 20,
  };
}

beforeAll(async () => {
  catalog = (await import('./catalogStore')).useCatalogStore;
  cart = (await import('./cartStore')).useCartStore;
});

beforeEach(() => {
  catalog.setState({
    items: [dayCream, nightCream, lipstick],
    batches: [
      batchFor(dayCream, 'bat-day', 'DAY-1'),
      batchFor(nightCream, 'bat-night', 'NIGHT-1'),
      batchFor(lipstick, 'bat-lip', 'LIP-1'),
    ],
    offers: [],
    receivingLog: [],
  });
  cart.getState().clear();
});

describe('scanning a shared cosmetic barcode', () => {
  it('returns every matching item and adds nothing until the cashier picks one', async () => {
    const result = await cart.getState().scan(SHARED);

    expect(result.type).toBe('choose-item');
    if (result.type !== 'choose-item') return;
    expect(result.items.map((i) => i.id)).toEqual(['itm-day-cream', 'itm-night-cream']);
    expect(result.scan).toBe(SHARED);
    expect(cart.getState().lines).toHaveLength(0);

    const picked = cart.getState().chooseItem(nightCream, SHARED);
    expect(picked.type).toBe('added');
    expect(cart.getState().lines).toHaveLength(1);
    expect(cart.getState().lines[0].itemId).toBe('itm-night-cream');
  });

  it('still adds a uniquely barcoded cosmetic directly', async () => {
    const result = await cart.getState().scan(lipstick.barcode);

    expect(result.type).toBe('added');
    expect(cart.getState().lines).toHaveLength(1);
    expect(cart.getState().lines[0].itemId).toBe('itm-lipstick');
  });
});
