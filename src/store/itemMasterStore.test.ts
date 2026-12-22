// Store-level tests for the Item Master CRUD actions. The dialog validates field-by-field, but the
// store is the last line of defence (it is also what any future import/API caller would hit), so
// the duplicate-barcode and stock-on-hand guards are exercised here directly.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Item } from '../types/catalog';
import { seedBatches, seedItems, seedOffers } from '../utils/seedData';

type CatalogModule = typeof import('./catalogStore');

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
});

let catalog: CatalogModule['useCatalogStore'];

beforeAll(async () => {
  catalog = (await import('./catalogStore')).useCatalogStore;
});

beforeEach(() => {
  catalog.setState({ items: seedItems, batches: seedBatches, offers: seedOffers, receivingLog: [] });
});

const draft: Omit<Item, 'id' | 'itemNo'> = {
  barcode: '6281007329999',
  nameAr: 'صنف جديد',
  nameEn: 'New Test Item',
  unit: 'Box',
  category: 'Test',
  basePrice: 5,
  vatRate: 0.15,
  requiresBatchTracking: true,
  reorderLevel: 5,
};

describe('catalogStore item master CRUD', () => {
  it('adds an item with a generated id and the next local item number', () => {
    const created = catalog.getState().addItem(draft);
    expect(created.id).toMatch(/^itm-/);
    expect(created.itemNo).toBe(1011); // seeds are 1001-1010
    expect(catalog.getState().items).toHaveLength(seedItems.length + 1);
    expect(catalog.getState().itemById(created.id)?.nameEn).toBe('New Test Item');
  });

  it('rejects a duplicate barcode at the store, not only in the dialog', () => {
    expect(() => catalog.getState().addItem({ ...draft, barcode: '6281007320014' })).toThrow(/already used/i);
    expect(catalog.getState().items).toHaveLength(seedItems.length);
  });

  it('rejects a duplicate extra code, not only in the dialog', () => {
    catalog.getState().addItem({ ...draft, gtin: '06281007320014' });
    expect(() => catalog.getState().addItem({ ...draft, barcode: '111111', gtin: '06281007320014' })).toThrow(/already used/i);
  });

  it('allows a shared primary barcode for two cosmetics but not for a drug', () => {
    const shared = '6281007000099';
    const first = catalog.getState().addItem({
      ...draft,
      barcode: shared,
      nameEn: 'Day Cream',
      category: 'Cosmetics',
      categoryId: 4,
    });
    const second = catalog.getState().addItem({
      ...draft,
      barcode: shared,
      nameEn: 'Night Cream',
      category: 'Facial Cream',
      categoryId: 39,
    });

    expect(first.barcode).toBe(shared);
    expect(second.barcode).toBe(shared);
    expect(catalog.getState().items.filter((i) => i.barcode === shared)).toHaveLength(2);

    // A drug still cannot take the shared cosmetic code.
    expect(() =>
      catalog.getState().addItem({ ...draft, barcode: shared, nameEn: 'Amoxicillin', category: 'Antibiotics', categoryId: 1 })
    ).toThrow(/already used/i);
  });

  it('updates every field except the identity/number', () => {
    const before = catalog.getState().itemById('itm-1')!;
    catalog.getState().updateItem('itm-1', {
      ...draft,
      barcode: before.barcode,
      nameEn: 'Paracetamol 500mg (renamed)',
      location: 'A-01',
      maxLevel: 400,
    });
    const after = catalog.getState().itemById('itm-1')!;
    expect(after.nameEn).toBe('Paracetamol 500mg (renamed)');
    expect(after.location).toBe('A-01');
    expect(after.maxLevel).toBe(400);
    expect(after.itemNo).toBe(before.itemNo);
  });

  it('allows an edit to keep its own barcode but not take another item’s', () => {
    const before = catalog.getState().itemById('itm-1')!;
    expect(() =>
      catalog.getState().updateItem('itm-1', { ...draft, barcode: before.barcode })
    ).not.toThrow();
    expect(() =>
      catalog.getState().updateItem('itm-1', { ...draft, barcode: '6281007320021' })
    ).toThrow(/already used/i);
  });

  it('toggles the discontinued flag', () => {
    catalog.getState().setItemActive('itm-1', false);
    expect(catalog.getState().itemById('itm-1')?.isActive).toBe(false);
    catalog.getState().setItemActive('itm-1', true);
    expect(catalog.getState().itemById('itm-1')?.isActive).toBe(true);
  });

  it('refuses to delete an item that still has stock on hand', () => {
    expect(() => catalog.getState().deleteItem('itm-1')).toThrow(/still on hand/i);
    expect(catalog.getState().itemById('itm-1')).toBeDefined();
    expect(catalog.getState().batches.some((b) => b.itemId === 'itm-1')).toBe(true);
  });

  it('deletes a zero-stock item together with its batches and offers', () => {
    const created = catalog.getState().addItem(draft);
    catalog.setState((s) => ({
      batches: [
        ...s.batches,
        { id: 'bat-zero', itemId: created.id, batchNo: 'Z', expiryDate: '2027-01-01', receivedDate: '2026-01-01', qtyOnHand: 0, purchasePrice: 1, purchaseDiscountPercent: 0, costPrice: 1 },
      ],
      offers: [
        ...s.offers,
        { id: 'off-test', itemId: created.id, type: 'percent', percent: 0.1, activeFrom: '2026-01-01', activeTo: '2027-01-01', label: 'Test' },
      ],
    }));

    catalog.getState().deleteItem(created.id);

    expect(catalog.getState().itemById(created.id)).toBeUndefined();
    expect(catalog.getState().batches.some((b) => b.itemId === created.id)).toBe(false);
    expect(catalog.getState().offers.some((o) => o.itemId === created.id)).toBe(false);
  });

  it('adopts imported rows by barcode without renumbering the local item', () => {
    const existing = catalog.getState().itemById('itm-1')!;
    catalog.getState().upsertImportedItems([{
      ...draft,
      id: `sql-${existing.barcode}`,
      barcode: existing.barcode,
      nameEn: 'Imported Name',
      basePrice: 9,
    }]);
    const after = catalog.getState().itemById('itm-1')!;
    expect(after.id).toBe('itm-1');
    expect(after.itemNo).toBe(existing.itemNo);
    expect(after.nameEn).toBe('Imported Name');
    expect(after.basePrice).toBe(9);
    expect(catalog.getState().items.filter((i) => i.barcode === existing.barcode)).toHaveLength(1);
  });

  it('keeps a second cosmetic sharing a barcode as a new imported item', () => {
    const shared = '6281007000099';
    const first = catalog.getState().addItem({
      ...draft,
      barcode: shared,
      nameEn: 'Day Cream',
      category: 'Cosmetics',
      categoryId: 4,
    });

    catalog.getState().upsertImportedItems([{
      ...draft,
      id: 'imp-night-cream',
      barcode: shared,
      nameEn: 'Night Cream',
      category: 'Medicated Cosmetics',
      categoryId: 44,
    }]);

    const owners = catalog.getState().items.filter((item) => item.barcode === shared);
    expect(owners).toHaveLength(2);
    expect(owners.map((item) => item.nameEn).sort()).toEqual(['Day Cream', 'Night Cream']);
    expect(catalog.getState().itemById(first.id)?.nameEn).toBe('Day Cream');
    expect(catalog.getState().items.some((item) => item.id === 'imp-night-cream')).toBe(true);
  });

  it('assigns a local item number to a genuinely new imported item', () => {
    catalog.getState().upsertImportedItems([{ ...draft, id: 'imp-1' }]);
    const created = catalog.getState().items.find((i) => i.barcode === draft.barcode)!;
    expect(created.id).toBe('imp-1');
    expect(created.itemNo).toBe(1011);
    expect(created.isActive).toBe(true); // SQL sync omits this branch-local field
  });

  // Regression: a ladder saved on the item card (05413868100693: 1 box = 2 strips,
  // 1 strip = 16 tablets) must survive adoption and arrive on other terminals via sync.
  it('adopts the server pack ladder, clears it on an explicit null, and keeps local on absent', () => {
    const existing = catalog.getState().itemById('itm-1')!;
    const ladder = { cartonSize: 1, boxSize: 2, stripSize: 16 };

    catalog.getState().upsertImportedItems([{
      ...draft, id: `sql-${existing.barcode}`, barcode: existing.barcode, pack: ladder,
    }]);
    expect(catalog.getState().itemById('itm-1')?.pack).toEqual(ladder);

    // Older payload without the field: local ladder untouched.
    catalog.getState().upsertImportedItems([{
      ...draft, id: `sql-${existing.barcode}`, barcode: existing.barcode,
    }]);
    expect(catalog.getState().itemById('itm-1')?.pack).toEqual(ladder);

    // Explicit clear from the server removes it.
    catalog.getState().upsertImportedItems([{
      ...draft, id: `sql-${existing.barcode}`, barcode: existing.barcode, pack: null,
    }]);
    expect(catalog.getState().itemById('itm-1')?.pack).toBeUndefined();
  });

  it('keeps a locally discontinued item inactive when the shared catalogue syncs', () => {
    const existing = catalog.getState().itemById('itm-1')!;
    catalog.getState().setItemActive(existing.id, false);
    catalog.getState().upsertImportedItems([{
      ...draft,
      id: `sql-${existing.barcode}`,
      barcode: existing.barcode,
      nameEn: 'Synced From SQL',
    }]);
    const after = catalog.getState().itemById('itm-1')!;
    expect(after.nameEn).toBe('Synced From SQL');
    expect(after.isActive).toBe(false);
  });
});

describe('catalogStore convertStockToBase', () => {
  it('recounts every batch in tablets and divides the per-unit prices', () => {
    // Seeds: 120 strips (cost 2.80) + 18 strips (cost 2.60) = 138 strips.
    catalog.getState().convertStockToBase('itm-1', 20);

    const big = catalog.getState().batchById('bat-1a')!;
    const small = catalog.getState().batchById('bat-1b')!;
    expect(big.qtyOnHand).toBe(2400);
    expect(small.qtyOnHand).toBe(360);
    expect(big.purchasePrice).toBe(0.175); // 3.50 / 20
    expect(big.costPrice).toBe(0.14); // 2.80 / 20
    expect(small.costPrice).toBe(0.13); // 2.60 / 20
    // Stock value is unchanged: 138 strips worth 2.80/2.60 each.
    expect(big.qtyOnHand * big.costPrice + small.qtyOnHand * small.costPrice).toBeCloseTo(120 * 2.8 + 18 * 2.6, 6);
  });

  it('leaves other items alone', () => {
    catalog.getState().convertStockToBase('itm-1', 20);
    expect(catalog.getState().batchById('bat-10a')?.qtyOnHand).toBe(40);
  });

  it('scales a batch sale-price override from the old unit to the box price', () => {
    catalog.setState((s) => ({
      batches: s.batches.map((b) => (b.id === 'bat-1a' ? { ...b, salePriceOverride: 5 } : b)),
    }));
    // 5.00 per strip, 10 strips per box -> packed pricing must read 50.00 per box, not 5.00.
    catalog.getState().convertStockToBase('itm-1', 20, { cartonSize: 10, boxSize: 10, stripSize: 20 });
    expect(catalog.getState().batchById('bat-1a')?.salePriceOverride).toBe(50);
  });

  it('is a no-op for a factor of 1 or less', () => {
    const before = catalog.getState().batches;
    catalog.getState().convertStockToBase('itm-1', 1);
    catalog.getState().convertStockToBase('itm-1', 0);
    expect(catalog.getState().batches).toEqual(before);
  });
});
