import { badRequest, integer, money, object, oneOf, rate, round2, text } from '../validation/common.js';

// Delivery Phase 1 (business rules that must never depend on the screen):
// - Per-branch choices (courier kind default, fee mode/amounts, payment modes) are
//   Settings-screen data (dbo.delivery_settings), never code or .env constants.
// - Statutory/operational rules stay here in code: the status machine, the aggregator
//   ban on controlled/narcotic items, and the 15% VAT on the delivery fee itself.
// - The fee is computed once, at order creation, from the settings snapshot and frozen
//   onto the order row; later settings edits never rewrite existing orders.

export const DELIVERY_SOURCES = ['phone', 'whatsapp', 'web', 'branch', 'platform'] as const;
export const DELIVERY_STATUSES = ['new', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'] as const;
export const DELIVERY_PAYMENT_MODES = ['cod', 'prepaid'] as const;
export const DELIVERY_PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded'] as const;
export const COURIER_KINDS = ['employee', 'external'] as const;
export const DELIVERY_FEE_MODES = ['flat', 'per_km'] as const;
export const MAX_DELIVERY_LINES = 100;

// The delivery fee is a taxable service; Saudi VAT on services is the standard 15%.
export const DELIVERY_FEE_VAT_RATE = 0.15;

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

const TRANSITIONS: Record<DeliveryStatus, readonly DeliveryStatus[]> = {
  new: ['preparing', 'cancelled', 'rejected'],
  preparing: ['ready', 'cancelled'],
  ready: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
  rejected: [],
};

export function canTransition(from: string, to: string): boolean {
  const allowed = TRANSITIONS[from as DeliveryStatus];
  return !!allowed && allowed.includes(to as DeliveryStatus);
}

export interface DeliverySettingsInput {
  enabled: boolean;
  defaultCourierKind: string;
  feeMode: string;
  baseFee: number;
  perKmRate: number;
  maxFee: number | null;
  freeAboveAmount: number | null;
  codEnabled: boolean;
  prepaidEnabled: boolean;
}

export interface DeliveryFeeResult {
  feeExclVat: number;
  feeVatAmount: number;
  freeApplied: boolean;
}

export function computeDeliveryFee(
  settings: Pick<DeliverySettingsInput, 'feeMode' | 'baseFee' | 'perKmRate' | 'maxFee' | 'freeAboveAmount'>,
  subtotalExclVat: number,
  distanceKm: number | null,
): DeliveryFeeResult {
  if (settings.freeAboveAmount !== null && subtotalExclVat >= settings.freeAboveAmount) {
    return { feeExclVat: 0, feeVatAmount: 0, freeApplied: true };
  }
  let fee = settings.baseFee;
  if (settings.feeMode === 'per_km') {
    fee += settings.perKmRate * Math.ceil(distanceKm ?? 0);
  }
  if (settings.maxFee !== null) fee = Math.min(fee, settings.maxFee);
  fee = round2(Math.max(0, fee));
  return { feeExclVat: fee, feeVatAmount: round2(fee * DELIVERY_FEE_VAT_RATE), freeApplied: false };
}

function round3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export interface DeliveryLineTotals {
  subtotalExclVat: number;
  vatAmount: number;
}

export function computeLineTotals(
  lines: Array<{ qty: number; unitPrice: number; vatRate: number }>,
): DeliveryLineTotals {
  let subtotal = 0;
  let vat = 0;
  for (const line of lines) {
    const net = round3(line.qty * line.unitPrice);
    subtotal += net;
    vat += round3(net * line.vatRate);
  }
  return { subtotalExclVat: round3(subtotal), vatAmount: round3(vat) };
}

function boolField(value: unknown, name: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') throw badRequest(`${name} must be true or false.`);
  return value;
}

function optionalMoney(value: unknown, name: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  return money(value, name);
}

export function validateDeliverySettings(body: unknown): DeliverySettingsInput {
  const input = object(body);
  return {
    enabled: boolField(input.enabled, 'enabled', false),
    defaultCourierKind: input.defaultCourierKind === undefined || input.defaultCourierKind === null || input.defaultCourierKind === ''
      ? 'employee'
      : oneOf(input.defaultCourierKind, 'defaultCourierKind', COURIER_KINDS),
    feeMode: input.feeMode === undefined || input.feeMode === null || input.feeMode === ''
      ? 'flat'
      : oneOf(input.feeMode, 'feeMode', DELIVERY_FEE_MODES),
    baseFee: input.baseFee === undefined || input.baseFee === null || input.baseFee === '' ? 0 : money(input.baseFee, 'baseFee'),
    perKmRate: input.perKmRate === undefined || input.perKmRate === null || input.perKmRate === '' ? 0 : money(input.perKmRate, 'perKmRate'),
    maxFee: optionalMoney(input.maxFee, 'maxFee'),
    freeAboveAmount: optionalMoney(input.freeAboveAmount, 'freeAboveAmount'),
    codEnabled: boolField(input.codEnabled, 'codEnabled', true),
    prepaidEnabled: boolField(input.prepaidEnabled, 'prepaidEnabled', false),
  };
}

export interface CourierInput {
  name: string;
  phone: string;
  kind: string;
  vehicle: string | null;
}

export function validateCourierInput(body: unknown): CourierInput {
  const input = object(body);
  return {
    name: text(input.name, 'name', 100),
    phone: text(input.phone, 'phone', 50),
    kind: oneOf(input.kind, 'kind', COURIER_KINDS),
    vehicle: text(input.vehicle, 'vehicle', 100, false) || null,
  };
}

export interface CourierPatch {
  name?: string;
  phone?: string;
  kind?: string;
  vehicle?: string | null;
  isActive?: boolean;
}

export function validateCourierPatch(body: unknown): CourierPatch {
  const input = object(body);
  const patch: CourierPatch = {};
  if (input.name !== undefined) patch.name = text(input.name, 'name', 100);
  if (input.phone !== undefined) patch.phone = text(input.phone, 'phone', 50);
  if (input.kind !== undefined) patch.kind = oneOf(input.kind, 'kind', COURIER_KINDS);
  if (input.vehicle !== undefined) patch.vehicle = text(input.vehicle, 'vehicle', 100, false) || null;
  if (input.isActive !== undefined) patch.isActive = boolField(input.isActive, 'isActive', true);
  return patch;
}

export interface DeliveryOrderLineInput {
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  qty: number;
  unitPrice: number;
  vatRate: number;
  batchNo: string | null;
}

export interface CreateDeliveryOrderInput {
  id: string;
  source: string;
  platformName: string | null;
  platformOrderNo: string | null;
  platformCommission: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
  notes: string | null;
  paymentMode: string;
  distanceKm: number | null;
  wasfatyRefNo: string | null;
  lines: DeliveryOrderLineInput[];
}

export function validateCreateDeliveryOrder(body: unknown): CreateDeliveryOrderInput {
  const input = object(body);
  const source = oneOf(input.source, 'source', DELIVERY_SOURCES);
  const platformName = text(input.platformName, 'platformName', 100, false) || null;
  const platformOrderNo = text(input.platformOrderNo, 'platformOrderNo', 100, false) || null;
  if (source === 'platform' && (!platformName || !platformOrderNo)) {
    throw badRequest('Platform orders must carry platformName and platformOrderNo.');
  }
  const paymentMode = input.paymentMode === undefined || input.paymentMode === null || input.paymentMode === ''
    ? 'cod'
    : oneOf(input.paymentMode, 'paymentMode', DELIVERY_PAYMENT_MODES);

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw badRequest('At least one delivery line is required.');
  }
  if (input.lines.length > MAX_DELIVERY_LINES) {
    throw badRequest(`A delivery order may contain at most ${MAX_DELIVERY_LINES} lines.`);
  }
  const seen = new Set<string>();
  const lines = input.lines.map((raw, index): DeliveryOrderLineInput => {
    const line = object(raw);
    const itemId = text(line.itemId, `lines[${index}].itemId`, 100);
    const batchNo = text(line.batchNo, `lines[${index}].batchNo`, 50, false) || null;
    const key = `${itemId}\u0000${batchNo ?? ''}`;
    if (seen.has(key)) {
      throw badRequest(`Line ${index + 1} repeats an item/batch already present in this order.`);
    }
    seen.add(key);
    return {
      itemId,
      itemNameEn: text(line.itemNameEn, `lines[${index}].itemNameEn`, 100, false),
      itemNameAr: text(line.itemNameAr, `lines[${index}].itemNameAr`, 200, false),
      qty: integer(line.qty, `lines[${index}].qty`, 1, 1_000_000),
      unitPrice: money(line.unitPrice, `lines[${index}].unitPrice`),
      vatRate: rate(line.vatRate, `lines[${index}].vatRate`),
      batchNo,
    };
  });

  return {
    id: text(input.id, 'id', 100),
    source,
    platformName,
    platformOrderNo,
    platformCommission: optionalMoney(input.platformCommission, 'platformCommission'),
    customerName: text(input.customerName, 'customerName', 100),
    customerPhone: text(input.customerPhone, 'customerPhone', 50),
    customerAddress: text(input.customerAddress, 'customerAddress', 500, false) || null,
    notes: text(input.notes, 'notes', 1000, false) || null,
    paymentMode,
    distanceKm: optionalMoney(input.distanceKm, 'distanceKm'),
    wasfatyRefNo: text(input.wasfatyRefNo, 'wasfatyRefNo', 100, false) || null,
    lines,
  };
}

// Controlled/narcotic items may never travel through an aggregator platform order; the
// branch's own channels (phone/whatsapp/web/branch) stay allowed because dispensing there
// is pharmacist-verified and recorded. This is a statutory rule, not a setting.
export function assertSourceAllowsItems(source: string, controlledItemNames: string[]): void {
  if (source === 'platform' && controlledItemNames.length > 0) {
    throw badRequest(`Controlled items cannot be delivered through a platform: ${controlledItemNames[0]}.`);
  }
}

export interface DeliveryOrderPatch {
  status?: DeliveryStatus;
  courierId?: string | null;
  saleId?: string | null;
  paymentStatus?: string;
}

export function validateDeliveryOrderPatch(body: unknown): DeliveryOrderPatch {
  const input = object(body);
  const patch: DeliveryOrderPatch = {};
  if (input.status !== undefined && input.status !== null && input.status !== '') {
    patch.status = oneOf(input.status, 'status', DELIVERY_STATUSES) as DeliveryStatus;
  }
  if (input.courierId !== undefined) {
    patch.courierId = text(input.courierId, 'courierId', 100, false) || null;
  }
  if (input.saleId !== undefined) {
    patch.saleId = text(input.saleId, 'saleId', 100, false) || null;
  }
  if (input.paymentStatus !== undefined && input.paymentStatus !== null && input.paymentStatus !== '') {
    patch.paymentStatus = oneOf(input.paymentStatus, 'paymentStatus', DELIVERY_PAYMENT_STATUSES);
  }
  return patch;
}
