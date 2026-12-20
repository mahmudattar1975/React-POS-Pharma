// Persisted expiry-action log (المرحلة 1 من خارطة الطريق): every quarantine, release,
// branch transfer and destruction of a near-expiry/expired batch is recorded here with the
// acting user and reason, so an inspector can reconstruct what happened to a lot. The stock
// movements themselves live in catalogStore (decrementBatch / receiveStock) - this store is
// the audit trail only, keyed by batch id like the other local-first stores.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ExpiryActionKind = 'quarantine' | 'release' | 'transfer' | 'destroy';

export interface ExpiryActionRecord {
  id: string;
  kind: ExpiryActionKind;
  batchId: string;
  batchNo: string;
  itemId: string;
  itemNameEn: string;
  qty: number; // base units affected (tablets for packed items)
  expiryDate: string | null;
  reason?: string;
  targetBranchId?: string; // transfers only
  actedBy: string;
  actedAt: string; // ISO datetime
}

interface ExpiryActionsState {
  actions: ExpiryActionRecord[];
  record: (action: Omit<ExpiryActionRecord, 'id' | 'actedAt'>) => void;
}

export const useExpiryActionsStore = create<ExpiryActionsState>()(
  persist(
    (set) => ({
      actions: [],
      record: (action) =>
        set((s) => ({
          actions: [
            ...s.actions,
            { ...action, id: `exp-${action.batchId}-${Date.now()}`, actedAt: new Date().toISOString() },
          ].slice(-500),
        })),
    }),
    { name: 'pharmacy-expiry-actions', version: 1 },
  ),
);
