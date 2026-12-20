import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { tenantJSONStorage } from '../utils/tenantStorage';
import { backupSale, backupReturn, type ReturnBackupPayload } from '../api/salesApi';
import { backupPurchase, deletePurchaseMirror } from '../api/purchaseApi';
import type { PurchaseInvoice } from '../types/purchasing';
import { backupReceiving, type ReceivingBackupPayload } from '../api/receivingApi';
import { createWasfatyDispense } from '../api/wasfatyApi';
import { importItems } from '../api/itemImportApi';
import { importedRecordToItem, type ItemImportPayloadRow } from '../utils/itemImport';
import type { SaleHeader } from '../types/sales';
import type { WasfatyManualDispenseInput } from '../types/wasfaty';

// Every backup to this app's own database (sale, return, receiving) is best-effort by design - a
// POS action must never fail because that server/DB is unreachable. A failed backup is queued here
// and retried with exponential backoff until it succeeds (eventually consistent, never lost).
type PendingSyncItem =
  | { id: string; kind: 'sale'; payload: SaleHeader; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string }
  | { id: string; kind: 'return'; payload: ReturnBackupPayload; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string }
  | { id: string; kind: 'receiving'; payload: ReceivingBackupPayload; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string }
  | { id: string; kind: 'wasfatyDispense'; payload: { invoiceId: string; input: WasfatyManualDispenseInput }; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string }
  | { id: string; kind: 'item'; payload: ItemImportPayloadRow; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string }
  | { id: string; kind: 'purchase'; payload: PurchaseInvoice; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string }
  | { id: string; kind: 'purchaseDelete'; payload: { id: string }; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string };

type NewPendingSyncItem =
  | { kind: 'sale'; payload: SaleHeader }
  | { kind: 'return'; payload: ReturnBackupPayload }
  | { kind: 'receiving'; payload: ReceivingBackupPayload }
  | { kind: 'wasfatyDispense'; payload: { invoiceId: string; input: WasfatyManualDispenseInput } }
  | { kind: 'item'; payload: ItemImportPayloadRow }
  | { kind: 'purchase'; payload: PurchaseInvoice }
  | { kind: 'purchaseDelete'; payload: { id: string } };

interface PendingSyncState {
  queue: PendingSyncItem[];
  isFlushing: boolean;
  lastFlushAt: string | null;
  lastError: string | null;
  enqueue: (item: NewPendingSyncItem) => void;
  flush: () => Promise<void>;
}

const BACKOFF_MS = [30_000, 60_000, 120_000, 300_000, 600_000]; // 30s -> 10min cap
export function nextBackoffMs(attempts: number): number {
  return BACKOFF_MS[Math.min(Math.max(0, attempts - 1), BACKOFF_MS.length - 1)];
}

async function runOne(item: PendingSyncItem): Promise<void> {
  if (item.kind === 'sale') return backupSale(item.payload);
  if (item.kind === 'return') return backupReturn(item.payload);
  if (item.kind === 'purchase') return backupPurchase(item.payload);
  if (item.kind === 'purchaseDelete') return deletePurchaseMirror(item.payload.id);
  if (item.kind === 'receiving') return backupReceiving(item.payload);
  if (item.kind === 'item') {
    const result = await importItems([item.payload]);
    const imported = result.items[0];
    if (imported) {
      const { useCatalogStore } = await import('./catalogStore');
      useCatalogStore.getState().upsertImportedItems([importedRecordToItem(imported)]);
    }
    return;
  }

  const result = await createWasfatyDispense(item.payload.input);
  const { useSalesStore } = await import('./salesStore');
  useSalesStore.getState().patchInvoiceWasfaty(item.payload.invoiceId, {
    dispenseId: result.dispense.id,
    nupcoDispenseId: result.dispense.nupcoDispenseId,
    nupcoPrescriptionId: result.dispense.nupcoPrescriptionId,
    status: result.dispense.status,
    claimStatus: result.claim?.status,
    claimMonth: result.claim?.month,
    syncState: 'synced',
  });
}

export const usePendingSyncStore = create<PendingSyncState>()(
  persist(
    (set, get) => ({
      queue: [],
      isFlushing: false,
      lastFlushAt: null,
      lastError: null,

      enqueue: (item) =>
        set((s) => ({
          queue: [...s.queue, { ...item, id: crypto.randomUUID(), createdAt: new Date().toISOString(), attempts: 0 }],
        })),

      // Tries queued items oldest-first, but skips items whose backoff window hasn't elapsed.
      // Failures stay queued with exponential backoff (no tight loop on a down server).
      flush: async () => {
        if (get().isFlushing || get().queue.length === 0) return;
        set({ isFlushing: true });
        const now = Date.now();
        try {
          for (const item of get().queue) {
            if (item.nextAttemptAt && new Date(item.nextAttemptAt).getTime() > now) continue;
            try {
              await runOne(item);
              set((s) => ({ queue: s.queue.filter((q) => q.id !== item.id), lastFlushAt: new Date().toISOString(), lastError: null }));
            } catch (err) {
              const attempts = item.attempts + 1;
              const nextAttemptAt = new Date(Date.now() + nextBackoffMs(attempts)).toISOString();
              const message = err instanceof Error ? err.message : 'sync failed';
              set((s) => ({
                queue: s.queue.map((q) => (q.id === item.id ? { ...q, attempts, nextAttemptAt, lastError: message } : q)),
                lastError: message,
              }));
            }
          }
        } finally {
          set({ isFlushing: false, lastFlushAt: get().lastFlushAt ?? new Date().toISOString() });
        }
      },
    }),
    { name: 'pharmacy-pending-sync', storage: tenantJSONStorage() }
  )
);
