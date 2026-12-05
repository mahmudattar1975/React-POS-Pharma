// The shared-catalogue client must treat the version token as an optimisation that can be bypassed.
// A forced fetch is how a terminal repairs a catalogue whose rows never persisted, so it must parse
// the body even when the server answers with the very version the terminal already holds.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getItemByBarcode, getSharedCatalog, readCatalogCount, searchItems, searchItemsDebounced, writeCatalogVersion,
} from './catalogApi';

const memory = new Map<string, string>();

vi.stubGlobal('localStorage', {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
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

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const row = {
  id: 'imp-1',
  barcode: '06297000720241',
  itemNo: 104783,
  itemCode: 'ITM-664',
  gtin: '06297000720241',
  barcodes: [],
  nameEn: 'LOTEMAX 0.5% EYE GEL',
  nameAr: 'صنف',
  unit: 'Box',
  category: 'Test',
  basePrice: 10,
  vatRate: 0.15,
  requiresBatchTracking: true,
  reorderLevel: 0,
  isTaxable: true,
};

function response(items: unknown, headers: Record<string, string>, status = 200): Response {
  return new Response(status === 304 ? null : JSON.stringify({ items }), { status, headers });
}

beforeEach(() => {
  memory.clear();
  fetchMock.mockReset();
});

describe('getSharedCatalog', () => {
  it('records the row count together with the version', () => {
    writeCatalogVersion('v1', 6913);

    expect(readCatalogCount()).toBe(6913);
  });

  it('reports the server count on a 304 so the caller can verify its local copy', async () => {
    writeCatalogVersion('v1', 6913);
    fetchMock.mockResolvedValue(
      response(null, { 'X-Catalogue-Version': 'v1', 'X-Catalogue-Count': '6913' }, 304),
    );

    const result = await getSharedCatalog();

    expect(result.notModified).toBe(true);
    expect(result.version).toBe('v1');
    expect(result.total).toBe(6913);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('?v=v1');
  });

  it('forces a parse even when the body carries the version the terminal already holds', async () => {
    writeCatalogVersion('v1', 1);
    fetchMock.mockResolvedValue(
      response([row], { 'X-Catalogue-Version': 'v1', 'X-Catalogue-Count': '1' }),
    );

    const result = await getSharedCatalog(undefined, { force: true });

    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain('?v=');
    expect(result.notModified).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.barcode).toBe('06297000720241');
    expect(result.version).toBe('v1');
    expect(result.total).toBe(1);
  });

  it('still skips a same-version body on a normal request', async () => {
    writeCatalogVersion('v1', 1);
    fetchMock.mockResolvedValue(
      response([row], { 'X-Catalogue-Version': 'v1', 'X-Catalogue-Count': '1' }),
    );

    const result = await getSharedCatalog();

    expect(result.notModified).toBe(true);
    expect(result.items).toEqual([]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('?v=v1');
  });

  it('does not throw when the body is malformed', async () => {
    fetchMock.mockResolvedValue(
      response(undefined, { 'X-Catalogue-Version': 'v2', 'X-Catalogue-Count': '5' }),
    );

    const result = await getSharedCatalog();

    expect(result.items).toEqual([]);
    expect(result.notModified).toBe(false);
    expect(result.version).toBe('v2');
    expect(result.total).toBe(5);
  });
});

describe('searchItems / getItemByBarcode', () => {
  it('requests one paginated search page and normalizes malformed alias lists', async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ items: [{ ...row, barcodes: 'not-an-array' }], total: 51, page: 2, pageSize: 50 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ));

    const result = await searchItems('lote', { page: 2, pageSize: 50, signal: controller.signal });

    const url = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(url).toContain('/api/items/search?');
    expect(url).toContain('q=lote');
    expect(url).toContain('page=2');
    expect(url).toContain('pageSize=50');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    expect(result.total).toBe(51);
    expect(result.page).toBe(2);
    expect(result.items[0]?.barcodes).toEqual([]);
  });

  it('returns [] for an unknown barcode and the matched row for a known one', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'item_not_found' }), { status: 404 }));
    await expect(getItemByBarcode('0000000000000')).resolves.toEqual([]);

    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ items: [row] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ));
    const found = await getItemByBarcode(row.barcode);
    expect(found).toHaveLength(1);
    expect(found[0]?.barcode).toBe(row.barcode);
    expect(String(fetchMock.mock.calls[1]?.[0] ?? '')).toContain(`/api/items/by-barcode/${row.barcode}`);
  });

  it('debounced search rejects without fetching when aborted during the wait', async () => {
    const controller = new AbortController();
    const pending = searchItemsDebounced('lote', { delayMs: 5_000, signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toThrow(/Aborted/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
