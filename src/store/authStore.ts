import { create } from 'zustand';
import type { CashierSession } from '../types/auth';
import { tenantClaimsFromSession } from '../utils/tenantStorage';

// SEC-11: the JWT stays in sessionStorage (per browser tab, gone when the tab closes) while the
// non-secret cashier identity stays in localStorage so RequireAuth can restore the UX on reload.
// Nothing in localStorage contains credential material; a new tab has metadata but no token and is
// therefore treated as logged out.
const AUTH_KEY = 'pharmacy-auth';
const TOKEN_KEY = 'pharmacy-auth-token';
const STORAGE_VERSION = 0;

type PublicSession = Omit<CashierSession, 'token'>;

interface StoredEnvelope {
  state?: { session?: Partial<CashierSession> };
  version?: number;
}

interface AuthEnvelope {
  publicSession: PublicSession | null;
  legacyToken?: string;
  malformed: boolean;
}

interface AuthState {
  session: CashierSession | null;
  login: (session: CashierSession) => void;
  logout: () => void;
}

function safeStorage(kind: 'local' | 'session'): Storage | null {
  try {
    const store = kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage;
    return typeof store?.getItem === 'function' ? store : null;
  } catch {
    // Storage can be blocked by browser policy; the in-memory session still works until reload.
    return null;
  }
}

function parseEnvelope(raw: string | null): AuthEnvelope {
  if (!raw) return { publicSession: null, malformed: false };
  try {
    const parsed = JSON.parse(raw) as StoredEnvelope;
    const stored = parsed?.state?.session;
    const legacyToken = typeof stored?.token === 'string' && stored.token ? stored.token : undefined;
    if (
      typeof stored?.cashierId !== 'number' ||
      typeof stored?.username !== 'string' ||
      typeof stored?.fullName !== 'string' ||
      typeof stored?.isAdmin !== 'boolean'
    ) {
      return { publicSession: null, legacyToken, malformed: true };
    }
    return {
      publicSession: {
        cashierId: stored.cashierId,
        username: stored.username,
        fullName: stored.fullName,
        isAdmin: stored.isAdmin,
        ...(Array.isArray(stored.roles) ? { roles: stored.roles.filter((r): r is string => typeof r === 'string') } : {}),
        ...(Array.isArray(stored.permissions) ? { permissions: stored.permissions.filter((p): p is string => typeof p === 'string') } : {}),
        ...(typeof stored.permVersion === 'number' ? { permVersion: stored.permVersion } : {}),
        ...(typeof stored.mustChangePassword === 'boolean' ? { mustChangePassword: stored.mustChangePassword } : {}),
        ...(typeof stored.branchId === 'string' ? { branchId: stored.branchId } : {}),
        ...(typeof stored.companyId === 'string' ? { companyId: stored.companyId } : {}),
      },
      legacyToken,
      malformed: false,
    };
  } catch {
    return { publicSession: null, malformed: true };
  }
}

function writePublicSession(store: Storage | null, session: PublicSession): void {
  if (!store) return;
  const envelope: StoredEnvelope = { state: { session }, version: STORAGE_VERSION };
  store.setItem(AUTH_KEY, JSON.stringify(envelope));
}

// Runs once at module load, before React renders. Legacy full sessions are migrated in place so an
// already-logged-in cashier is not logged out by the SEC-11 upgrade.
function restoreSession(): CashierSession | null {
  const local = safeStorage('local');
  const session = safeStorage('session');
  const envelope = parseEnvelope(local?.getItem(AUTH_KEY) ?? null);

  if (envelope.malformed) local?.removeItem(AUTH_KEY);
  if (!envelope.publicSession) return null;

  let token = session?.getItem(TOKEN_KEY) ?? '';
  if (!token && envelope.legacyToken) {
    token = envelope.legacyToken;
    session?.setItem(TOKEN_KEY, token);
  }

  // Always rewrite the persisted envelope without the token, including on a legacy migration where
  // sessionStorage was unavailable: keeping a credential in localStorage defeats the whole fix.
  writePublicSession(local, envelope.publicSession);

  if (!token) {
    local?.removeItem(AUTH_KEY);
    return null;
  }
  return { ...envelope.publicSession, token };
}

export const useAuthStore = create<AuthState>()((set) => ({
  session: restoreSession(),

  login: (session) => {
    // Do not persist an unusable session: a missing token would let RequireAuth render screens whose
    // API calls all fail with 401.
    if (!session.token) return;
    const previousCompanyId = tenantClaimsFromSession().companyId;
    safeStorage('session')?.setItem(TOKEN_KEY, session.token);
    const nextCompanyId = tenantClaimsFromSession().companyId;
    writePublicSession(safeStorage('local'), {
      cashierId: session.cashierId,
      username: session.username,
      fullName: session.fullName,
      isAdmin: session.isAdmin,
      roles: session.roles,
      permissions: session.permissions,
      permVersion: session.permVersion,
      mustChangePassword: session.mustChangePassword,
      branchId: session.branchId,
      companyId: session.companyId,
    });
    set({ session });
    // Persisted stores resolve their namespace from the current token. A company switch must
    // rehydrate every store before any screen can read the previous tenant's in-memory rows.
    if (previousCompanyId !== nextCompanyId && typeof window !== 'undefined') {
      window.location.reload();
    }
  },

  logout: () => {
    safeStorage('local')?.removeItem(AUTH_KEY);
    safeStorage('session')?.removeItem(TOKEN_KEY);
    set({ session: null });
  },
}));
