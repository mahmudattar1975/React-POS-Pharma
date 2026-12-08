import { badRequest, integer, money, object, rate, text } from './common.js';

// Boundary validation for the purchase-invoice SQL mirror (Phase 3). The browser remains the
// primary record (stock already moved through the receiving backup); this stops a malformed or
// hostile payload from corrupting the central purchase/payables copy. Money/quantities mirror
// what the purchasing screens can actually produce: non-negative amounts, positive quantities.

export interface PurchaseLineInput {
  id: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  batchNo?: string;
  expiryDate?: Date;
  qty: number;
  bonusQty: number;
  totalQty: number;
  unitPurchasePrice: number;
  purchaseDiscountPercent: number;
  unitCostPrice: number;
  netExclVat: number;
  vatAmount: number;
  totalInclVat: number;
}

export interface PurchaseInput {
  id: string;
  invoiceNo: string;
  vendorInvoiceNo: string;
  vendorId?: string;
  vendorNo?: string;
  vendorNameEn: string;
  vendorNameAr: string;
  partyType?: number;
  date: Date;
  receivedAt?: Date;
  receivedBy?: string;
  costCenterId?: string;
  notes?: string;
  isReturn: boolean;
  originalInvoiceNo?: string;
  returnReason?: string;
  subtotalExclVat: number;
  totalDiscount: number;
  totalBonusValue: number;
  netExclVat: number;
  totalVatAmount: number;
  totalInclVat: number;
  lines: PurchaseLineInput[];
}

function parseDate(value: unknown, name: string, required: boolean): Date | undefined {
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest(`${name} is required.`);
    return undefined;
  }
  if (typeof value !== 'string') throw badRequest(`${name} must be a date string.`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw badRequest(`${name} is not a valid date.`);
  return parsed;
}

function optionalInt(body: Record<string, unknown>, name: string, min: number, max: number, fallback: number): number {
  const value = body[name];
  return value === undefined || value === null ? fallback : integer(value, name, min, max);
}

function validateLine(raw: unknown, index: number): PurchaseLineInput {
  const line = object(raw);
  const qty = integer(line.qty, `lines[${index}].qty`, 1, 1_000_000);
  const bonusQty = optionalInt(line, 'bonusQty', 0, 1_000_000, 0);
  return {
    id: text(line.id, `lines[${index}].id`, 100),
    itemId: text(line.itemId, `lines[${index}].itemId`, 100),
    itemNameEn: text(line.itemNameEn, `lines[${index}].itemNameEn`, 100),
    itemNameAr: text(line.itemNameAr, `lines[${index}].itemNameAr`, 200, false),
    batchNo: text(line.batchNo, `lines[${index}].batchNo`, 50, false) || undefined,
    expiryDate: parseDate(line.expiryDate, `lines[${index}].expiryDate`, false),
    qty,
    bonusQty,
    totalQty: optionalInt(line, 'totalQty', 1, 2_000_000, qty + bonusQty),
    unitPurchasePrice: money(line.unitPurchasePrice, `lines[${index}].unitPurchasePrice`),
    purchaseDiscountPercent: line.purchaseDiscountPercent === undefined
      ? 0
      : rate(line.purchaseDiscountPercent, `lines[${index}].purchaseDiscountPercent`),
    unitCostPrice: money(line.unitCostPrice, `lines[${index}].unitCostPrice`),
    netExclVat: money(line.netExclVat, `lines[${index}].netExclVat`),
    vatAmount: money(line.vatAmount, `lines[${index}].vatAmount`),
    totalInclVat: money(line.totalInclVat, `lines[${index}].totalInclVat`),
  };
}

export function validatePurchaseInput(body: unknown): PurchaseInput {
  const doc = object(body);
  if (!Array.isArray(doc.lines) || doc.lines.length === 0) {
    throw badRequest('lines must be a non-empty array.');
  }
  if (doc.lines.length > 500) throw badRequest('A purchase document may have at most 500 lines.');
  return {
    id: text(doc.id, 'id', 100),
    invoiceNo: text(doc.invoiceNo, 'invoiceNo', 50),
    vendorInvoiceNo: text(doc.vendorInvoiceNo, 'vendorInvoiceNo', 100),
    vendorId: text(doc.vendorId, 'vendorId', 100, false) || undefined,
    vendorNo: text(doc.vendorNo, 'vendorNo', 50, false) || undefined,
    vendorNameEn: text(doc.vendorNameEn, 'vendorNameEn', 100),
    vendorNameAr: text(doc.vendorNameAr, 'vendorNameAr', 200, false),
    partyType: doc.partyType === undefined || doc.partyType === null
      ? undefined
      : integer(doc.partyType, 'partyType', 1, 2),
    date: parseDate(doc.date, 'date', true)!,
    receivedAt: parseDate(doc.receivedAt, 'receivedAt', false),
    receivedBy: text(doc.receivedBy, 'receivedBy', 100, false) || undefined,
    costCenterId: text(doc.costCenterId, 'costCenterId', 100, false) || undefined,
    notes: text(doc.notes, 'notes', 1000, false) || undefined,
    isReturn: doc.isReturn === true,
    originalInvoiceNo: text(doc.originalInvoiceNo, 'originalInvoiceNo', 100, false) || undefined,
    returnReason: text(doc.returnReason, 'returnReason', 500, false) || undefined,
    subtotalExclVat: money(doc.subtotalExclVat, 'subtotalExclVat'),
    totalDiscount: money(doc.totalDiscount, 'totalDiscount'),
    totalBonusValue: money(doc.totalBonusValue, 'totalBonusValue'),
    netExclVat: money(doc.netExclVat, 'netExclVat'),
    totalVatAmount: money(doc.totalVatAmount, 'totalVatAmount'),
    totalInclVat: money(doc.totalInclVat, 'totalInclVat'),
    lines: doc.lines.map(validateLine),
  };
}
