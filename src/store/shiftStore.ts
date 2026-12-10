import { create } from 'zustand';
import * as posApi from '../api/posApi';
import type { CashierShiftSummary, DenominationLine, Shift, ShiftCashMovement, ShiftCloseResult } from '../types/auth';

interface ShiftState {
  shift: Shift | null;
  movements: ShiftCashMovement[];
  cashierSummary: CashierShiftSummary[];
  loading: boolean;
  error: string | null;
  lastClose: ShiftCloseResult | null;
  refresh: () => Promise<void>;
  refreshMovements: () => Promise<void>;
  refreshCashierSummary: () => Promise<void>;
  paidIn: (amount: number, reason?: string) => Promise<void>;
  paidOut: (amount: number, reason?: string) => Promise<void>;
  open: (openingFloat: number, options?: { shiftType?: number; terminalCode?: string; branchId?: string; openingDenominations?: DenominationLine[] }) => Promise<void>;
  joinShared: (terminalCode: string) => Promise<void>;
  /** Shared terminal only: end my session; the drawer stays open for other cashiers. */
  closeSession: () => Promise<void>;
  /** Server-computed expected cash / variance for a counted amount; mutates nothing. */
  previewClose: (closingAmount: number) => Promise<ShiftCloseResult>;
  close: (closingAmount: number, varianceReason?: string, denominations?: DenominationLine[]) => Promise<ShiftCloseResult>;
  clearLastClose: () => void;
}

// Not persisted - the open shift lives in dotnet-pos, keyed to whichever cashier is logged in, so
// this is always re-fetched from there (via refresh()) rather than trusted from localStorage.
export const useShiftStore = create<ShiftState>()((set, get) => ({
  shift: null,
  movements: [],
  cashierSummary: [],
  loading: true,
  error: null,
  lastClose: null,
  refresh: async () => {
    set({ loading: true, error: null });
    try {
      const shift = await posApi.getCurrentShift();
      set({ shift, loading: false });
      if (shift) {
        void get().refreshMovements();
        void get().refreshCashierSummary();
      } else set({ movements: [], cashierSummary: [] });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err), loading: false });
    }
  },
  refreshMovements: async () => {
    try {
      const movements = await posApi.getCurrentShiftMovements();
      // Older builds / the generic E2E stub may answer {} - never trust a non-array shape.
      set({ movements: Array.isArray(movements) ? movements : [] });
    } catch {
      // Advisory only (audit list in the close dialog); a failed fetch must not block closing.
      set({ movements: [] });
    }
  },
  refreshCashierSummary: async () => {
    try {
      const summary = await posApi.getCashierSummary();
      set({ cashierSummary: Array.isArray(summary) ? summary : [] });
    } catch {
      set({ cashierSummary: [] });
    }
  },
  paidIn: async (amount, reason) => {
    const shift = await posApi.paidIn(amount, reason);
    set({ shift });
    void get().refreshMovements();
    void get().refreshCashierSummary();
  },
  paidOut: async (amount, reason) => {
    const shift = await posApi.paidOut(amount, reason);
    set({ shift });
    void get().refreshMovements();
    void get().refreshCashierSummary();
  },
  open: async (openingFloat, options) => {
    const shift = await posApi.openShift(openingFloat, options);
    set({ shift, movements: [], cashierSummary: [] });
    void get().refreshMovements();
    void get().refreshCashierSummary();
  },
  joinShared: async (terminalCode) => {
    const shift = await posApi.joinSharedShift(terminalCode);
    set({ shift });
    void get().refreshMovements();
    void get().refreshCashierSummary();
  },
  closeSession: async () => {
    await posApi.closeSession();
    // My session is ended; Current no longer resolves to the shared shift for me.
    set({ shift: null, movements: [], cashierSummary: [] });
    await get().refresh();
  },
  previewClose: async (closingAmount) => posApi.closePreview(closingAmount),
  close: async (closingAmount, varianceReason, denominations) => {
    const result = await posApi.closeShift(closingAmount, varianceReason, denominations);
    set({ shift: null, movements: [], cashierSummary: [], lastClose: result });
    return result;
  },
  clearLastClose: () => set({ lastClose: null }),
}));
