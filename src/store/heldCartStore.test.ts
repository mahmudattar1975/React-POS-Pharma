import { beforeEach, describe, expect, it } from 'vitest';
import type { CartLine } from '../types/cart';
import type { Customer } from '../types/customer';
import type { PrescriptionInfo } from '../types/sales';
import type { WasfatySession } from '../types/wasfaty';
import type { PrescriptionCaptureResult } from '../components/POS/PrescriptionCaptureDialog';
import { useHeldCartStore, type HoldCartInput } from './heldCartStore';
import { snapshotDosage } from '../utils/dosages';
import { seedDosages } from '../utils/seedData';

const customer: Customer = {
  id: 'cus-1',
  nameAr: 'عميل',
  nameEn: 'Customer',
  phone: '0500000000',
  tier: 'vip',
  loyaltyPoints: 12,
};

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    id: 'line-1',
    itemId: 'item-1',
    itemNameAr: 'دواء',
    itemNameEn: 'Medicine',
    batchId: 'batch-1',
    batchNo: 'B1',
    expiryDate: '2030-01-01',
    unit: 'Strip',
    packLevel: 'strip',
    baseQty: 4,
    qty: 1,
    unitPrice: 10,
    vatRate: 0,
    offerLabel: 'Offer',
    manualDiscountType: 'percent',
    manualDiscountValue: 10,
    discountAmount: 1,
    netExclVat: 9,
    vatAmount: 0,
    totalInclVat: 9,
    qtyAvailable: 10,
    serials: [{ gtin: '12345678901234', serialNo: 'S1', batchNo: 'B1', expiryDate: '2030-01-01' }],
    dosage: snapshotDosage(seedDosages[0]),
    wasfaty: true,
    nupcoCode: '1234567890123',
    ...overrides,
  };
}

const prescription: PrescriptionInfo = {
  source: 'private',
  prescriberName: 'Doctor',
  prescriptionId: 'RX1',
  prescriptionDate: '2026-12-09',
  patientNationalId: '1234567890',
};

const prescriptionDispense: PrescriptionCaptureResult = {
  info: prescription,
  registryId: 'reg-1',
  dispenseLines: [{ prescriptionLineId: 'p1', itemId: 'item-1', qty: 1, unit: 'Strip' }],
  dosagesByItemId: {},
  overrideReason: 'test',
};

const wasfatySession: WasfatySession = {
  patientNationalId: '1234567890',
  prescriptionNo: 'W1',
  prescriberName: 'Doctor',
  prescriptionDate: '2026-12-09',
};

function input(overrides: Partial<HoldCartInput> = {}): HoldCartInput {
  return {
    lines: [line()],
    customer,
    wasfatySession,
    prescription,
    prescriptionDispense,
    branchId: 'cc-br-001',
    cashierId: 1,
    label: 'Patient waiting',
    ...overrides,
  };
}

describe('heldCartStore', () => {
  beforeEach(() => {
    useHeldCartStore.getState().clearHeldCarts();
  });

  it('holds a complete snapshot and recalls it without losing lines/customer/discounts/dosage/serials/prescription/Wasfaty', () => {
    const held = useHeldCartStore.getState().holdCart(input())!;
    expect(held).not.toBeNull();

    const recalled = useHeldCartStore.getState().recallCart(held.id)!;
    expect(recalled.lines).toEqual([line()]);
    expect(recalled.customer).toEqual(customer);
    expect(recalled.wasfatySession).toEqual(wasfatySession);
    expect(recalled.prescription).toEqual(prescription);
    expect(recalled.prescriptionDispense).toEqual(prescriptionDispense);
    expect(recalled.lines[0].manualDiscountType).toBe('percent');
    expect(recalled.lines[0].manualDiscountValue).toBe(10);
    expect(recalled.lines[0].dosage).toBeDefined();
    expect(recalled.lines[0].serials?.[0].serialNo).toBe('S1');
    expect(useHeldCartStore.getState().heldCarts).toHaveLength(0);
  });

  it('deep-clones snapshots so later cart edits cannot mutate held data', () => {
    const original = input();
    const held = useHeldCartStore.getState().holdCart(original)!;
    original.lines[0].qty = 99;
    original.customer.nameEn = 'Changed';
    original.wasfatySession!.prescriptionNo = 'X';
    original.prescription!.prescriptionId = 'X';

    const recalled = useHeldCartStore.getState().recallCart(held.id)!;
    expect(recalled.lines[0].qty).toBe(1);
    expect(recalled.customer.nameEn).toBe('Customer');
    expect(recalled.wasfatySession?.prescriptionNo).toBe('W1');
    expect(recalled.prescription?.prescriptionId).toBe('RX1');
  });

  it('rejects empty sales', () => {
    expect(useHeldCartStore.getState().holdCart(input({ lines: [] }))).toBeNull();
    expect(useHeldCartStore.getState().heldCarts).toHaveLength(0);
  });

  it('scopes listing per branch + cashier without removing other scopes', () => {
    const store = useHeldCartStore.getState();
    store.holdCart(input({ branchId: 'b1', cashierId: 1, label: 'a' }));
    store.holdCart(input({ branchId: 'b1', cashierId: 2, label: 'b' }));
    store.holdCart(input({ branchId: 'b2', cashierId: 1, label: 'c' }));

    expect(store.heldCartsFor('b1', 1).map((h) => h.label)).toEqual(['a']);
    expect(store.heldCartsFor('b1', 1)).toHaveLength(1);
    expect(useHeldCartStore.getState().heldCartsFor('b1', 1).map((h) => h.label)).toEqual(['a']);
    expect(useHeldCartStore.getState().heldCartsFor('b1', 2).map((h) => h.label)).toEqual(['b']);
    expect(useHeldCartStore.getState().heldCartsFor('b2', 1).map((h) => h.label)).toEqual(['c']);
  });

  it('removes one held sale without touching others', () => {
    const first = useHeldCartStore.getState().holdCart(input({ label: '1' }))!;
    useHeldCartStore.getState().holdCart(input({ label: '2' }));

    useHeldCartStore.getState().removeHeldCart(first.id);
    expect(useHeldCartStore.getState().heldCarts.map((h) => h.label)).toEqual(['2']);
  });

  it('caps held sales per scope, preserving older entries in other scopes', () => {
    const store = useHeldCartStore.getState();
    for (let i = 0; i < 25; i++) store.holdCart(input({ label: `scope-${i}` }));
    store.holdCart(input({ branchId: 'other', cashierId: 99, label: 'other' }));

    expect(store.heldCartsFor('cc-br-001', 1)).toHaveLength(20);
    expect(useHeldCartStore.getState().heldCartsFor('cc-br-001', 1).map((h) => h.label).slice(0, 3)).toEqual([
      'scope-5',
      'scope-6',
      'scope-7',
    ]);
    expect(useHeldCartStore.getState().heldCartsFor('other', 99).map((h) => h.label)).toEqual(['other']);
  });
});
