// Patient-safety regression guard: an expired batch must never become a sale line, whether it is
// reached by a direct add, a name pick, a plain barcode scan, or a GS1 DataMatrix scan. FEFO order,
// null-expiry ("no expiry") stock and serial identity must stay untouched.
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

const GS = '\x1d';
const dateOffset = (days: number) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const item: Item = {
  id: 'itm-med',
  barcode: '6281007320021',
  nameAr: 'دواء',
  nameEn: 'Test Medicine',
  unit: 'Bottle',
  category: 'Antibiotics',
  basePrice: 12,
  vatRate: 0,
  requiresBatchTracking: true,
  reorderLevel: 5,
};

function batch(id: string, expiryDate: string | null, overrides: Partial<Batch> = {}): Batch {
  return {
    id,
    itemId: item.id,
    batchNo: id,
    expiryDate,
    receivedDate: '2026-01-01',
    qtyOnHand: 10,
    purchasePrice: 7.5,
    purchaseDiscountPercent: 0,
    costPrice: 7.5,
    ...overrides,
  };
}

function datamatrix(batchNo: string, serialNo: string, expiry = '270301'): string {
  return `010628100732002117${expiry}10${batchNo}${GS}21${serialNo}`;
}

beforeAll(async () => {
  catalog = (await import('./catalogStore')).useCatalogStore;
  cart = (await import('./cartStore')).useCartStore;
});

beforeEach(() => {
  catalog.setState({
    items: [item],
    batches: [batch('GOOD', dateOffset(30))],
    offers: [],
    receivingLog: [],
  });
  cart.getState().clear();
});

describe('central sale-line guard', () => {
  it('refuses a direct add of an expired batch', () => {
    const expired = batch('OLD', dateOffset(-3));
    catalog.setState((s) => ({ ...s, batches: [expired] }));

    expect(cart.getState().addLineForBatch(item, expired, 1)).toBe(false);
    expect(cart.getState().lines).toHaveLength(0);
  });

  it('still accepts a batch with no expiry date', () => {
    const noExpiry = batch('NO-EXPIRY', null);
    catalog.setState((s) => ({ ...s, batches: [noExpiry] }));

    expect(cart.getState().addLineForBatch(item, noExpiry, 1)).toBe(true);
    expect(cart.getState().lines).toHaveLength(1);
    expect(cart.getState().lines[0].batchId).toBe('NO-EXPIRY');
  });

  it('does not let an expired batch join a line already on the cart', () => {
    const good = batch('GOOD', dateOffset(30));
    const expired = batch('OLD', dateOffset(-3));
    cart.getState().addLineForBatch(item, good, 1);

    expect(cart.getState().addLineForBatch(item, expired, 1)).toBe(false);
    expect(cart.getState().lines).toHaveLength(1);
    expect(cart.getState().lines[0].batchId).toBe('GOOD');
  });
});

describe('name pick and plain barcode scan', () => {
  it('reports all-expired instead of out-of-stock when no batch is sellable', () => {
    catalog.setState((s) => ({ ...s, batches: [batch('OLD', dateOffset(-3))] }));

    expect(cart.getState().pickItem(item)).toEqual({
      type: 'all-batches-expired',
      item,
    });
  });

  it('skips expired batches but keeps FEFO order over the sellable ones', () => {
    catalog.setState((s) => ({
      ...s,
      batches: [
        batch('EXPIRED', dateOffset(-1)),
        batch('LATER', dateOffset(60)),
        batch('SOON', dateOffset(10)),
        batch('NO-EXPIRY', null),
      ],
    }));

    const result = cart.getState().pickItem(item) as { type: string; batches?: Batch[] };
    expect(result.type).toBe('choose-batch');
    expect(result.batches?.map((b) => b.batchNo)).toEqual(['SOON', 'LATER', 'NO-EXPIRY']);
    cart.getState().addLineForBatch(item, result.batches![0], 1);
    expect(cart.getState().lines[0].batchNo).toBe('SOON');
  });

  it('offers only sellable batches in the picker and exposes expired rows for display', () => {
    const expired = batch('EXPIRED', dateOffset(-1));
    catalog.setState((s) => ({
      ...s,
      batches: [expired, batch('SOON', dateOffset(10)), batch('LATER', dateOffset(60))],
    }));

    const result = cart.getState().pickItem(item) as {
      type: string;
      batches?: Batch[];
      expiredBatches?: Batch[];
    };
    expect(result.type).toBe('choose-batch');
    expect(result.batches?.map((b) => b.batchNo)).toEqual(['SOON', 'LATER']);
    expect(result.expiredBatches?.map((b) => b.batchNo)).toEqual(['EXPIRED']);
  });

  it('gives the clear all-expired message for a plain barcode scan', async () => {
    catalog.setState((s) => ({ ...s, batches: [batch('OLD', dateOffset(-3))] }));

    expect(await cart.getState().scan(item.barcode)).toEqual({
      type: 'all-batches-expired',
      item,
    });
    expect(cart.getState().lines).toHaveLength(0);
  });
});

describe('GS1 batch scans', () => {
  it('refuses a DataMatrix pack whose named batch has expired', async () => {
    catalog.setState((s) => ({ ...s, batches: [batch('OLD', dateOffset(-3))] }));

    expect(await cart.getState().scan(datamatrix('OLD', 'SN-1'))).toEqual({
      type: 'expired-batch',
      itemNameEn: 'Test Medicine',
      batchNo: 'OLD',
    });
    expect(cart.getState().lines).toHaveLength(0);
  });

  it('does not swap an expired scanned lot for a valid lot with the same expiry date', async () => {
    const expiry = dateOffset(-2);
    catalog.setState((s) => ({
      ...s,
      batches: [
        batch('OLD', expiry, { id: 'bat-old' }),
        batch('GOOD', dateOffset(30), { id: 'bat-good' }),
      ],
    }));

    // A GS1 scan without a batch AI falls back to expiry; the expired match must still be refused
    // even though another batch is sellable.
    const noBatchAi = `010628100732002117${expiry.replaceAll('-', '').slice(2)}`;
    expect(await cart.getState().scan(noBatchAi)).toMatchObject({
      type: 'expired-batch',
      batchNo: 'OLD',
    });
    expect(cart.getState().lines).toHaveLength(0);
  });

  it('still sells a valid named batch when another batch is expired', async () => {
    catalog.setState((s) => ({
      ...s,
      batches: [batch('OLD', dateOffset(-3)), batch('GOOD', dateOffset(30))],
    }));

    expect(await cart.getState().scan(datamatrix('GOOD', 'SN-2'))).toMatchObject({
      type: 'added',
      item,
    });
    const [line] = cart.getState().lines;
    expect(line.batchNo).toBe('GOOD');
    expect(line.serials?.map((s) => s.serialNo)).toEqual(['SN-2']);
  });
});
