// Read-only shared catalogue from this app's SQL mirror. Every branch terminal keeps its own
// offline-first localStorage copy, so a master row imported on one terminal would otherwise never
// appear on another. Only item-master fields are returned - batches/stock remain branch-owned and
// are never part of this sync.
import type { ItemImportPayloadRow } from '../utils/itemImport';
import { tenantStorageKey } from '../utils/tenantStorage';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';
const VERSION_KEY = 'pharmacy-catalog-version';
const COUNT_KEY = 'pharmacy-catalog-count';

// The catalogue response is several MB. The server fingerprints the catalogue tables and returns a
// version token; sending it back as ?v= lets an unchanged catalogue answer 304 before any rows are
// read, so a terminal boot does not download, parse, merge or persist 4.6 MB again.
// The token is tenant-scoped like every other persisted key.
function readCatalogVersion(): string | null {
  try {
    return globalThis.localStorage?.getItem(tenantStorageKey(VERSION_KEY)) ?? null;
  } catch {
    return null;
  }
}

// Only the sync caller commits a version, and only after the rows are merged and persisted. Writing
// it here used to advance the token even when the multi-MB localStorage write failed, leaving the
// terminal answering 304 forever for a catalogue it never actually held.
export function writeCatalogVersion(version: string, total: number | null) {
  try {
    globalThis.localStorage?.setItem(tenantStorageKey(VERSION_KEY), version);
    // The count recorded alongside the version is the proof that its rows persisted: a later 304 is
    // only trusted when this count still matches the server's. A pre-fix terminal has a version but
    // no count, so it performs one full fetch and repairs itself.
    if (total === null) {
      globalThis.localStorage?.removeItem(tenantStorageKey(COUNT_KEY));
    } else {
      globalThis.localStorage?.setItem(tenantStorageKey(COUNT_KEY), String(total));
    }
  } catch {
    // Storage blocked: the next sync simply re-reads the body.
  }
}

export function readCatalogCount(): number | null {
  try {
    const raw = globalThis.localStorage?.getItem(tenantStorageKey(COUNT_KEY));
    if (raw === null || raw === undefined) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

// isActive is deliberately absent: it is branch-local (a terminal may discontinue an item without
// changing the shared master), so syncing a SQL row must never overwrite that flag.
// The item-master flags below are SQL-backed, so a boot sync carries them to every terminal. The
// frontend keeps `hasExpiry`; SQL stores the inverse as `requiresExpiryDate` and the route maps it.
export type SharedCatalogItem = Omit<ItemImportPayloadRow, 'isActive'> & {
  id: string;
  brandId?: number | null;
  costPrice?: number | null;
  hasExpiry?: boolean;
  requiresPrescription?: boolean;
  isControlledDrug?: boolean;
  isTaxable?: boolean;
  isTemperatureSensitive?: boolean;
  requiresSerialNumber?: boolean;
  isNarcotic?: boolean;
};

export interface SharedCatalogResult {
  items: SharedCatalogItem[];
  // True when the server's ETag matched this terminal's copy, so the caller can skip the merge and
  // the multi-MB localStorage write that follows it.
  notModified: boolean;
  // Version of the body (or the requested version on a 304). The caller commits it only after the
  // merge and persist succeed.
  version: string | null;
  // Server row count, sent on every response. The sync records it with the version and only trusts
  // a later 304 when the server still reports the same count, so a version whose rows never
  // persisted cannot keep the terminal on an incomplete copy.
  total: number | null;
}

export interface SharedCatalogOptions {
  // Bypass the ?v= fast path and download the rows even when the local token matches. Used when the
  // server count proves this terminal's local copy is incomplete.
  force?: boolean;
}

// Normalise the wire shape so a malformed row can never push a non-array into the
// offline catalogue and break barcode lookup (shared by full sync, search and lookup).
function normalizeSharedItems(rows: Array<SharedCatalogItem & { barcodes?: unknown }>): SharedCatalogItem[] {
  return rows.map((row) => ({
    ...row,
    barcodes: Array.isArray(row.barcodes)
      ? row.barcodes.filter((code): code is string => typeof code === 'string')
      : [],
  }));
}

function catalogueCount(res: Response): number | null {
  const raw = res.headers.get('X-Catalogue-Count');
  if (raw === null) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function getSharedCatalog(
  signal?: AbortSignal,
  options: SharedCatalogOptions = {},
): Promise<SharedCatalogResult> {
  const known = readCatalogVersion();
  const query = known && !options.force ? `?v=${encodeURIComponent(known)}` : '';
  const res = await fetch(`${BASE_URL}/api/items${query}`, {
    // The version query is the cache key; no-store keeps a stale browser entry from masking a
    // changed catalogue.
    cache: 'no-store',
    signal,
    headers: authHeaders(),
  });
  const total = catalogueCount(res);
  if (res.status === 304) {
    return { items: [], notModified: true, version: known, total };
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Catalog sync failed (${res.status})`);
  }
  const version = res.headers.get('X-Catalogue-Version') ?? res.headers.get('ETag');
  // A forced request must parse the body even when the server still reports the same version: the
  // whole point is to replace rows this terminal is missing.
  if (!options.force && version && version === known) {
    return { items: [], notModified: true, version, total };
  }
  const body = await res.json().catch(() => ({}));
  if (!Array.isArray(body.items)) {
    return { items: [], notModified: false, version, total };
  }
  // The caller commits the version after the merge/persist succeeds (see catalogSync); a malformed
  // response never reaches that point.
  const items = normalizeSharedItems(body.items as Array<SharedCatalogItem & { barcodes?: unknown }>);
  return { items, notModified: false, version, total };
}

export interface ItemSearchOptions {
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}

export interface ItemSearchResult {
  items: SharedCatalogItem[];
  total: number;
  page: number;
  pageSize: number;
}

// One page of server-side search instead of downloading the whole catalogue. Code-shaped
// queries seek the barcode/itemCode/GTIN/ItemNo/alias indexes; free text falls back to a
// name contains scan on the server. Callers should debounce keystrokes (~250 ms) and abort
// the superseded request via `signal` — see searchItemsDebounced.
export async function searchItems(q: string, options: ItemSearchOptions = {}): Promise<ItemSearchResult> {
  const params = new URLSearchParams({
    q,
    page: String(options.page ?? 1),
    pageSize: String(options.pageSize ?? 50),
  });
  const res = await fetch(`${BASE_URL}/api/items/search?${params}`, {
    cache: 'no-store',
    signal: options.signal,
    headers: authHeaders(),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Item search failed (${res.status})`);
  }
  const body = await res.json().catch(() => ({}));
  const rows = Array.isArray(body.items) ? (body.items as Array<SharedCatalogItem & { barcodes?: unknown }>) : [];
  return {
    items: normalizeSharedItems(rows),
    total: Number(body.total ?? 0),
    page: Number(body.page ?? options.page ?? 1),
    pageSize: Number(body.pageSize ?? options.pageSize ?? 50),
  };
}

export const ITEM_SEARCH_DEBOUNCE_MS = 250;

// Debounce + cancellation for type-ahead search: waits `delayMs` (250 ms by default) and
// rejects with AbortError if the caller's signal fires meanwhile, so a superseded keystroke
// never reaches the network. The caller aborts the previous controller per keystroke.
export async function searchItemsDebounced(
  q: string,
  options: ItemSearchOptions & { delayMs?: number } = {},
): Promise<ItemSearchResult> {
  const delayMs = options.delayMs ?? ITEM_SEARCH_DEBOUNCE_MS;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, delayMs);
    options.signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });
  return searchItems(q, options);
}

// Exact scan lookup against SQL (primary barcode, GTIN or alias code). Returns [] when the
// code is unknown; more than one row is only possible for a shared cosmetic primary code.
export async function getItemByBarcode(code: string, signal?: AbortSignal): Promise<SharedCatalogItem[]> {
  const res = await fetch(`${BASE_URL}/api/items/by-barcode/${encodeURIComponent(code)}`, {
    cache: 'no-store',
    signal,
    headers: authHeaders(),
  });
  if (res.status === 404) return [];
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Barcode lookup failed (${res.status})`);
  }
  const body = await res.json().catch(() => ({}));
  const rows = Array.isArray(body.items) ? (body.items as Array<SharedCatalogItem & { barcodes?: unknown }>) : [];
  return normalizeSharedItems(rows);
}
