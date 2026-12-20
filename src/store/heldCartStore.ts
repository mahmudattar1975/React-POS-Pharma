import { create } from 'zustand';
import type { CartLine } from '../types/cart';
import type { Customer } from '../types/customer';
import type { PrescriptionInfo } from '../types/sales';
import type { WasfatySession } from '../types/wasfaty';
import type { PrescriptionCaptureResult } from '../components/POS/PrescriptionCaptureDialog';

export const MAX_HELD_CARTS_PER_SCOPE = 20;

export type HeldCartCashierId = number | string;

export type HeldCartKind = 'held' | 'pickup';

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
  // 'held' = paused sale on this till (cashier-scoped). 'pickup' = advance order
  // (Click & Collect) visible to every cashier in the branch, recalled by its reference.
  kind?: HeldCartKind;
  pickupReference?: string;
  pickupChannel?: string;
  pickupNotes?: string;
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
  // Branch-wide pickup orders (any cashier may recall), newest first.
  pickupOrdersFor: (branchId: string) => HeldCartSnapshot[];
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

// Pickup references are short human codes the customer quotes at the counter (PK-XXXXXX),
// derived from the snapshot id so retries of the same hold keep the same code.
function pickupReferenceFor(id: string): string {
  return `PK-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

function capKeyOf(h: HeldCartSnapshot): string {
  // Pickup orders are branch-scoped (any cashier recalls them), so they cap per branch.
  return h.kind === 'pickup' ? `pickup::${h.branchId}` : scopeKey(h.branchId, h.cashierId);
}

function appendCapped(held: HeldCartSnapshot[], snapshot: HeldCartSnapshot): HeldCartSnapshot[] {
  const key = capKeyOf(snapshot);
  const next = [...held, snapshot];
  const inScope = next.filter((h) => capKeyOf(h) === key);
  if (inScope.length <= MAX_HELD_CARTS_PER_SCOPE) return next;

  const removeIds = new Set(inScope.slice(0, inScope.length - MAX_HELD_CARTS_PER_SCOPE).map((h) => h.id));
  return next.filter((h) => !removeIds.has(h.id));
}

export const useHeldCartStore = create<HeldCartState>()((set, get) => ({
  heldCarts: [],

  holdCart: (input) => {
    if (!input.lines.length) return null;

    const id = crypto.randomUUID();
    const snapshot: HeldCartSnapshot = {
      ...clone(input),
      id,
      createdAt: new Date().toISOString(),
      label: input.label?.trim() || makeLabel(input.lines),
      ...(input.kind === 'pickup' ? { pickupReference: input.pickupReference ?? pickupReferenceFor(id) } : {}),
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
      .heldCarts.filter((h) => h.kind !== 'pickup' && scopeKey(h.branchId, h.cashierId) === key)
      .map((h) => clone(h));
  },

  pickupOrdersFor: (branchId) =>
    get()
      .heldCarts.filter((h) => h.kind === 'pickup' && h.branchId === branchId)
      .map((h) => clone(h))
      .reverse(),
}));
