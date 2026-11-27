// SEC-11 regressions: the bearer token must never survive in localStorage, legacy sessions are
// migrated once, and logout clears both stores. Storage is stubbed before the module is imported
// because authStore restores the session at module load (before React renders).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CashierSession } from '../types/auth';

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

const TEST_SESSION: CashierSession = {
  token: 'legacy-jwt-value',
  cashierId: 7,
  username: 'cashier',
  fullName: 'Test Cashier',
  isAdmin: true,
};

let local: Storage;
let session: Storage;

async function loadStore(): Promise<typeof import('./authStore')['useAuthStore']> {
  vi.resetModules();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
  return (await import('./authStore')).useAuthStore;
}

beforeEach(() => {
  local = memoryStorage();
  session = memoryStorage();
});

describe('authStore storage boundary (SEC-11)', () => {
  it('keeps the JWT in sessionStorage and only public identity in localStorage', async () => {
    const store = await loadStore();
    store.getState().login(TEST_SESSION);

    expect(store.getState().session).toEqual(TEST_SESSION);
    expect(session.getItem('pharmacy-auth-token')).toBe(TEST_SESSION.token);

    const persisted = local.getItem('pharmacy-auth') ?? '';
    expect(persisted).not.toContain(TEST_SESSION.token);
    expect(JSON.parse(persisted)).toEqual({
      state: {
        session: {
          cashierId: TEST_SESSION.cashierId,
          username: TEST_SESSION.username,
          fullName: TEST_SESSION.fullName,
          isAdmin: TEST_SESSION.isAdmin,
        },
      },
      version: 0,
    });
  });

  it('migrates a legacy localStorage token into sessionStorage on first load', async () => {
    local.setItem('pharmacy-auth', JSON.stringify({ state: { session: TEST_SESSION }, version: 0 }));

    const store = await loadStore();

    expect(store.getState().session).toEqual(TEST_SESSION);
    expect(session.getItem('pharmacy-auth-token')).toBe(TEST_SESSION.token);
    expect(local.getItem('pharmacy-auth')).not.toContain(TEST_SESSION.token);
  });

  it('clears both stores on logout', async () => {
    const store = await loadStore();
    store.getState().login(TEST_SESSION);
    store.getState().logout();

    expect(store.getState().session).toBeNull();
    expect(local.getItem('pharmacy-auth')).toBeNull();
    expect(session.getItem('pharmacy-auth-token')).toBeNull();
  });

  it('treats persisted identity without a session token as logged out', async () => {
    const publicSession = {
      cashierId: TEST_SESSION.cashierId,
      username: TEST_SESSION.username,
      fullName: TEST_SESSION.fullName,
      isAdmin: TEST_SESSION.isAdmin,
    };
    local.setItem('pharmacy-auth', JSON.stringify({ state: { session: publicSession }, version: 0 }));

    const store = await loadStore();

    expect(store.getState().session).toBeNull();
    expect(local.getItem('pharmacy-auth')).toBeNull();
  });

  it('ignores and removes an unreadable persisted session', async () => {
    local.setItem('pharmacy-auth', '{not-json');

    const store = await loadStore();

    expect(store.getState().session).toBeNull();
    expect(local.getItem('pharmacy-auth')).toBeNull();
  });
});
