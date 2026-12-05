// Read-only shared catalogue from this app's SQL mirror. Every branch terminal keeps its own
// offline-first localStorage copy, so a master row imported on one terminal would otherwise never
// appear on another. Only item-master fields are returned - batches/stock remain branch-owned and
// are never part of this sync.
import type { ItemImportPayloadRow } from '../utils/itemImport';
import { tenantStorageKey } from '../utils/tenantStorage';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';
const VERSION_KEY = 'pharmacy-catalog-version';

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

function writeCatalogVersion(version: string) {
  try {
    globalThis.localStorage?.setItem(tenantStorageKey(VERSION_KEY), version);
  } catch {
    // Storage blocked: the next sync simply re-reads the body.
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
}

export async function getSharedCatalog(signal?: AbortSignal): Promise<SharedCatalogResult> {
  const known = readCatalogVersion();
  const query = known ? `?v=${encodeURIComponent(known)}` : '';
  const res = await fetch(`${BASE_URL}/api/items${query}`, {
    // The version query is the cache key; no-store keeps a stale browser entry from masking a
    // changed catalogue.
    cache: 'no-store',
    signal,
    headers: authHeaders(),
  });
  if (res.status === 304) return { items: [], notModified: true };
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Catalog sync failed (${res.status})`);
  }
  const version = res.headers.get('X-Catalogue-Version') ?? res.headers.get('ETag');
  if (version && version === known) return { items: [], notModified: true };
  const body = await res.json().catch(() => ({}));
  if (!Array.isArray(body.items)) return { items: [], notModified: false };
  // Only remember the token for a body we actually parsed and accepted; otherwise a malformed
  // response could make every later boot skip the merge forever.
  if (version) writeCatalogVersion(version);
  // Alias codes are part of the shared master. Normalise the wire shape here so an older server (or
  // a malformed row) cannot push a non-array into the offline catalogue and break barcode lookup.
  const items = (body.items as Array<SharedCatalogItem & { barcodes?: unknown }>).map((row) => ({
    ...row,
    barcodes: Array.isArray(row.barcodes)
      ? row.barcodes.filter((code): code is string => typeof code === 'string')
      : [],
  }));
  return { items, notModified: false };
}
