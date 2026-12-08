import type { PurchaseInvoice } from '../types/purchasing';
import { authHeaders } from './authHeaders';

// Purchase-invoice SQL mirror client (Phase 3). Same best-effort contract as the sales backup:
// the local posting is already final, so a failure here is queued (pendingSyncStore) and retried
// rather than ever blocking or reversing the purchase. The server stores the document only —
// stock quantities were already mirrored by the receiving backup at posting time.
const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

export async function backupPurchase(invoice: PurchaseInvoice): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/purchases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(invoice),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Purchase backup failed (${res.status})`);
}

export async function deletePurchaseMirror(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/purchases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Purchase mirror delete failed (${res.status})`);
}
