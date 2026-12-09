// Delivery Phase 1 rules: fee snapshot math, the status machine, channel bans and the
// request-boundary validators. Money stays server-computed from validated line inputs;
// the screen never supplies totals.
import { describe, expect, it } from 'vitest';
import {
  assertSourceAllowsItems, canTransition, computeDeliveryFee, computeLineTotals,
  validateCourierInput, validateCreateDeliveryOrder, validateDeliveryOrderPatch,
  validateDeliverySettings, type DeliverySettingsInput,
} from '../../src/delivery/validation.js';

const settings = (over: Partial<DeliverySettingsInput> = {}): DeliverySettingsInput => ({
  enabled: true,
  defaultCourierKind: 'employee',
  feeMode: 'flat',
  baseFee: 25,
  perKmRate: 2,
  maxFee: null,
  freeAboveAmount: null,
  codEnabled: true,
  prepaidEnabled: false,
  ...over,
});

describe('computeDeliveryFee', () => {
  it('charges the flat fee plus 15% VAT', () => {
    expect(computeDeliveryFee(settings(), 100, 3)).toEqual({ feeExclVat: 25, feeVatAmount: 3.75, freeApplied: false });
  });

  it('adds per-km charges on whole kilometres and applies the cap', () => {
    const perKm = settings({ feeMode: 'per_km', baseFee: 10, perKmRate: 2 });
    expect(computeDeliveryFee(perKm, 50, 3.2).feeExclVat).toBe(18);
    expect(computeDeliveryFee({ ...perKm, maxFee: 12 }, 50, 30).feeExclVat).toBe(12);
  });

  it('waives the fee at or above the free-shipping threshold', () => {
    const free = settings({ freeAboveAmount: 200 });
    expect(computeDeliveryFee(free, 200, 5)).toEqual({ feeExclVat: 0, feeVatAmount: 0, freeApplied: true });
    expect(computeDeliveryFee(free, 199.99, 5).feeExclVat).toBe(25);
  });
});

describe('computeLineTotals', () => {
  it('sums net and VAT per line at 3-decimal precision', () => {
    expect(computeLineTotals([
      { qty: 2, unitPrice: 10.125, vatRate: 0.15 },
      { qty: 1, unitPrice: 5, vatRate: 0 },
    ])).toEqual({ subtotalExclVat: 25.25, vatAmount: 3.038 });
  });
});

describe('status machine', () => {
  it('allows the forward flow and terminal exits only', () => {
    expect(canTransition('new', 'preparing')).toBe(true);
    expect(canTransition('preparing', 'ready')).toBe(true);
    expect(canTransition('ready', 'out_for_delivery')).toBe(true);
    expect(canTransition('out_for_delivery', 'delivered')).toBe(true);
    expect(canTransition('new', 'delivered')).toBe(false);
    expect(canTransition('delivered', 'new')).toBe(false);
    expect(canTransition('cancelled', 'preparing')).toBe(false);
  });
});

describe('channel rules', () => {
  it('bans controlled items on platform orders but allows own channels', () => {
    expect(() => assertSourceAllowsItems('platform', ['Panadol Extra'])).toThrow(/Controlled items/);
    expect(() => assertSourceAllowsItems('whatsapp', ['Panadol Extra'])).not.toThrow();
    expect(() => assertSourceAllowsItems('platform', [])).not.toThrow();
  });
});

describe('validators', () => {
  it('defaults settings sensibly for an empty body', () => {
    expect(validateDeliverySettings({})).toMatchObject({
      enabled: false, feeMode: 'flat', baseFee: 0, codEnabled: true, prepaidEnabled: false,
    });
  });

  it('requires platform identity fields on platform orders', () => {
    const base = {
      id: 'ord-1', source: 'platform', customerName: 'Sara', customerPhone: '0500000000',
      lines: [{ itemId: 'itm-1', itemNameEn: 'Item', itemNameAr: '', qty: 1, unitPrice: 10, vatRate: 0.15 }],
    };
    expect(() => validateCreateDeliveryOrder(base)).toThrow(/platformName/);
    expect(validateCreateDeliveryOrder({ ...base, platformName: 'Keeta', platformOrderNo: 'K-1' }).source).toBe('platform');
  });

  it('rejects duplicate item/batch lines and bad payment modes', () => {
    const line = { itemId: 'itm-1', itemNameEn: 'Item', itemNameAr: '', qty: 1, unitPrice: 10, vatRate: 0.15, batchNo: 'B1' };
    expect(() => validateCreateDeliveryOrder({
      id: 'ord-2', source: 'phone', customerName: 'Sara', customerPhone: '0500000000', lines: [line, line],
    })).toThrow(/repeats/);
    expect(() => validateCreateDeliveryOrder({
      id: 'ord-3', source: 'phone', customerName: 'Sara', customerPhone: '0500000000', paymentMode: 'card', lines: [line],
    })).toThrow(/paymentMode/);
  });

  it('validates courier kind and order patches', () => {
    expect(validateCourierInput({ name: 'Ali', phone: '0500000000', kind: 'external' }).kind).toBe('external');
    expect(() => validateCourierInput({ name: 'Ali', phone: '0500000000', kind: 'freelance' })).toThrow(/kind/);
    expect(validateDeliveryOrderPatch({ status: 'ready', courierId: 'c-1' })).toEqual({ status: 'ready', courierId: 'c-1' });
    expect(() => validateDeliveryOrderPatch({ status: 'shipped' })).toThrow(/status/);
  });
});
