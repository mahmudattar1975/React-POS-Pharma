import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

export interface SyncStatus {
  enabled: boolean;
  centralConfigured: boolean;
  branchId: string;
  pending: number;
  failed: number;
  dead: number;
  acked: number;
  lastSyncAt: string | null;
  lastResult: string | null;
  lastError: string | null;
}

export interface SyncBranchRow {
  branchId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  messagesReceived: number;
  lastAckAt: string | null;
}

async function parse<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${fallback} (${res.status})`);
  return body;
}

export async function getSyncStatus(signal?: AbortSignal): Promise<SyncStatus> {
  const res = await fetch(`${BASE_URL}/api/sync/status`, {
    headers: { ...authHeaders() },
    signal,
    cache: 'no-store',
  });
  return parse(res, 'Could not load sync status');
}

export interface SyncReconciliation {
  branchId: string;
  companyId: string;
  checked: number;
  movementCount: number;
  lastMovementAt: string | null;
  mismatches: Array<{
    batchId: string;
    batchNo: string;
    itemId: number;
    ledgerBalance: number;
    qtyOnHand: number;
    delta: number;
  }>;
  balanced: boolean;
}

export async function getSyncReconciliation(branchId: string, signal?: AbortSignal): Promise<SyncReconciliation> {
  const res = await fetch(`${BASE_URL}/api/sync/reconcile?branchId=${encodeURIComponent(branchId)}`, {
    headers: { ...authHeaders() },
    signal,
    cache: 'no-store',
  });
  return parse(res, 'Could not load stock reconciliation');
}

export async function getSyncBranches(signal?: AbortSignal): Promise<{ branches: SyncBranchRow[] }> {
  const res = await fetch(`${BASE_URL}/api/sync/branches`, {
    headers: { ...authHeaders() },
    signal,
    cache: 'no-store',
  });
  return parse(res, 'Could not load branch sync monitoring');
}
