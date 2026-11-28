// SEC-07 residual: local-first stores are authoritative, but browser storage must not mix tenants
// sharing one profile. Persisted business data is namespaced by the company claim in the current
// JWT. The token stays in sessionStorage (SEC-11); only its non-secret claim payload is decoded here.
// Legacy untagged keys are adopted once for the default company only - never for another tenant.
import { createJSONStorage, type StateStorage } from 'zustand/middleware';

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
