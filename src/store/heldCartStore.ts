import { create } from 'zustand';
import type { CartLine } from '../types/cart';
import type { Customer } from '../types/customer';
import type { PrescriptionInfo } from '../types/sales';
import type { WasfatySession } from '../types/wasfaty';
import type { PrescriptionCaptureResult } from '../components/POS/PrescriptionCaptureDialog';

export const MAX_HELD_CARTS_PER_SCOPE = 20;

export type HeldCartCashierId = number | string;

export interface HeldCartSnapshot {
  id: string;
  label: string;
  createdAt: string;
  branchId: string;
  cashierId: HeldCartCashierId;
  lines: CartLine[];
  customer: Customer;
  wasfatySession: WasfatySession | null;
  prescription: PrescriptionInfo | null;
  prescriptionDispense: PrescriptionCaptureResult | null;
}

export type HoldCartInput = Omit<HeldCartSnapshot, 'id' | 'createdAt' | 'label'> & {
  label?: string;
};

interface HeldCartState {
  heldCarts: HeldCartSnapshot[];
  holdCart: (input: HoldCartInput) => HeldCartSnapshot | null;
  recallCart: (id: string) => HeldCartSnapshot | undefined;
  removeHeldCart: (id: string) => void;
  clearHeldCarts: () => void;
  heldCartsFor: (branchId: string, cashierId: HeldCartCashierId) => HeldCartSnapshot[];
}

function clone<T>(value: T): T {
  return value == null ? value : structuredClone(value);
}

function scopeKey(branchId: string, cashierId: HeldCartCashierId): string {
  return `${branchId}::${String(cashierId)}`;
}

function makeLabel(lines: CartLine[]): string {
  const first = lines[0]?.itemNameEn || lines[0]?.itemNameAr || 'Sale';
  return lines.length > 1 ? `${first} +${lines.length - 1}` : first;
}

function appendCapped(held: HeldCartSnapshot[], snapshot: HeldCartSnapshot): HeldCartSnapshot[] {
  const key = scopeKey(snapshot.branchId, snapshot.cashierId);
  const next = [...held, snapshot];
  const inScope = next.filter((h) => scopeKey(h.branchId, h.cashierId) === key);
  if (inScope.length <= MAX_HELD_CARTS_PER_SCOPE) return next;

  const removeIds = new Set(inScope.slice(0, inScope.length - MAX_HELD_CARTS_PER_SCOPE).map((h) => h.id));
  return next.filter((h) => !removeIds.has(h.id));
}

export const useHeldCartStore = create<HeldCartState>()((set, get) => ({
  heldCarts: [],

  holdCart: (input) => {
    if (!input.lines.length) return null;

    const snapshot: HeldCartSnapshot = {
      ...clone(input),
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      label: input.label?.trim() || makeLabel(input.lines),
    };

    set((state) => ({ heldCarts: appendCapped(state.heldCarts, clone(snapshot)) }));
    return clone(snapshot);
  },

  recallCart: (id) => {
    const snapshot = get().heldCarts.find((h) => h.id === id);
    if (!snapshot) return undefined;
    set((state) => ({ heldCarts: state.heldCarts.filter((h) => h.id !== id) }));
    return clone(snapshot);
  },

  removeHeldCart: (id) => set((state) => ({ heldCarts: state.heldCarts.filter((h) => h.id !== id) })),

  clearHeldCarts: () => set({ heldCarts: [] }),

  heldCartsFor: (branchId, cashierId) => {
    const key = scopeKey(branchId, cashierId);
    return get()
      .heldCarts.filter((h) => scopeKey(h.branchId, h.cashierId) === key)
      .map((h) => clone(h));
  },
}));
