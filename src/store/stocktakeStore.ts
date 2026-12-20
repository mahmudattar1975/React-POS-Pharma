// Persisted stocktake sessions (local-first like the rest of the till). Applying a session
// posts each variance through catalogStore's receiveStock/decrementBatch with a transferNo
// naming the session, so the receiving log stays the single audit trail for stock movement.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Batch } from '../types/catalog';
import type { StocktakeSession } from '../types/stocktake';
import { useCatalogStore } from './catalogStore';
import { stocktakeVariances } from '../types/stocktake';

interface StocktakeState {
  sessions: StocktakeSession[];
  createSession: (input: { branchId: string; createdBy: string; notes?: string }) => StocktakeSession;
  setCount: (sessionId: string, batchId: string, countedQty: number, countedBy: string) => void;
  clearCount: (sessionId: string, batchId: string) => void;
  markReviewed: (sessionId: string) => void;
  applySession: (sessionId: string, appliedBy: string) => { appliedLines: number };
  cancelSession: (sessionId: string) => void;
}

let seq = 0;

export const useStocktakeStore = create<StocktakeState>()(
  persist(
    (set, get) => ({
      sessions: [],
      createSession: ({ branchId, createdBy, notes }) => {
        seq += 1;
        const sessionId = `STK-${String(seq).padStart(4, '0')}-${Date.now().toString(36).toUpperCase()}`;
        const catalog = useCatalogStore.getState();
        const batches = catalog.batches.filter((b) => b.branchId === branchId || !b.branchId);
        const lines = batches
          .filter((b) => b.qtyOnHand > 0)
          .map((b: Batch) => {
            const item = catalog.itemById(b.itemId);
            return {
              batchId: b.id,
              itemId: b.itemId,
              itemNameEn: item?.nameEn ?? b.itemId,
              itemNameAr: item?.nameAr ?? '',
              batchNo: b.batchNo,
              expiryDate: b.expiryDate,
              countedSystemQty: b.qtyOnHand,
              purchasePrice: b.purchasePrice,
              costPrice: b.costPrice,
              salePriceOverride: b.salePriceOverride,
            };
          });
        const session: StocktakeSession = {
          id: sessionId,
          branchId,
          status: 'open',
          createdAt: new Date().toISOString(),
          createdBy,
          notes,
          lines,
        };
        set((s) => ({ sessions: [session, ...s.sessions].slice(0, 20) }));
        return session;
      },
      setCount: (sessionId, batchId, countedQty, countedBy) =>
        set((s) => ({
          sessions: s.sessions.map((session) =>
            session.id === sessionId && session.status === 'open'
              ? {
                ...session,
                lines: session.lines.map((l) =>
                  l.batchId === batchId
                    ? { ...l, countedQty, countedAt: new Date().toISOString(), countedBy }
                    : l),
              }
              : session),
        })),
      clearCount: (sessionId, batchId) =>
        set((s) => ({
          sessions: s.sessions.map((session) =>
            session.id === sessionId && session.status === 'open'
              ? {
                ...session,
                lines: session.lines.map((l) =>
                  l.batchId === batchId
                    ? { ...l, countedQty: undefined, countedAt: undefined, countedBy: undefined }
                    : l),
              }
              : session),
        })),
      markReviewed: (sessionId) =>
        set((s) => ({
          sessions: s.sessions.map((session) =>
            session.id === sessionId && session.status === 'open'
              ? { ...session, status: 'reviewed' as const }
              : session),
        })),
      applySession: (sessionId, appliedBy) => {
        const session = get().sessions.find((x) => x.id === sessionId);
        if (!session || session.status === 'applied' || session.status === 'cancelled') {
          return { appliedLines: 0 };
        }
        const catalog = useCatalogStore.getState();
        let appliedLines = 0;
        for (const variance of stocktakeVariances(session)) {
          const line = variance.line;
          const current = catalog.batches.find((b) => b.id === line.batchId);
          if (!current) continue;
          const delta = variance.varianceQty;
          if (delta > 0) {
            catalog.receiveStock({
              itemId: line.itemId,
              batchNo: line.batchNo,
              expiryDate: line.expiryDate,
              qty: delta,
              purchasePrice: line.purchasePrice,
              purchaseDiscountPercent: 0,
              source: 'vendor',
              transferNo: sessionId,
              salePrice: line.salePriceOverride,
            });
          } else {
            catalog.decrementBatch(line.batchId, -delta);
          }
          appliedLines += 1;
        }
        set((s) => ({
          sessions: s.sessions.map((x) =>
            x.id === sessionId
              ? { ...x, status: 'applied' as const, appliedAt: new Date().toISOString(), appliedBy }
              : x),
        }));
        return { appliedLines };
      },
      cancelSession: (sessionId) =>
        set((s) => ({
          sessions: s.sessions.map((session) =>
            session.id === sessionId && session.status !== 'applied'
              ? { ...session, status: 'cancelled' as const }
              : session),
        })),
    }),
    { name: 'pharmacy-stocktake', version: 1 },
  ),
);
