// SEC-07 residual: local-first stores are authoritative, but browser storage must not mix tenants
// sharing one profile. Persisted business data is namespaced by the company claim in the current
// JWT. The token stays in sessionStorage (SEC-11); only its non-secret claim payload is decoded here.
// Legacy untagged keys are adopted once for the default company only - never for another tenant.
import {
  createJSONStorage,
  type PersistStorage,
  type StateStorage,
  type StorageValue,
} from 'zustand/middleware';

export const DEFAULT_TENANT_COMPANY_ID = 'cc-co-001';
export const LEGACY_TENANT_BRANCH_ID = 'cc-br-001';
const TOKEN_KEY = 'pharmacy-auth-token';

const COMPANY_CLAIMS = [
  'companyId',
  'tenantCompanyId',
  'company',
  'http://schemas.microsoft.com/ws/2008/06/identity/claims/companyid',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/companyid',
];
const BRANCH_CLAIMS = [
  'branchId',
  'storeNo',
  'branch',
  'http://schemas.microsoft.com/ws/2008/06/identity/claims/branchid',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/branchid',
];

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return payload && typeof payload === 'object' ? payload as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function claim(payload: Record<string, unknown> | null, names: string[]): string | null {
  if (!payload) return null;
  for (const name of names) {
    const value = payload[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

export function tenantClaimsFromSession(): { companyId: string; branchId: string } {
  let token: string | null = null;
  try {
    token = globalThis.sessionStorage?.getItem(TOKEN_KEY) ?? null;
  } catch {
    // Storage can be blocked by browser policy; fall back to the single-company default.
  }
  const payload = token ? decodeJwtPayload(token) : null;
  return {
    companyId: claim(payload, COMPANY_CLAIMS) ?? DEFAULT_TENANT_COMPANY_ID,
    branchId: claim(payload, BRANCH_CLAIMS) ?? LEGACY_TENANT_BRANCH_ID,
  };
}

export function tenantStorageKey(name: string, companyId?: string): string {
  return `${name}:${companyId ?? tenantClaimsFromSession().companyId}`;
}

// Zustand StateStorage wrapper. `name` stays the logical store name in source; the physical key is
// always namespaced by the verified tenant company in the current tab's JWT.
export function tenantStateStorage(): StateStorage {
  return {
    getItem: (name) => {
      const { companyId } = tenantClaimsFromSession();
      const namespaced = tenantStorageKey(name, companyId);
      const local = globalThis.localStorage;
      const found = local?.getItem(namespaced);
      if (found !== null && found !== undefined) return found;
      // Adopt pre-SEC-07 untagged data only for the default single-company install.
      if (companyId === DEFAULT_TENANT_COMPANY_ID) {
        const legacy = local?.getItem(name);
        if (legacy !== null && legacy !== undefined) {
          local?.setItem(namespaced, legacy);
          return legacy;
        }
      }
      return null;
    },
    setItem: (name, value) => {
      globalThis.localStorage?.setItem(tenantStorageKey(name), value);
    },
    removeItem: (name) => {
      globalThis.localStorage?.removeItem(tenantStorageKey(name));
    },
  };
}

export function tenantJSONStorage<T>() {
  return createJSONStorage<T>(() => tenantStateStorage());
}

// The catalogue's version token must only advance after its rows are actually in storage. A quota
// failure is swallowed so an unrelated sale still works, but the sync caller must see that the
// multi-MB `items` slice did not land - otherwise the terminal would advertise a version it does
// not hold and every future boot would answer 304 and stay on the incomplete copy.
const itemsPersistFailures = new Map<string, string>();

export function itemsPersistError(storeName: string): string | null {
  return itemsPersistFailures.get(storeName) ?? null;
}

interface SliceCacheEntry {
  ref: unknown;
  json: string | undefined;
}

// The catalogue is the one persisted store that grows to thousands of rows and several MB. Writing
// it as one JSON blob on every set() meant a sale (which decrements a batch) re-stringified and
// re-wrote the entire item master synchronously, blocking the main thread. This PersistStorage keeps
// the large `items` slice in its own key and rewrites it only when that array's identity changes;
// every other slice is small and still written on each set. The old single-blob layout is read once
// and replaced on the first write, so existing terminals keep their data.
export function tenantPersistStorage<S>(): PersistStorage<S> {
  const stateStorage = tenantStateStorage();
  const caches = new Map<string, Map<string, SliceCacheEntry>>();

  function cacheFor(name: string): Map<string, SliceCacheEntry> {
    let cache = caches.get(name);
    if (!cache) {
      cache = new Map();
      caches.set(name, cache);
    }
    return cache;
  }

  function parse<T>(raw: string | null): T | undefined {
    if (raw === null || raw === undefined) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }

  // localStorage is synchronous here; the StateStorage type also permits a Promise for async
  // backends, which this wrapper never uses.
  function read(key: string): string | null {
    const value = stateStorage.getItem(key);
    return typeof value === 'string' ? value : null;
  }

  function write(storeName: string, key: string, value: string): boolean {
    try {
      stateStorage.setItem(key, value);
      // A successful items write clears an earlier failure: storage is caught up again.
      if (key === `${storeName}:items`) itemsPersistFailures.delete(storeName);
      return true;
    } catch (err) {
      // A quota failure must not make an unrelated stock or cart action throw. The in-memory store
      // stays authoritative for this tab; the next successful write catches storage up.
      if (key === `${storeName}:items`) {
        itemsPersistFailures.set(storeName, err instanceof Error ? err.message : String(err));
      }
      console.warn(`[catalog] could not persist ${key}`, err);
      return false;
    }
  }

  return {
    getItem: (name) => {
      const itemsKey = `${name}:items`;
      const rawItems = read(itemsKey);
      if (rawItems !== null) {
        const items = parse<unknown>(rawItems);
        const rest = parse<{ state?: Record<string, unknown>; version?: number }>(
          read(`${name}:rest`),
        ) ?? {};
        if (items !== undefined) {
          // Seed the cache so the first set() after hydration does not rewrite a multi-MB array
          // that has not changed.
          cacheFor(name).set('items', { ref: items, json: rawItems });
        }
        return {
          state: { ...(rest.state ?? {}), ...(items !== undefined ? { items } : {}) } as S,
          version: rest.version ?? 0,
        } satisfies StorageValue<S>;
      }
      // Recovery: items slice missing (quota failure in older build) but rest exists.
      // Keep rest (batches/receivingLog/offers) and let boot sync restore items from server.
      const rawRest = read(`${name}:rest`);
      if (rawRest !== null) {
        const rest = parse<{ state?: Record<string, unknown>; version?: number }>(rawRest) ?? {};
        console.warn(`[catalog] missing ${itemsKey}; recovering rest state without items`);
        return {
          state: { ...(rest.state ?? {}) } as S,
          version: rest.version ?? 0,
        } satisfies StorageValue<S>;
      }
      // One-time read of the pre-split layout. The first set() writes the split keys and removes it.
      const legacy = read(name);
      if (legacy === null) return null;
      return parse<StorageValue<S>>(legacy) ?? null;
    },
    setItem: (name, value) => {
      const state = (value.state ?? {}) as Record<string, unknown>;
      const cache = cacheFor(name);
      const itemsRef = state.items;
      const cachedItems = cache.get('items');
      let itemsOk = cachedItems?.ref === itemsRef && read(`${name}:items`) !== null;
      if (!cachedItems || cachedItems.ref !== itemsRef) {
        const json = JSON.stringify(itemsRef ?? []);
        // Remember the slice only after it really landed, so a quota failure is retried by the next
        // set instead of being recorded as persisted.
        if (write(name, `${name}:items`, json)) {
          cache.set('items', { ref: itemsRef, json });
          itemsOk = true;
        } else {
          itemsOk = false;
        }
      }
      const parts: string[] = [];
      for (const key of Object.keys(state)) {
        if (key === 'items') continue;
        const ref = state[key];
        let entry = cache.get(key);
        if (!entry || entry.ref !== ref) {
          entry = { ref, json: JSON.stringify(ref) };
          cache.set(key, entry);
        }
        if (entry.json === undefined) continue;
        parts.push(`${JSON.stringify(key)}:${entry.json}`);
      }
      write(
        name,
        `${name}:rest`,
        `{"state":{${parts.join(',')}},"version":${JSON.stringify(value.version ?? 0)}}`,
      );
      // Only drop the legacy blob once the split items slice is actually in storage.
      // Otherwise a quota failure would leave rest-only keys and lose the catalogue on refresh.
      if (itemsOk) stateStorage.removeItem(name);
    },
    removeItem: (name) => {
      stateStorage.removeItem(name);
      stateStorage.removeItem(`${name}:items`);
      stateStorage.removeItem(`${name}:rest`);
      caches.delete(name);
    },
  };
}
