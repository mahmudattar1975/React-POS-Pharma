// Persisted recall register + the quarantine side-effects that make a recall real.
// Activating a recall immediately holds every matching on-hand batch (catalogStore
// setBatchQuarantined, the same hold the expiry actions use) and records each hold in the
// expiry-action log as a quarantine by the recall owner. Closing releases the holds.
// Stock itself is never moved here - returns/destruction stay in their own flows.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Recall } from '../types/recall';
import { useCatalogStore } from './catalogStore';
import { useExpiryActionsStore } from './expiryActionsStore';

interface RecallState {
  recalls: Recall[];
  createRecall: (input: {
    referenceNo: string;
    itemId: string;
    batchNo?: string;
    reason: string;
    createdBy: string;
  }) => Recall;
  closeRecall: (id: string, closedBy: string) => void;
}

let seq = 0;

export const useRecallStore = create<RecallState>()(
  persist(
    (set, get) => ({
      recalls: [],
      createRecall: ({ referenceNo, itemId, batchNo, reason, createdBy }) => {
        const catalog = useCatalogStore.getState();
        const item = catalog.itemById(itemId);
        seq += 1;
        const recall: Recall = {
          id: `RCL-${String(seq).padStart(4, '0')}`,
          referenceNo: referenceNo.trim(),
          itemId,
          itemNameEn: item?.nameEn ?? itemId,
          itemNameAr: item?.nameAr ?? '',
          barcode: item?.barcode,
          batchNo: batchNo?.trim() || undefined,
          reason: reason.trim(),
          status: 'active',
          createdAt: new Date().toISOString(),
          createdBy,
        };
        // Immediate hold on every matching on-hand batch (all branches' local batches of
        // this terminal - the batch rows this till can sell from).
        const matches = catalog.batches.filter(
          (b) => b.itemId === itemId && b.qtyOnHand > 0 && (!recall.batchNo || b.batchNo === recall.batchNo),
        );
        for (const batch of matches) {
          if (!batch.quarantined) catalog.setBatchQuarantined(batch.id, true);
          useExpiryActionsStore.getState().record({
            kind: 'quarantine',
            batchId: batch.id,
            batchNo: batch.batchNo,
            itemId,
            itemNameEn: recall.itemNameEn,
            qty: batch.qtyOnHand,
            expiryDate: batch.expiryDate,
            reason: `Recall ${recall.referenceNo}: ${recall.reason}`,
            actedBy: createdBy,
          });
        }
        set((s) => ({ recalls: [recall, ...s.recalls] }));
        return recall;
      },
      closeRecall: (id, closedBy) => {
        const recall = get().recalls.find((r) => r.id === id);
        if (!recall || recall.status !== 'active') return;
        const catalog = useCatalogStore.getState();
        const held = catalog.batches.filter(
          (b) => b.itemId === recall.itemId
            && (!recall.batchNo || b.batchNo === recall.batchNo)
            && b.quarantined,
        );
        for (const batch of held) {
          catalog.setBatchQuarantined(batch.id, false);
          useExpiryActionsStore.getState().record({
            kind: 'release',
            batchId: batch.id,
            batchNo: batch.batchNo,
            itemId: recall.itemId,
            itemNameEn: recall.itemNameEn,
            qty: batch.qtyOnHand,
            expiryDate: batch.expiryDate,
            reason: `Recall ${recall.referenceNo} closed`,
            actedBy: closedBy,
          });
        }
        set((s) => ({
          recalls: s.recalls.map((r) =>
            r.id === id
              ? { ...r, status: 'closed' as const, closedAt: new Date().toISOString(), closedBy }
              : r),
        }));
      },
    }),
    { name: 'pharmacy-recalls', version: 1 },
  ),
);
