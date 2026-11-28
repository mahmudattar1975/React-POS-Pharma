// SEC-07 residual: two companies sharing one browser profile must not read each other's persisted
// local-first business data. Legacy untagged keys belong to the default company only.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tenantJSONStorage, tenantStorageKey } from './tenantStorage';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
    key: () => null,
    length: 0,
  };
}

function jwtWith(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${header}.${payload}.signature`;
}

let local: Storage;
let session: Storage;

beforeEach(() => {
  local = memoryStorage();
  session = memoryStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
});

describe('tenant-scoped browser storage', () => {
  it('adopts a legacy untagged key once for the default company', () => {
    local.setItem('pharmacy-sales', '{"state":{"invoices":[]}}');
    const storage = tenantJSONStorage<any>()!;

    expect(storage.getItem('pharmacy-sales')).toEqual({ state: { invoices: [] } });
    expect(local.getItem('pharmacy-sales:cc-co-001')).toBe('{"state":{"invoices":[]}}');
  });

  it('never reads legacy untagged data for a non-default company', () => {
    session.setItem('pharmacy-auth-token', jwtWith({ companyId: 'co-2', branchId: 'br-2' }));
    local.setItem('pharmacy-sales', '{"state":{"invoices":["secret"]}}');
    const storage = tenantJSONStorage<any>()!;

    expect(storage.getItem('pharmacy-sales')).toBeNull();
    expect(local.getItem('pharmacy-sales:co-2')).toBeNull();
  });

  it('writes and removes only the current company namespace', () => {
    session.setItem('pharmacy-auth-token', jwtWith({ companyId: 'co-2', branchId: 'br-2' }));
    local.setItem('pharmacy-sales:cc-co-001', '{"state":{"invoices":["company-1"]}}');
    const storage = tenantJSONStorage<any>()!;

    storage.setItem('pharmacy-sales', { state: { invoices: ['company-2'] } } as any);
    expect(local.getItem('pharmacy-sales:co-2')).toContain('company-2');
    expect(local.getItem('pharmacy-sales:cc-co-001')).toContain('company-1');

    storage.removeItem('pharmacy-sales');
    expect(local.getItem('pharmacy-sales:co-2')).toBeNull();
    expect(local.getItem('pharmacy-sales:cc-co-001')).toContain('company-1');
  });

  it('accepts .NET URI claim spellings and numeric store numbers', () => {
    session.setItem('pharmacy-auth-token', jwtWith({
      'http://schemas.microsoft.com/ws/2008/06/identity/claims/companyid': 'co-uri',
      storeNo: 42,
    }));

    expect(tenantStorageKey('pharmacy-sales')).toBe('pharmacy-sales:co-uri');
  });
});
