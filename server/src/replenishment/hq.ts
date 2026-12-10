// Phase 2 replenishment (HQ): inbox decisions, consolidation plan, and purchase orders.
//
// Consolidation math (design §5.3):
//   branchDemand = Σ approved quantities (base units) across branch requests
//   hqNeed       = HQ branch's own shortage suggestion (its retail need, 0 for a pure warehouse)
//   net          = branchDemand + hqNeed − HQ sellable stock − inbound (sent/confirmed POs)
//   purchaseQty  = ceil(net to a whole pack) — never negative
// Safety stock is computed on the pooled demand at HQ, not summed per branch (risk pooling);
// per-branch safety already lives inside each branch's approved quantity.
//
// PO lines link back to the exact request lines they buy for (purchase_order_sources), allocated
// critical-first then oldest-first, so Phase 3 allocation/fulfilment never has to guess.
import { Prisma, type PrismaClient } from '@prisma/client';
import { RequestError, badRequest, integer, object, text } from '../validation/common.js';
import { itemIdToDecimal, browserItemId } from '../items/ids.js';
import { POLICY_SELECT, policyWhere, resolvePolicy, type PolicyRow } from './policy.js';
import { OPEN_REQUEST_STATUSES, addUtcDays, getBranchShortage, utcDay } from './shortage.js';
import { mapRequest, type RequestDto } from './requests.js';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------------------
// Inbox decisions
// ---------------------------------------------------------------------------

export interface ApproveLineInput {
  lineId: string;
  /** Approved quantity in ORDER units (packs), 0 = reject this line. */
  approvedQty: number;
}

export function validateApproveBody(body: unknown): {
  lines: ApproveLineInput[];
  note: string | null;
  rowVersion: number | null;
} {
  const input = object(body);
  const note = text(input.note, 'note', 1000, false) || text(input.decisionNote, 'decisionNote', 1000, false) || null;
  if (!Array.isArray(input.lines)) throw badRequest('`lines` must be an array of {lineId, approvedQty}.');
  const lines = input.lines.map((raw, index) => {
    const line = object(raw);
    return {
      lineId: text(line.lineId, `lines[${index}].lineId`, 100),
      approvedQty: integer(line.approvedQty, `lines[${index}].approvedQty`, 0, 1_000_000),
    };
  });
  const rowVersion =
    input.rowVersion === undefined || input.rowVersion === null
      ? null
      : integer(input.rowVersion, 'rowVersion', 1, Number.MAX_SAFE_INTEGER);
  return { lines, note, rowVersion };
}

export function validateRejectBody(body: unknown): { note: string } {
  const input = object(body);
  const note =
    text(input.note, 'note', 1000, false) ||
    text(input.decisionNote, 'decisionNote', 1000, false) ||
    text(input.reviewNote, 'reviewNote', 1000, false);
  if (!note) throw badRequest('A rejection note is required.');
  return { note };
}

export async function approveReplenishmentRequest(
  db: PrismaClient,
  args: {
    companyId: string;
    id: string;
    actor: string;
    lines: ApproveLineInput[];
    note: string | null;
    rowVersion: number | null;
  },
): Promise<{ request: RequestDto; alreadyDecided: boolean }> {
  return db.$transaction(async (tx) => {
    const row = await tx.replenishmentRequest.findFirst({
      where: { id: args.id, companyId: args.companyId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!row) throw new RequestError(404, 'Replenishment request not found.');
    if (row.status === 'approved' || row.status === 'partially_approved' || row.status === 'rejected') {
      return { request: mapRequest(row, true), alreadyDecided: true };
    }
    if (row.status !== 'submitted') {
      throw new RequestError(409, `Only a submitted request can be approved (current status: ${row.status}).`);
    }
    if (args.rowVersion !== null && args.rowVersion !== row.rowVersion) {
      throw new RequestError(409, 'This request changed since it was loaded; reload it before deciding.');
    }
    if (args.lines.length === 0) throw badRequest('At least one decision line is required.');

    const byId = new Map(args.lines.map((l) => [l.lineId, l.approvedQty]));
    const knownIds = new Set(row.lines.map((l) => l.id));
    for (const lineId of byId.keys()) {
      if (!knownIds.has(lineId)) throw badRequest(`Unknown request line ${lineId}.`);
    }

    let anyApproved = false;
    let allFull = true;
    // Validate everything before writing any line: a rejected decision must change nothing even
    // without relying on transaction rollback.
    for (const line of row.lines) {
      const approvedQty = byId.get(line.id) ?? 0;
      if (approvedQty > line.requestedQty) {
        throw badRequest(
          `Approved quantity for ${line.itemNameEn || line.itemNameAr} exceeds the requested ${line.requestedQty}.`,
        );
      }
      if (approvedQty > 0) anyApproved = true;
      if (approvedQty !== line.requestedQty) allFull = false;
    }
    if (!anyApproved && !args.note) {
      throw badRequest('Approving zero on every line is a rejection — give a note, or use the reject action.');
    }

    for (const line of row.lines) {
      const approvedQty = byId.get(line.id) ?? 0;
      const lineStatus = approvedQty <= 0 ? 'rejected' : approvedQty < line.requestedQty ? 'partially_approved' : 'approved';
      await tx.replenishmentRequestLine.update({
        where: { id: line.id },
        data: { approvedQty, lineStatus },
      });
    }
    const status = !anyApproved ? 'rejected' : allFull ? 'approved' : 'partially_approved';
    const updated = await tx.replenishmentRequest.update({
      where: { id: row.id },
      data: {
        status,
        reviewedBy: args.actor,
        reviewedAt: new Date(),
        reviewNote: args.note,
        rowVersion: { increment: 1 },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return { request: mapRequest(updated, true), alreadyDecided: false };
  });
}

export async function rejectReplenishmentRequest(
  db: PrismaClient,
  args: { companyId: string; id: string; actor: string; note: string },
): Promise<{ request: RequestDto; alreadyDecided: boolean }> {
  return db.$transaction(async (tx) => {
    const row = await tx.replenishmentRequest.findFirst({
      where: { id: args.id, companyId: args.companyId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!row) throw new RequestError(404, 'Replenishment request not found.');
    if (row.status === 'rejected') return { request: mapRequest(row, true), alreadyDecided: true };
    if (row.status !== 'submitted') {
      throw new RequestError(409, `Only a submitted request can be rejected (current status: ${row.status}).`);
    }
    for (const line of row.lines) {
      await tx.replenishmentRequestLine.update({
        where: { id: line.id },
        data: { approvedQty: 0, lineStatus: 'rejected' },
      });
    }
    const updated = await tx.replenishmentRequest.update({
      where: { id: row.id },
      data: {
        status: 'rejected',
        reviewedBy: args.actor,
        reviewedAt: new Date(),
        reviewNote: args.note,
        rowVersion: { increment: 1 },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return { request: mapRequest(updated, true), alreadyDecided: false };
  });
}

// ---------------------------------------------------------------------------
// Consolidation
// ---------------------------------------------------------------------------

export type PurchaseCostSource = 'purchase_invoice' | 'batch' | 'item_master';

export interface ResolvedPurchaseCost {
  /** Cost per ORDER unit (pack/box as ordered), excl. VAT. */
  unitCost: number;
  source: PurchaseCostSource;
}

interface CostItemRef {
  id: Prisma.Decimal | number;
  vendorNo: string | null;
  packSize: number | null;
  costPrice: Prisma.Decimal | number | null;
}

/**
 * Purchase-cost resolution (owner rule: cost always comes from purchasing, never from a stale
 * master default when a real purchase exists):
 *   1. the latest purchase-invoice line for the item from its preferred vendor
 *      (unitCostPrice per purchased unit — the same unit the PO orders in);
 *   2. else the latest purchase line from any vendor;
 *   3. else the newest HQ batch's costPrice (per base unit × packFactor);
 *   4. else the item master's costPrice (manual default, last resort).
 */
export async function resolvePurchaseUnitCosts(
  db: PrismaClient,
  args: { companyId: string; hqBranchId: string; items: CostItemRef[] },
): Promise<Map<string, ResolvedPurchaseCost>> {
  const resolved = new Map<string, ResolvedPurchaseCost>();
  if (args.items.length === 0) return resolved;
  const ids = args.items.map((i) => itemIdToDecimal(Number(i.id)));
  const packOf = new Map(args.items.map((i) => [String(i.id), Math.max(1, Math.floor(Number(i.packSize) || 1))]));

  const purchaseLines = await db.purchaseLineMirror.findMany({
    where: { itemId: { in: ids }, purchaseInvoice: { companyId: args.companyId, isReturn: false } },
    select: {
      itemId: true,
      unitCostPrice: true,
      purchaseInvoice: { select: { vendorNo: true, date: true } },
    },
    orderBy: [{ purchaseInvoice: { date: 'desc' } }],
    take: 1000,
  });
  const itemById = new Map(args.items.map((i) => [String(i.id), i]));
  const seenItems = new Set<string>();
  for (const line of purchaseLines) {
    const key = String(line.itemId);
    if (seenItems.has(key)) continue;
    const item = itemById.get(key);
    // First pass is date-desc overall; prefer the preferred vendor's line when one appears later
    // in that order — handled by a second scan below, so just record the latest overall here.
    seenItems.add(key);
    resolved.set(key, { unitCost: Number(line.unitCostPrice), source: 'purchase_invoice' });
    void item;
  }
  // Preferred-vendor override: if a later line matches the item's vendorNo, it wins over a newer
  // line from another vendor.
  for (const item of args.items) {
    if (!item.vendorNo) continue;
    const preferred = purchaseLines.find(
      (l) => String(l.itemId) === String(item.id) && l.purchaseInvoice.vendorNo === item.vendorNo,
    );
    if (preferred) {
      resolved.set(String(item.id), {
        unitCost: Number(preferred.unitCostPrice),
        source: 'purchase_invoice',
      });
    }
  }

  const missing = args.items.filter((i) => !resolved.has(String(i.id)));
  if (missing.length) {
    const batches = await db.batch.findMany({
      where: {
        companyId: args.companyId,
        branchId: args.hqBranchId,
        itemId: { in: missing.map((i) => itemIdToDecimal(Number(i.id))) },
      },
      select: { itemId: true, costPrice: true },
      orderBy: [{ receivedDate: 'desc' }],
      take: 1000,
    });
    for (const batch of batches) {
      const key = String(batch.itemId);
      if (resolved.has(key)) continue;
      resolved.set(key, {
        unitCost: Number(batch.costPrice) * (packOf.get(key) ?? 1),
        source: 'batch',
      });
    }
  }

  for (const item of args.items) {
    const key = String(item.id);
    if (!resolved.has(key) && item.costPrice !== null && item.costPrice !== undefined) {
      resolved.set(key, { unitCost: Number(item.costPrice), source: 'item_master' });
    }
  }
  return resolved;
}

export interface ConsolidationRow {
  itemRowId: string;
  itemId: string;
  itemCode: string | null;
  barcode: string;
  nameAr: string;
  nameEn: string;
  orderUnit: string;
  packFactor: number;
  branchDemandQty: number;
  branchBreakdown: Array<{ branchId: string; qty: number }>;
  hqNeedQty: number;
  hqStockQty: number;
  inboundQty: number;
  netQty: number;
  purchaseQty: number;
  purchasePacks: number;
  vendorRowId: number | null;
  vendorNo: string | null;
  vendorNameEn: string | null;
  vendorNameAr: string | null;
  unitCostEstimate: number | null;
  costSource: PurchaseCostSource | null;
  estTotal: number;
}

export interface ConsolidationResponse {
  generatedAt: string;
  hqBranch: { id: string; code: string; nameEn: string; nameAr: string };
  includePending: boolean;
  totals: {
    items: number;
    branchDemandUnits: number;
    hqNeedUnits: number;
    hqStockUnits: number;
    inboundUnits: number;
    purchaseUnits: number;
    estTotal: number;
    vendors: number;
  };
  rows: ConsolidationRow[];
}

export async function getHqBranch(db: PrismaClient, companyId: string) {
  return db.branch.findFirst({
    where: { companyId, isHq: true, isActive: true },
    select: { id: true, code: true, nameEn: true, nameAr: true },
  });
}

export async function buildConsolidation(
  db: PrismaClient,
  args: { companyId: string; includePending: boolean },
): Promise<ConsolidationResponse> {
  const hq = await getHqBranch(db, args.companyId);
  if (!hq) throw new RequestError(400, 'No head-office branch (isHq) is configured for this company.');

  const policyRows: PolicyRow[] = (
    await db.replenishmentPolicy.findMany({
      where: policyWhere(args.companyId, hq.id),
      select: POLICY_SELECT,
    })
  ).map((row) => ({ ...row, serviceLevel: Number(row.serviceLevel) }));
  const policy = resolvePolicy(policyRows);

  // HQ's own retail need (0 when HQ is a pure warehouse with no sales of its own).
  const hqShortage = await getBranchShortage(db, {
    companyId: args.companyId,
    branchId: hq.id,
    limit: 1000,
  });
  const hqNeedByItem = new Map<string, number>();
  for (const item of hqShortage?.items ?? []) {
    if (item.suggestedQty > 0) hqNeedByItem.set(String(item.itemRowId), item.suggestedQty);
  }

  // Branch demand from approved quantities (submitted included only on request).
  const demandStatuses = args.includePending
    ? ['submitted', 'approved', 'partially_approved']
    : ['approved', 'partially_approved'];
  const demandLines = await db.replenishmentRequestLine.findMany({
    where: {
      request: { companyId: args.companyId, status: { in: demandStatuses } },
    },
    select: {
      itemId: true,
      packFactor: true,
      requestedQty: true,
      approvedQty: true,
      request: { select: { branchId: true } },
    },
    take: 5000,
  });

  const demandByItem = new Map<string, number>();
  const breakdownByItem = new Map<string, Map<string, number>>();
  for (const line of demandLines) {
    // Submitted lines carry approvedQty=null: count them only when includePending asked for it.
    const base = (line.approvedQty !== null ? line.approvedQty : args.includePending ? line.requestedQty : 0) * line.packFactor;
    if (base <= 0) continue;
    const key = String(line.itemId);
    demandByItem.set(key, (demandByItem.get(key) ?? 0) + base);
    const perBranch = breakdownByItem.get(key) ?? new Map<string, number>();
    perBranch.set(line.request.branchId, (perBranch.get(line.request.branchId) ?? 0) + base);
    breakdownByItem.set(key, perBranch);
  }

  const itemKeys = new Set<string>([...demandByItem.keys(), ...hqNeedByItem.keys()]);
  if (itemKeys.size === 0) {
    return {
      generatedAt: new Date().toISOString(),
      hqBranch: hq,
      includePending: args.includePending,
      totals: {
        items: 0, branchDemandUnits: 0, hqNeedUnits: 0, hqStockUnits: 0,
        inboundUnits: 0, purchaseUnits: 0, estTotal: 0, vendors: 0,
      },
      rows: [],
    };
  }

  const itemIds = [...itemKeys].map((k) => itemIdToDecimal(Number(k)));
  const items = await db.item.findMany({
    where: { id: { in: itemIds } },
    select: {
      id: true, legacyId: true, itemCode: true, barcode: true, nameAr: true, nameEn: true,
      unit: true, packSize: true, vendorId: true, vendorNo: true, costPrice: true, isActive: true,
    },
  });

  const vendorRowIds = [...new Set(items.map((i) => i.vendorId).filter((v): v is number => v !== null))];
  const vendors = vendorRowIds.length
    ? await db.vendor.findMany({
        where: { vendorId: { in: vendorRowIds } },
        select: { vendorId: true, vendorNo: true, nameEn: true, nameAr: true },
      })
    : [];
  const vendorById = new Map(vendors.map((v) => [v.vendorId, v]));

  // HQ sellable stock (near-expiry excluded, same rule as the branch shortage).
  const asOf = utcDay(new Date());
  const nearExpiryCutoff = addUtcDays(asOf, Math.max(0, policy.nearExpiryDays));
  const stockRows = await db.$queryRaw<Array<{ itemId: Prisma.Decimal | number; sellableQty: number }>>(Prisma.sql`
    SELECT b.[itemId] AS [itemId],
           SUM(CASE WHEN b.[expiryDate] > ${nearExpiryCutoff} THEN b.[qtyOnHand] ELSE 0 END) AS [sellableQty]
    FROM [dbo].[batches] b
    WHERE b.[companyId] = ${args.companyId} AND b.[branchId] = ${hq.id} AND b.[qtyOnHand] > 0
      AND b.[itemId] IN (${Prisma.join(itemIds)})
    GROUP BY b.[itemId]
  `);
  const stockByItem = new Map(stockRows.map((r) => [String(r.itemId), Number(r.sellableQty ?? 0)]));

  // Inbound already ordered (sent/confirmed POs only — drafts are not committed supply yet).
  const inboundGroups = await db.purchaseOrderLine.groupBy({
    by: ['itemId'],
    where: {
      itemId: { in: itemIds },
      po: { companyId: args.companyId, status: { in: ['sent', 'confirmed', 'partially_received'] } },
    },
    _sum: { baseQty: true, receivedQty: true },
  });
  const inboundByItem = new Map(
    inboundGroups.map((g) => [
      String(g.itemId),
      Math.max(0, (g._sum.baseQty ?? 0) - (g._sum.receivedQty ?? 0)),
    ]),
  );

  const purchaseCosts = await resolvePurchaseUnitCosts(db, {
    companyId: args.companyId,
    hqBranchId: hq.id,
    items,
  });

  const rows: ConsolidationRow[] = [];
  for (const item of items) {
    const key = String(item.id);
    const packFactor = Math.max(1, Math.floor(Number(item.packSize) || 1));
    const branchDemandQty = demandByItem.get(key) ?? 0;
    const hqNeedQty = hqNeedByItem.get(key) ?? 0;
    const hqStockQty = stockByItem.get(key) ?? 0;
    const inboundQty = inboundByItem.get(key) ?? 0;
    const netQty = branchDemandQty + hqNeedQty - hqStockQty - inboundQty;
    const purchaseQty = netQty > 0 ? Math.ceil(netQty / packFactor) * packFactor : 0;
    const purchasePacks = purchaseQty / packFactor;
    const vendor = item.vendorId !== null ? vendorById.get(item.vendorId) : undefined;
    const resolvedCost = purchaseCosts.get(key);
    const unitCostEstimate = resolvedCost ? resolvedCost.unitCost : null;
    rows.push({
      itemRowId: key,
      itemId: browserItemId(item),
      itemCode: item.itemCode ?? null,
      barcode: item.barcode,
      nameAr: item.nameAr,
      nameEn: item.nameEn,
      orderUnit: item.unit,
      packFactor,
      branchDemandQty,
      branchBreakdown: [...(breakdownByItem.get(key)?.entries() ?? [])].map(([branchId, qty]) => ({
        branchId,
        qty,
      })),
      hqNeedQty,
      hqStockQty,
      inboundQty,
      netQty: Math.max(0, netQty),
      purchaseQty,
      purchasePacks,
      vendorRowId: item.vendorId ?? null,
      vendorNo: item.vendorNo ?? vendor?.vendorNo ?? null,
      vendorNameEn: vendor?.nameEn ?? null,
      vendorNameAr: vendor?.nameAr ?? null,
      unitCostEstimate,
      costSource: resolvedCost?.source ?? null,
      estTotal: round2(purchasePacks * (unitCostEstimate ?? 0)),
    });
  }
  rows.sort((a, b) => b.branchDemandQty + b.hqNeedQty - (a.branchDemandQty + a.hqNeedQty));

  return {
    generatedAt: new Date().toISOString(),
    hqBranch: hq,
    includePending: args.includePending,
    totals: {
      items: rows.length,
      branchDemandUnits: rows.reduce((s, r) => s + r.branchDemandQty, 0),
      hqNeedUnits: rows.reduce((s, r) => s + r.hqNeedQty, 0),
      hqStockUnits: rows.reduce((s, r) => s + r.hqStockQty, 0),
      inboundUnits: rows.reduce((s, r) => s + r.inboundQty, 0),
      purchaseUnits: rows.reduce((s, r) => s + r.purchaseQty, 0),
      estTotal: round2(rows.reduce((s, r) => s + r.estTotal, 0)),
      vendors: new Set(rows.map((r) => r.vendorRowId).filter((v) => v !== null)).size,
    },
    rows,
  };
}

// ---------------------------------------------------------------------------
// Purchase orders
// ---------------------------------------------------------------------------

export const PO_STATUSES = [
  'draft', 'sent', 'confirmed', 'partially_received', 'received', 'closed', 'cancelled',
] as const;

export interface PurchaseOrderLineDto {
  id: string;
  lineNo: number;
  itemId: string;
  itemRowId: string;
  itemNameEn: string;
  itemNameAr: string;
  orderUnit: string;
  packFactor: number;
  orderedQty: number;
  baseQty: number;
  unitCost: number;
  receivedQty: number;
  vatRate: number;
  lineTotal: number;
}

export interface PurchaseOrderDto {
  id: string;
  poNo: string;
  companyId: string;
  branchId: string;
  vendorId: string;
  vendorNo: string | null;
  vendorNameEn: string;
  vendorNameAr: string;
  status: string;
  orderDate: string;
  expectedDate: string | null;
  currency: string;
  subtotal: number;
  vat: number;
  total: number;
  notes: string | null;
  createdBy: string;
  approvedBy: string | null;
  lineCount: number;
  totalBaseQty: number;
  lines?: PurchaseOrderLineDto[];
}

function mapPoLine(raw: unknown): PurchaseOrderLineDto {
  const line = raw as Record<string, unknown>;
  const num = (v: unknown) => Number(v ?? 0);
  return {
    id: String(line.id ?? ''),
    lineNo: num(line.lineNo),
    itemId: String(line.browserItemId ?? ''),
    itemRowId: String(line.itemId ?? ''),
    itemNameEn: String(line.itemNameEn ?? ''),
    itemNameAr: String(line.itemNameAr ?? ''),
    orderUnit: String(line.orderUnit ?? ''),
    packFactor: num(line.packFactor),
    orderedQty: num(line.orderedQty),
    baseQty: num(line.baseQty),
    unitCost: num(line.unitCost),
    receivedQty: num(line.receivedQty),
    vatRate: num(line.vatRate),
    lineTotal: num(line.lineTotal),
  };
}

export function mapPurchaseOrder(raw: unknown, withLines: boolean): PurchaseOrderDto {
  const po = raw as Record<string, unknown> & { lines?: unknown[] };
  const lines = (po.lines ?? []).map(mapPoLine);
  const dateOnly = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
  return {
    id: String(po.id),
    poNo: String(po.poNo ?? ''),
    companyId: String(po.companyId ?? ''),
    branchId: String(po.branchId ?? ''),
    vendorId: String(po.vendorId ?? ''),
    vendorNo: (po.vendorNo as string | null) ?? null,
    vendorNameEn: String(po.vendorNameEn ?? ''),
    vendorNameAr: String(po.vendorNameAr ?? ''),
    status: String(po.status ?? ''),
    orderDate: dateOnly(po.orderDate) ?? '',
    expectedDate: dateOnly(po.expectedDate),
    currency: String(po.currency ?? 'SAR'),
    subtotal: Number(po.subtotal ?? 0),
    vat: Number(po.vat ?? 0),
    total: Number(po.total ?? 0),
    notes: (po.notes as string | null) ?? null,
    createdBy: String(po.createdBy ?? ''),
    approvedBy: (po.approvedBy as string | null) ?? null,
    lineCount: lines.length,
    totalBaseQty: lines.reduce((s, l) => s + l.baseQty, 0),
    ...(withLines ? { lines } : {}),
  };
}

export interface CreatePoLineInput {
  itemId: string;
  itemRowId?: string;
  /** Ordered quantity in packs. */
  orderedQty: number;
}

export function validateCreatePurchaseOrders(body: unknown): {
  lines: CreatePoLineInput[];
  expectedDate: Date | null;
  notes: string | null;
} {
  const input = object(body);
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw badRequest('At least one purchase-order line is required.');
  }
  if (input.lines.length > 200) throw badRequest('A purchase-order run may contain at most 200 lines.');
  const lines = input.lines.map((raw, index) => {
    const line = object(raw);
    const itemRowId =
      line.itemRowId === undefined || line.itemRowId === null || line.itemRowId === ''
        ? undefined
        : text(line.itemRowId, `lines[${index}].itemRowId`, 20);
    return {
      itemId: text(line.itemId, `lines[${index}].itemId`, 100),
      itemRowId,
      orderedQty: integer(line.orderedQty, `lines[${index}].orderedQty`, 1, 1_000_000),
    };
  });
  let expectedDate: Date | null = null;
  if (input.expectedDate !== undefined && input.expectedDate !== null && input.expectedDate !== '') {
    if (typeof input.expectedDate !== 'string') throw badRequest('`expectedDate` must be an ISO date.');
    const parsed = new Date(`${input.expectedDate.trim()}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) throw badRequest('`expectedDate` must be an ISO date (YYYY-MM-DD).');
    expectedDate = parsed;
  }
  return { lines, expectedDate, notes: text(input.notes, 'notes', 1000, false) || null };
}

const PRIORITY_RANK: Record<string, number> = { critical: 0, urgent: 1, normal: 2 };

export async function createPurchaseOrders(
  db: PrismaClient,
  args: {
    companyId: string;
    actor: string;
    lines: CreatePoLineInput[];
    expectedDate: Date | null;
    notes: string | null;
  },
): Promise<PurchaseOrderDto[]> {
  const hq = await getHqBranch(db, args.companyId);
  if (!hq) throw new RequestError(400, 'No head-office branch (isHq) is configured for this company.');

  // Resolve items and group by their preferred vendor (item master). Unassigned items cannot be
  // ordered until a vendor is set on the item — the consolidation screen shows them separately.
  const resolved: Array<{ line: CreatePoLineInput; itemRowId: number }> = [];
  for (const line of args.lines) {
    let itemRowId: number | undefined;
    if (line.itemRowId && /^\d{1,8}$/.test(line.itemRowId.trim())) itemRowId = Number(line.itemRowId.trim());
    else if (line.itemRowId) throw badRequest(`Item ${line.itemId} has an invalid row id.`);
    if (itemRowId === undefined) {
      const { resolveItemId } = await import('../items/ids.js');
      itemRowId = await resolveItemId(db, line.itemId);
    }
    if (itemRowId === undefined) throw badRequest(`Item ${line.itemId} does not exist in the item master.`);
    resolved.push({ line, itemRowId });
  }

  const items = await db.item.findMany({
    where: { id: { in: resolved.map((r) => itemIdToDecimal(r.itemRowId)) } },
    select: {
      id: true, legacyId: true, itemCode: true, barcode: true, nameAr: true, nameEn: true,
      unit: true, packSize: true, vendorId: true, vendorNo: true, costPrice: true, vatRate: true, isActive: true,
    },
  });
  const itemById = new Map(items.map((i) => [String(i.id), i]));

  const vendorIds = [...new Set(items.map((i) => i.vendorId).filter((v): v is number => v !== null))];
  const vendors = vendorIds.length
    ? await db.vendor.findMany({
        where: { vendorId: { in: vendorIds } },
        select: { vendorId: true, vendorNo: true, nameEn: true, nameAr: true },
      })
    : [];
  const vendorById = new Map(vendors.map((v) => [v.vendorId, v]));

  const purchaseCosts = await resolvePurchaseUnitCosts(db, {
    companyId: args.companyId,
    hqBranchId: hq.id,
    items,
  });

  interface PreparedLine {
    vendorRowId: number;
    item: (typeof items)[number];
    orderedQty: number;
    packFactor: number;
    baseQty: number;
    unitCost: number;
    lineTotal: number;
  }
  const prepared: PreparedLine[] = [];
  const unassigned: string[] = [];
  for (const { line, itemRowId } of resolved) {
    const item = itemById.get(String(itemRowId));
    if (!item) throw badRequest(`Item ${line.itemId} does not exist in the item master.`);
    if (!item.isActive) throw badRequest(`Item ${item.nameEn || item.nameAr} is inactive and cannot be ordered.`);
    if (item.vendorId === null || !vendorById.has(item.vendorId)) {
      unassigned.push(item.nameEn || item.nameAr || line.itemId);
      continue;
    }
    const packFactor = Math.max(1, Math.floor(Number(item.packSize) || 1));
    // Snapshot the resolved purchase cost (latest purchase invoice for the preferred vendor,
    // then batch, then master — see resolvePurchaseUnitCosts), per order unit.
    const unitCost = purchaseCosts.get(String(item.id))?.unitCost ?? 0;
    prepared.push({
      vendorRowId: item.vendorId,
      item,
      orderedQty: line.orderedQty,
      packFactor,
      baseQty: line.orderedQty * packFactor,
      unitCost,
      lineTotal: round2(line.orderedQty * unitCost),
    });
  }
  if (unassigned.length) {
    throw badRequest(`These items have no preferred vendor set: ${unassigned.join(', ')}.`);
  }
  if (prepared.length === 0) throw badRequest('No orderable lines.');

  const byVendor = new Map<number, PreparedLine[]>();
  for (const line of prepared) {
    const group = byVendor.get(line.vendorRowId) ?? [];
    group.push(line);
    byVendor.set(line.vendorRowId, group);
  }

  const orders = await db.$transaction(async (tx) => {
    // Approved request lines awaiting supply, with what earlier POs already sourced against them.
    const candidateLines = await tx.replenishmentRequestLine.findMany({
      where: {
        request: {
          companyId: args.companyId,
          status: { in: ['approved', 'partially_approved'] },
        },
        approvedQty: { gt: 0 },
      },
      select: {
        id: true, itemId: true, packFactor: true, approvedQty: true,
        request: { select: { priority: true, submittedAt: true } },
      },
    });
    const sourcedGroups = candidateLines.length
      ? await tx.purchaseOrderSource.groupBy({
          by: ['requestLineId'],
          where: { requestLine: { id: { in: candidateLines.map((l) => l.id) } } },
          _sum: { qtyBase: true },
        })
      : [];
    const sourcedByLine = new Map(sourcedGroups.map((g) => [g.requestLineId, g._sum.qtyBase ?? 0]));

    const remainingByItem = new Map<string, typeof candidateLines>();
    for (const line of candidateLines) {
      const remaining = (line.approvedQty ?? 0) * line.packFactor - (sourcedByLine.get(line.id) ?? 0);
      if (remaining <= 0) continue;
      const key = String(line.itemId);
      const arr = remainingByItem.get(key) ?? [];
      arr.push(line);
      remainingByItem.set(key, arr);
    }
    for (const arr of remainingByItem.values()) {
      arr.sort((a, b) => {
        const pa = PRIORITY_RANK[a.request.priority] ?? 2;
        const pb = PRIORITY_RANK[b.request.priority] ?? 2;
        if (pa !== pb) return pa - pb;
        return a.request.submittedAt.getTime() - b.request.submittedAt.getTime();
      });
    }

    const created: PurchaseOrderDto[] = [];
    for (const [vendorRowId, group] of byVendor) {
      const vendor = vendorById.get(vendorRowId)!;
      const sequence = await tx.$queryRaw<Array<{ value: number }>>(Prisma.sql`
        SELECT NEXT VALUE FOR [dbo].[purchase_order_no_seq] AS [value]
      `);
      const poNo = `PO-${String(Number(sequence[0].value)).padStart(6, '0')}`;
      const subtotal = round2(group.reduce((s, l) => s + l.lineTotal, 0));
      const vat = round2(group.reduce((s, l) => s + l.lineTotal * Number(l.item.vatRate ?? 0), 0));

      const po = await tx.purchaseOrder.create({
        data: {
          poNo,
          companyId: args.companyId,
          branchId: hq.id,
          vendorId: String(vendor.vendorId),
          vendorNo: vendor.vendorNo,
          vendorNameEn: vendor.nameEn,
          vendorNameAr: vendor.nameAr,
          status: 'draft',
          orderDate: new Date(),
          expectedDate: args.expectedDate,
          currency: 'SAR',
          subtotal: new Prisma.Decimal(subtotal),
          vat: new Prisma.Decimal(vat),
          total: new Prisma.Decimal(round2(subtotal + vat)),
          notes: args.notes,
          createdBy: args.actor,
          lines: {
            create: group.map((l, index) => ({
              lineNo: index + 1,
              itemId: itemIdToDecimal(Number(l.item.id)),
              browserItemId: browserItemId(l.item as never),
              itemNameEn: l.item.nameEn,
              itemNameAr: l.item.nameAr,
              orderUnit: l.item.unit,
              packFactor: l.packFactor,
              orderedQty: l.orderedQty,
              baseQty: l.baseQty,
              unitCost: new Prisma.Decimal(l.unitCost),
              vatRate: new Prisma.Decimal(Number(l.item.vatRate ?? 0)),
              lineTotal: new Prisma.Decimal(l.lineTotal),
            })),
          },
        },
        include: { lines: { orderBy: { lineNo: 'asc' } } },
      });

      // Link sources: fill approved request lines critical-first/oldest-first per item.
      for (const poLine of po.lines) {
        let remaining = poLine.baseQty;
        const candidates = remainingByItem.get(String(poLine.itemId)) ?? [];
        for (const candidate of candidates) {
          if (remaining <= 0) break;
          const approvedBase = (candidate.approvedQty ?? 0) * candidate.packFactor;
          const already = sourcedByLine.get(candidate.id) ?? 0;
          const stillNeeded = approvedBase - already;
          if (stillNeeded <= 0) continue;
          const allocated = Math.min(stillNeeded, remaining);
          await tx.purchaseOrderSource.create({
            data: { poLineId: poLine.id, requestLineId: candidate.id, qtyBase: allocated },
          });
          sourcedByLine.set(candidate.id, already + allocated);
          remaining -= allocated;
        }
      }

      created.push(mapPurchaseOrder(po, true));
    }
    return created;
  });

  return orders;
}

export async function listPurchaseOrders(
  db: PrismaClient,
  args: { companyId: string; status?: string; limit?: number },
): Promise<PurchaseOrderDto[]> {
  const rows = await db.purchaseOrder.findMany({
    where: {
      companyId: args.companyId,
      ...(args.status && args.status !== 'all' ? { status: args.status } : {}),
    },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
    orderBy: { createdAt: 'desc' },
    take: Math.min(200, Math.max(1, Math.floor(args.limit ?? 100))),
  });
  return rows.map((r) => mapPurchaseOrder(r, true));
}

export async function getPurchaseOrder(
  db: PrismaClient,
  args: { companyId: string; id: string },
): Promise<PurchaseOrderDto | null> {
  const row = await db.purchaseOrder.findFirst({
    where: { id: args.id, companyId: args.companyId },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  return row ? mapPurchaseOrder(row, true) : null;
}

export async function sendPurchaseOrder(
  db: PrismaClient,
  args: { companyId: string; id: string; actor: string },
): Promise<{ order: PurchaseOrderDto; alreadySent: boolean }> {
  const row = await db.purchaseOrder.findFirst({
    where: { id: args.id, companyId: args.companyId },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!row) throw new RequestError(404, 'Purchase order not found.');
  if (row.status === 'sent' || row.status === 'confirmed' || row.status === 'partially_received' || row.status === 'received') {
    return { order: mapPurchaseOrder(row, true), alreadySent: true };
  }
  if (row.status !== 'draft') {
    throw new RequestError(409, `Only a draft purchase order can be sent (current status: ${row.status}).`);
  }
  const updated = await db.purchaseOrder.update({
    where: { id: row.id },
    data: { status: 'sent', approvedBy: args.actor, rowVersion: { increment: 1 } },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  return { order: mapPurchaseOrder(updated, true), alreadySent: false };
}

export { OPEN_REQUEST_STATUSES };
