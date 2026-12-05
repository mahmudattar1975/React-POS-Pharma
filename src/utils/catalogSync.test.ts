// Regression tests for the boot catalogue sync. A terminal must never advertise a catalogue
// version whose rows never reached storage, and a 304 whose count proves the local copy is short
// must download the body instead of reporting "already up to date" forever.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedCatalogItem, SharedCatalogResult } from '../api/catalogApi';
import { seedBatches, seedItems, seedOffers } from './seedData';
import { CATALOG_STORE_NAME } from '../store/catalogStore';
import { itemsPersistError, tenantStorageKey } from './tenantStorage';

const memory = new Map<string, string>();
let failItemsWrites = false;

vi.stubGlobal('localStorage', {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    // The multi-MB items slice is the write that can exceed the browser quota. The tiny version
    // token must still succeed so the test reproduces the real failure mode exactly.
    if (failItemsWrites && key.startsWith('pharmacy-catalog:items')) {
      throw new Error('QuotaExceededError');
    }
    memory.set(key, value);
  },
  removeItem: (key: string) => void memory.delete(key),
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
});

vi.stubGlobal('sessionStorage', {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
  clear: () => undefined,
  key: () => null,
  length: 0,
});

const { getSharedCatalogMock } = vi.hoisted(() => ({ getSharedCatalogMock: vi.fn() }));

vi.mock('../api/catalogApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/catalogApi')>();
  return { ...actual, getSharedCatalog: getSharedCatalogMock };
});

type CatalogModule = typeof import('../store/catalogStore');
type SyncModule = typeof import('./catalogSync');

let catalog: CatalogModule['useCatalogStore'];
let syncSharedCatalog: SyncModule['syncSharedCatalog'];

beforeAll(async () => {
  catalog = (await import('../store/catalogStore')).useCatalogStore;
  syncSharedCatalog = (await import('./catalogSync')).syncSharedCatalog;
});

function wireRow(n: number): SharedCatalogItem {
  const barcode = `06297000720${String(n).padStart(3, '0')}`;
  return {
    id: `imp-${n}`,
    barcode,
    itemNo: 200_000 + n,
    itemCode: `ITM-${n}`,
    gtin: barcode,
    barcodes: [],
    nameEn: `Synced Item ${n}`,
    nameAr: 'صنف',
    unit: 'Box',
    category: 'Test',
    basePrice: 10,
    vatRate: 0.15,
    requiresBatchTracking: true,
    reorderLevel: 0,
    isTaxable: true,
  };
}

function result(overrides: Partial<SharedCatalogResult>): SharedCatalogResult {
  return { items: [], notModified: false, version: 'v2', total: 0, ...overrides };
}

const versionKey = tenantStorageKey('pharmacy-catalog-version');
const countKey = tenantStorageKey('pharmacy-catalog-count');

beforeEach(() => {
  failItemsWrites = false;
  getSharedCatalogMock.mockReset();
  memory.clear();
  catalog.setState({
    items: seedItems,
    batches: seedBatches,
    offers: seedOffers,
    importedTransfers: [],
    receivingLog: [],
    wasfatyMappingLog: [],
  });
});

describe('catalogue version commit', () => {
  it('commits the server version and count only after the rows are merged and persisted', async () => {
    getSharedCatalogMock.mockResolvedValue(
      result({ items: [wireRow(1)], version: 'v2', total: 1 }),
    );

    const count = await syncSharedCatalog();

    expect(count).toBe(1);
    expect(catalog.getState().findItemsByBarcode(wireRow(1).barcode)).toHaveLength(1);
    expect(memory.get(versionKey)).toBe('v2');
    expect(memory.get(countKey)).toBe('1');
  });

  it('leaves the previous version and count behind when the items write hits the quota', async () => {
    memory.set(versionKey, 'v1');
    memory.set(countKey, '1');
    failItemsWrites = true;
    getSharedCatalogMock.mockResolvedValue(
      result({ items: [wireRow(2)], version: 'v2', total: 1 }),
    );

    const count = await syncSharedCatalog();

    // The tab can still sell the row from memory, but it must not claim to have stored it.
    expect(count).toBe(1);
    expect(catalog.getState().findItemsByBarcode(wireRow(2).barcode)).toHaveLength(1);
    expect(memory.get(versionKey)).toBe('v1');
    expect(memory.get(countKey)).toBe('1');
    expect(itemsPersistError(CATALOG_STORE_NAME)).not.toBeNull();
  });
});

describe('incomplete local catalogue self-heal', () => {
  it('forces a full fetch when the committed count no longer matches the server', async () => {
    memory.set(versionKey, 'v1');
    memory.set(countKey, '1');
    const total = 11;
    getSharedCatalogMock
      .mockResolvedValueOnce(result({ notModified: true, version: 'v1', total }))
      .mockResolvedValueOnce(result({ items: [wireRow(3)], version: 'v1', total }));

    const count = await syncSharedCatalog();

    expect(count).toBe(1);
    expect(getSharedCatalogMock).toHaveBeenCalledTimes(2);
    expect(getSharedCatalogMock.mock.calls[1]?.[1]).toEqual({ force: true });
    expect(catalog.getState().findItemsByBarcode(wireRow(3).barcode)).toHaveLength(1);
    expect(memory.get(versionKey)).toBe('v1');
    expect(memory.get(countKey)).toBe('11');
  });

  it('forces one full fetch for a pre-fix terminal with a version but no committed count', async () => {
    memory.set(versionKey, 'v1');
    getSharedCatalogMock
      .mockResolvedValueOnce(result({ notModified: true, version: 'v1', total: 11 }))
      .mockResolvedValueOnce(result({ items: [wireRow(4)], version: 'v1', total: 11 }));

    await syncSharedCatalog();

    expect(getSharedCatalogMock).toHaveBeenCalledTimes(2);
    expect(memory.get(countKey)).toBe('11');
  });

  it('keeps the cheap 304 when the committed count matches the server', async () => {
    memory.set(versionKey, 'v1');
    memory.set(countKey, String(seedItems.length));
    getSharedCatalogMock.mockResolvedValue(
      result({ notModified: true, version: 'v1', total: seedItems.length }),
    );

    const count = await syncSharedCatalog();

    expect(count).toBeNull();
    expect(getSharedCatalogMock).toHaveBeenCalledTimes(1);
  });
});
