// Boundary validation for sale/return SQL mirrors. The local browser record remains authoritative;
// these rules only decide whether a mirror write is safe to apply. Arithmetic is re-derived using
// the same round2 convention as src/utils/vat.ts and src/utils/pricing.ts.

import {
  badRequest,
  date,
  integer,
  money,
  near,
  object,
  oneOf,
  rate,
  round2,
  text,
} from './common.js';

const INVOICE_TYPES = ['simplified', 'standard'] as const;
const ZATCA_STATUSES = [
  'phase2_cleared',
  'phase2_reported',
  'phase1_fallback',
  'pending_submission',
  'submission_failed',
] as const;
const PAYMENT_METHODS = ['cash', 'card', 'insurance', 'points', 'wasfaty', 'other'] as const;
const DISCOUNT_TYPES = ['amount', 'percent'] as const;
const PRESCRIPTION_SOURCES = ['private', 'wasfaty'] as const;

export interface ValidatedSaleLine {
  id: string;
  itemId: string;
  itemNameAr: string;
  itemNameEn: string;
  batchId: string;
  batchNo: string;
  expiryDate: string;
  qty: number;
  unitPrice: number;
  vatRate: number;
  offerLabel?: string;
  manualDiscountType?: string;
  manualDiscountValue?: number;
  discountAmount: number;
  netExclVat: number;
  vatAmount: number;
  totalInclVat: number;
  returnedQty: number;
  controlledStatus?: string;
  // Purchase-cost snapshot from the sold batch (per base unit + line total). Optional for
  // backwards compatibility with older terminals; when sent it must be a well-formed cost.
  unitCostPrice?: number;
  totalCost?: number;
  // Incentive snapshot (Phase A): the rule applied at checkout, frozen on the line so later
  // edits to the incentive list never rewrite an issued invoice. Optional; preserved as sent.
  incentiveType?: 'percent' | 'amount';
  incentiveRate?: number;
  incentiveAmount?: number;
  // The sold pack's GTIN, or null when the line has no scanned unit identity or is not a
  // batch-tracked item. Never derived from the item master.
  gtin: string | null;
}

export interface ValidatedSale {
  id: string;
  invoiceNo: string;
  invoiceType: string;
  date: Date;
  customerId?: string;
  customerNameAr?: string;
  customerNameEn?: string;
  lines: ValidatedSaleLine[];
  subtotalExclVat: number;
  totalDiscount: number;
  totalVatAmount: number;
  totalInclVat: number;
  totalIncentive?: number;
  payments: { method: string; amount: number; cardNetwork?: string; insuranceCompany?: string; insuranceApprovalCode?: string }[];
  zatcaQrBase64: string;
  zatcaStatus: string;
  status: string;
  cashierName: string;
  pointsEarned?: number;
  pointsRedeemed?: number;
  pointsEarnedClawedBack?: number;
  pointsRedeemedRefunded?: number;
  prescription?: {
    source: string;
    wasfatyReferenceNo?: string;
    prescriberName: string;
    prescriberId?: string;
    prescriptionId: string;
    prescriptionDate: Date;
    patientNationalId: string;
  };
}

function optionalInt(value: unknown, name: string): number | undefined {
  return value === undefined || value === null || value === ''
    ? undefined
    : integer(value, name, 0, 1_000_000_000);
}

function optionalMoney(value: unknown, name: string): number | undefined {
  return value === undefined || value === null || value === ''
    ? undefined
    : money(value, name);
}

interface ValidatedSerial {
  gtin: string;
  serialNo: string;
}

// One sold pack's identity, as frozen by the POS from its GS1 DataMatrix. Only the fields the SQL
// mirror needs are validated here; RSD reporting itself stays in the browser outbox.
function serialsOf(value: unknown, prefix: string, qty: number): ValidatedSerial[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 100) {
    throw badRequest(`${prefix}.serials must be an array of at most 100 entries.`);
  }
  const serials = value.map((raw, index): ValidatedSerial => {
    const s = object(raw);
    const p = `${prefix}.serials[${index}]`;
    const digits = typeof s.gtin === 'string' ? s.gtin.replace(/\D/g, '') : '';
    if (digits.length < 8 || digits.length > 14) {
      throw badRequest(`${p}.gtin must be 8 to 14 digits.`);
    }
    const serialNo = text(s.serialNo, `${p}.serialNo`, 20);
    if (serialNo.length < 2) throw badRequest(`${p}.serialNo must be 2 to 20 characters.`);
    return { gtin: digits.padStart(14, '0'), serialNo };
  });
  // The POS keeps qty equal to the number of scanned packs; a mismatch means the payload is not
  // the sale that was actually made.
  if (serials.length > 0 && serials.length !== qty) {
    throw badRequest(`${prefix}.serials must match the sold quantity.`);
  }
  const seen = new Set<string>();
  for (const s of serials) {
    const key = `${s.gtin}\u0000${s.serialNo}`;
    if (seen.has(key)) throw badRequest(`${prefix}.serials contains a duplicate unit.`);
    seen.add(key);
  }
  return serials;
}

export function validateSaleInput(body: unknown, authenticatedCashier: string): ValidatedSale {
  const b = object(body);
  const id = text(b.id, 'id');
  const invoiceNo = text(b.invoiceNo, 'invoiceNo');
  const invoiceType = oneOf(b.invoiceType, 'invoiceType', INVOICE_TYPES);
  const createdAt = date(b.date, 'date');
  if (!authenticatedCashier) throw badRequest('An authenticated cashier is required.');

  const rawLines = b.lines;
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 500) {
    throw badRequest('lines must contain between 1 and 500 entries.');
  }
  const lines = rawLines.map((raw, index): ValidatedSaleLine => {
    const l = object(raw);
    const prefix = `lines[${index}]`;
    const qty = integer(l.qty, `${prefix}.qty`, 1, 1_000_000);
    const unitPrice = money(l.unitPrice, `${prefix}.unitPrice`);
    const vatRate = rate(l.vatRate, `${prefix}.vatRate`);
    const discountAmount = money(l.discountAmount, `${prefix}.discountAmount`);
    const gross = round2(qty * unitPrice);
    if (discountAmount > gross + 0.01) throw badRequest(`${prefix}.discountAmount exceeds the line total.`);

    const netExclVat = money(l.netExclVat, `${prefix}.netExclVat`);
    const vatAmount = money(l.vatAmount, `${prefix}.vatAmount`);
    const totalInclVat = money(l.totalInclVat, `${prefix}.totalInclVat`);
    if (!near(netExclVat, round2(gross - discountAmount))) {
      throw badRequest(`${prefix}.netExclVat does not match qty × price − discount.`);
    }
    if (!near(vatAmount, round2(netExclVat * vatRate))) {
      throw badRequest(`${prefix}.vatAmount does not match net × VAT rate.`);
    }
    if (!near(totalInclVat, round2(netExclVat + vatAmount))) {
      throw badRequest(`${prefix}.totalInclVat does not match net + VAT.`);
    }

    const manualDiscountType = l.manualDiscountType
      ? oneOf(l.manualDiscountType, `${prefix}.manualDiscountType`, DISCOUNT_TYPES)
      : undefined;

    const requiresBatchTracking = l.requiresBatchTracking;
    if (requiresBatchTracking !== undefined && typeof requiresBatchTracking !== 'boolean') {
      throw badRequest(`${prefix}.requiresBatchTracking must be a boolean.`);
    }
    const serials = serialsOf(l.serials, prefix, qty);
    const serialGtins = new Set(serials.map((s) => s.gtin));
    // One sale line can hold several packs. A single line-level GTIN is only truthful when every
    // pack on it is the same code; otherwise it stays NULL instead of naming the wrong unit. A
    // tracked item sold by plain barcode has no scanned GTIN, and a non-tracked line never gets one.
    const gtin = requiresBatchTracking === true && serialGtins.size === 1 ? [...serialGtins][0] : null;

    return {
      id: text(l.id, `${prefix}.id`),
      itemId: text(l.itemId, `${prefix}.itemId`),
      itemNameAr: text(l.itemNameAr, `${prefix}.itemNameAr`, 100, false),
      itemNameEn: text(l.itemNameEn, `${prefix}.itemNameEn`, 100, false),
      batchId: text(l.batchId, `${prefix}.batchId`, 100, false),
      batchNo: text(l.batchNo, `${prefix}.batchNo`, 100, false),
      expiryDate: text(l.expiryDate, `${prefix}.expiryDate`, 100, false),
      qty,
      unitPrice,
      vatRate,
      offerLabel: l.offerLabel ? text(l.offerLabel, `${prefix}.offerLabel`) : undefined,
      manualDiscountType,
      manualDiscountValue: optionalMoney(l.manualDiscountValue, `${prefix}.manualDiscountValue`),
      discountAmount,
      netExclVat,
      vatAmount,
      totalInclVat,
      returnedQty: integer(l.returnedQty ?? 0, `${prefix}.returnedQty`, 0, 1_000_000),
      unitCostPrice:
        l.unitCostPrice === undefined || l.unitCostPrice === null
          ? undefined
          : money(l.unitCostPrice, `${prefix}.unitCostPrice`),
      totalCost:
        l.totalCost === undefined || l.totalCost === null
          ? undefined
          : money(l.totalCost, `${prefix}.totalCost`),
      controlledStatus: l.controlledStatus ? text(l.controlledStatus, `${prefix}.controlledStatus`) : undefined,
      incentiveType:
        l.incentiveType === undefined || l.incentiveType === null
          ? undefined
          : (oneOf(l.incentiveType, `${prefix}.incentiveType`, DISCOUNT_TYPES) as 'percent' | 'amount'),
      incentiveRate:
        l.incentiveRate === undefined || l.incentiveRate === null
          ? undefined
          : money(l.incentiveRate, `${prefix}.incentiveRate`),
      incentiveAmount:
        l.incentiveAmount === undefined || l.incentiveAmount === null
          ? undefined
          : money(l.incentiveAmount, `${prefix}.incentiveAmount`),
      gtin,
    };
  });

  const subtotalExclVat = money(b.subtotalExclVat, 'subtotalExclVat');
  const totalDiscount = money(b.totalDiscount, 'totalDiscount');
  const totalVatAmount = money(b.totalVatAmount, 'totalVatAmount');
  const totalInclVat = money(b.totalInclVat, 'totalInclVat');
  if (!near(subtotalExclVat, round2(lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0)))) {
    throw badRequest('subtotalExclVat does not match the lines.');
  }
  if (!near(totalDiscount, round2(lines.reduce((sum, l) => sum + l.discountAmount, 0)))) {
    throw badRequest('totalDiscount does not match the lines.');
  }
  if (!near(totalVatAmount, round2(lines.reduce((sum, l) => sum + l.vatAmount, 0)))) {
    throw badRequest('totalVatAmount does not match the lines.');
  }
  if (!near(totalInclVat, round2(lines.reduce((sum, l) => sum + l.totalInclVat, 0)))) {
    throw badRequest('totalInclVat does not match the lines.');
  }

  const rawPayments = b.payments ?? [];
  if (!Array.isArray(rawPayments) || rawPayments.length > 100) {
    throw badRequest('payments must be an array.');
  }
  const payments = rawPayments.map((raw, index) => {
    const p = object(raw);
    const prefix = `payments[${index}]`;
    return {
      method: oneOf(p.method, `${prefix}.method`, PAYMENT_METHODS),
      amount: money(p.amount, `${prefix}.amount`),
      cardNetwork: p.cardNetwork ? text(p.cardNetwork, `${prefix}.cardNetwork`) : undefined,
      insuranceCompany: p.insuranceCompany ? text(p.insuranceCompany, `${prefix}.insuranceCompany`) : undefined,
      insuranceApprovalCode: p.insuranceApprovalCode
        ? text(p.insuranceApprovalCode, `${prefix}.insuranceApprovalCode`)
        : undefined,
    };
  });
  if (!near(payments.reduce((sum, p) => sum + p.amount, 0), totalInclVat, 0.05)) {
    throw badRequest('payments do not add up to the invoice total.');
  }

  const qr = b.zatcaQrBase64;
  if (typeof qr !== 'string' || qr.length > 200_000) throw badRequest('zatcaQrBase64 must be a string.');

  let prescription: ValidatedSale['prescription'];
  if (b.prescription) {
    const p = object(b.prescription);
    prescription = {
      source: oneOf(p.source, 'prescription.source', PRESCRIPTION_SOURCES),
      wasfatyReferenceNo: p.wasfatyReferenceNo ? text(p.wasfatyReferenceNo, 'prescription.wasfatyReferenceNo') : undefined,
      prescriberName: text(p.prescriberName, 'prescription.prescriberName', 100, false),
      prescriberId: p.prescriberId ? text(p.prescriberId, 'prescription.prescriberId') : undefined,
      prescriptionId: text(p.prescriptionId, 'prescription.prescriptionId', 100, false),
      prescriptionDate: date(p.prescriptionDate, 'prescription.prescriptionDate'),
      patientNationalId: text(p.patientNationalId, 'prescription.patientNationalId', 100, false),
    };
  }

  return {
    id,
    invoiceNo,
    invoiceType,
    date: createdAt,
    customerId: b.customerId ? text(b.customerId, 'customerId') : undefined,
    customerNameAr: b.customerNameAr ? text(b.customerNameAr, 'customerNameAr', 100, false) : undefined,
    customerNameEn: b.customerNameEn ? text(b.customerNameEn, 'customerNameEn', 100, false) : undefined,
    lines,
    subtotalExclVat,
    totalDiscount,
    totalVatAmount,
    totalInclVat,
    totalIncentive: optionalMoney(b.totalIncentive, 'totalIncentive'),
    payments,
    zatcaQrBase64: qr,
    zatcaStatus: oneOf(b.zatcaStatus, 'zatcaStatus', ZATCA_STATUSES),
    // A backup creates a completed sale. Return states are only reachable through /returns.
    status: 'completed',
    // SEC-04: identity comes from the verified JWT, never from the request body.
    cashierName: authenticatedCashier,
    pointsEarned: optionalInt(b.pointsEarned, 'pointsEarned'),
    pointsRedeemed: optionalInt(b.pointsRedeemed, 'pointsRedeemed'),
    pointsEarnedClawedBack: optionalInt(b.pointsEarnedClawedBack, 'pointsEarnedClawedBack'),
    pointsRedeemedRefunded: optionalInt(b.pointsRedeemedRefunded, 'pointsRedeemedRefunded'),
    prescription,
  };
}

export interface ValidatedReturnLine {
  saleLineId: string;
  itemNameEn: string;
  qty: number;
  refundAmount: number;
}

export interface ValidatedReturn {
  id: string;
  returnNo: string;
  date: Date;
  originalInvoiceId: string;
  originalInvoiceNo: string;
  lines: ValidatedReturnLine[];
  totalRefund: number;
  reason: string;
  updatedInvoicePointsEarnedClawedBack?: number;
  updatedInvoiceTotalIncentiveClawedBack?: number;
  updatedInvoicePointsRedeemedRefunded?: number;
}

export function validateReturnInput(body: unknown): ValidatedReturn {
  const b = object(body);
  const rawLines = b.lines;
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 500) {
    throw badRequest('lines must contain between 1 and 500 entries.');
  }
  const lines = rawLines.map((raw, index) => {
    const l = object(raw);
    const prefix = `lines[${index}]`;
    return {
      saleLineId: text(l.saleLineId, `${prefix}.saleLineId`),
      itemNameEn: text(l.itemNameEn, `${prefix}.itemNameEn`, 100, false),
      qty: integer(l.qty, `${prefix}.qty`, 1, 1_000_000),
      refundAmount: money(l.refundAmount, `${prefix}.refundAmount`),
    };
  });
  const totalRefund = money(b.totalRefund, 'totalRefund');
  if (!near(totalRefund, round2(lines.reduce((sum, l) => sum + l.refundAmount, 0)))) {
    throw badRequest('totalRefund does not match the return lines.');
  }
  return {
    id: text(b.id, 'id'),
    returnNo: text(b.returnNo, 'returnNo'),
    date: date(b.date, 'date'),
    originalInvoiceId: text(b.originalInvoiceId, 'originalInvoiceId'),
    originalInvoiceNo: text(b.originalInvoiceNo, 'originalInvoiceNo'),
    lines,
    totalRefund,
    reason: text(b.reason, 'reason', 100, false),
    updatedInvoicePointsEarnedClawedBack: optionalInt(b.updatedInvoicePointsEarnedClawedBack, 'updatedInvoicePointsEarnedClawedBack'),
    updatedInvoiceTotalIncentiveClawedBack: optionalMoney(b.updatedInvoiceTotalIncentiveClawedBack, 'updatedInvoiceTotalIncentiveClawedBack'),
    updatedInvoicePointsRedeemedRefunded: optionalInt(b.updatedInvoicePointsRedeemedRefunded, 'updatedInvoicePointsRedeemedRefunded'),
  };
}
