// Phase 3 replenishment: allocation (preview + confirm), PO receiving, branch receipt.
//
// Allocation fairness (design §5.5): critical requests first, then shortest cover, then oldest —
// each takes from HQ FEFO batches (earliest expiry first, expired never allocated), net of what
// still-pending transfers already promised. Confirming creates REAL stock transfers in the
// existing ledger (status pending; the existing approve endpoint then moves the stock), linked
// back via sourceRequestId/sourceRequestLineId. The shortfall after HQ stock and sourced inbound
// POs is the Backorder, shown with the covering PO's ETA.
//
// Receiving a PO writes HQ batches at the PO line's actual cost (per base unit), tops up by
// weighted average when the batch number already exists, and refreshes the item card average.
import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { RequestError, badRequest, integer, object, text } from '../validation/common.js';
import { refreshItemAverageCost } from '../items/averageCost.js';
import { getHqBranch, mapPurchaseOrder, type PurchaseOrderDto } from './hq.js';
import { mapRequest, type RequestDto } from './requests.js';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

const PRIORITY_RANK: Record<string, number> = { critical: 0, urgent: 1, normal: 2 };

function priorityRank(priority: string): number {
  return PRIORITY_RANK[priority] ?? 2;
}

// ---------------------------------------------------------------------------
// Shared demand loading
// ---------------------------------------------------------------------------

interface DemandLine {
  id: string;
  itemId: Prisma.Decimal;
  browserItemId: string;
  itemNameEn: string;
  itemNameAr: string;
  orderUnit: string;
  packFactor: number;
  approvedQty: number | null;
  approvedBaseQty: number;
  coverDays: number;
  lineStatus: string;
  request: {
    id: string;
    requestNo: string;
    branchId: string;
    priority: string;
    status: string;
    submittedAt: Date;
  };
}

async function loadDemandLines(db: PrismaClient, companyId: string): Promise<DemandLine[]> {
  const rows = await db.replenishmentRequestLine.findMany({
    where: {
      request: { companyId, status: { in: ['approved', 'partially_approved', 'allocated'] } },
      approvedQty: { gt: 0 },
    },
    select: {
      id: true, itemId: true, browserItemId: true, itemNameEn: true, itemNameAr: true,
      orderUnit: true, packFactor: true, approvedQty: true, coverDays: true, lineStatus: true,
      request: { select: { id: true, requestNo: true, branchId: true, priority: true, status: true, submittedAt: true } },
    },
    take: 5000,
  });
  return rows.map((row) => ({
    ...row,
    approvedBaseQty: (row.approvedQty ?? 0) * row.packFactor,
    coverDays: Number(row.coverDays),
  }));
}

function sortDemand(lines: DemandLine[]): DemandLine[] {
  return [...lines].sort((a, b) => {
    const byPriority = priorityRank(a.request.priority) - priorityRank(b.request.priority);
    if (byPriority !== 0) return byPriority;
    if (a.coverDays !== b.coverDays) return a.coverDays - b.coverDays;
    return a.request.submittedAt.getTime() - b.request.submittedAt.getTime();
  });
}

async function transferredByLine(
  db: PrismaClient,
  companyId: string,
  statuses: string[],
): Promise<Map<string, number>> {
  const groups = await db.stockTransferLine.groupBy({
    by: ['sourceRequestLineId'],
    where: {
      sourceRequestLineId: { not: null },
      transfer: { companyId, status: { in: statuses } },
    },
    _sum: { qty: true },
  });
  return new Map(groups.map((g) => [String(g.sourceRequestLineId), g._sum.qty ?? 0]));
}

interface FefoBatch {
  batchNo: string;
  expiryDate: Date;
  qtyOnHand: number;
  costPrice: number;
  available: number;
}

async function loadFefoPool(
  db: PrismaClient,
  companyId: string,
  hqBranchId: string,
  itemIds: Prisma.Decimal[],
): Promise<Map<string, FefoBatch[]>> {
  if (itemIds.length === 0) return new Map();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const batches = await db.batch.findMany({
    where: {
      companyId,
      branchId: hqBranchId,
      itemId: { in: itemIds },
      qtyOnHand: { gt: 0 },
      expiryDate: { gt: today },
    },
    select: { itemId: true, batchNo: true, expiryDate: true, qtyOnHand: true, costPrice: true },
    orderBy: [{ expiryDate: 'asc' }, { receivedDate: 'asc' }],
    take: 5000,
  });

  // Pending transfers already promised parts of these batches — net them out of availability.
  const pending = await db.stockTransferLine.groupBy({
    by: ['itemRowId', 'batchNo'],
    where: {
      transfer: { companyId, fromBranchId: hqBranchId, status: 'pending' },
      itemRowId: { in: itemIds },
    },
    _sum: { qty: true },
  });
  const promised = new Map(pending.map((p) => [`${String(p.itemRowId)}\u0000${p.batchNo}`, p._sum.qty ?? 0]));

  const pool = new Map<string, FefoBatch[]>();
  for (const batch of batches) {
    const key = String(batch.itemId);
    const reserved = promised.get(`${key}\u0000${batch.batchNo}`) ?? 0;
    const entry: FefoBatch = {
      batchNo: batch.batchNo,
      expiryDate: batch.expiryDate,
      qtyOnHand: batch.qtyOnHand,
      costPrice: Number(batch.costPrice),
      available: Math.max(0, batch.qtyOnHand - reserved),
    };
    const arr = pool.get(key) ?? [];
    arr.push(entry);
    pool.set(key, arr);
  }
  return pool;
}

// ---------------------------------------------------------------------------
// Allocation preview
// ---------------------------------------------------------------------------

export interface AllocationPreviewRow {
  requestLineId: string;
  requestId: string;
  requestNo: string;
  branchId: string;
  priority: string;
  itemRowId: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  orderUnit: string;
  packFactor: number;
  coverDays: number;
  approvedBaseQty: number;
  transferredBaseQty: number;
  remainingBaseQty: number;
  suggestedAllocQty: number;
  incomingSourcedQty: number;
  incomingPo: { poNo: string; status: string; expectedDate: string | null } | null;
  backorderQty: number;
  fefoBatches: Array<{ batchNo: string; expiryDate: string; availableQty: number }>;
}

export async function previewAllocation(
  db: PrismaClient,
  companyId: string,
): Promise<{
  generatedAt: string;
  hqBranch: { id: string; code: string; nameEn: string; nameAr: string };
  totals: { lines: number; remainingUnits: number; allocatableUnits: number; backorderUnits: number };
  rows: AllocationPreviewRow[];
}> {
  const hq = await getHqBranch(db, companyId);
  if (!hq) throw new RequestError(400, 'No head-office branch (isHq) is configured for this company.');

  const demand = sortDemand(await loadDemandLines(db, companyId));
  const transferred = await transferredByLine(db, companyId, ['pending', 'approved']);
  const itemIds = [...new Set(demand.map((l) => l.itemId))];
  const pool = await loadFefoPool(db, companyId, hq.id, itemIds);

  // Inbound already sourced to these lines by purchase orders (any open PO status).
  const sources = demand.length
    ? await db.purchaseOrderSource.findMany({
        where: { requestLineId: { in: demand.map((l) => l.id) } },
        select: {
          requestLineId: true,
          qtyBase: true,
          poLine: { select: { po: { select: { poNo: true, status: true, expectedDate: true } } } },
        },
        take: 5000,
      })
    : [];
  const inboundByLine = new Map<string, number>();
  const inboundPoByLine = new Map<string, AllocationPreviewRow['incomingPo']>();
  for (const source of sources) {
    if (['closed', 'cancelled'].includes(source.poLine.po.status)) continue;
    inboundByLine.set(source.requestLineId, (inboundByLine.get(source.requestLineId) ?? 0) + source.qtyBase);
    if (!inboundPoByLine.has(source.requestLineId)) {
      inboundPoByLine.set(source.requestLineId, {
        poNo: source.poLine.po.poNo,
        status: source.poLine.po.status,
        expectedDate: source.poLine.po.expectedDate ? source.poLine.po.expectedDate.toISOString().slice(0, 10) : null,
      });
    }
  }

  // Simulation in fairness order (design §5.5): critical then urgent take their full remaining
  // need first; the normal tier splits whatever pool is left PROPORTIONALLY to remaining need
  // (floor + largest remainders), so one branch cannot starve the others at the same priority.
  const remainingPool = new Map<string, number>();
  for (const [key, batches] of pool) {
    remainingPool.set(key, batches.reduce((s, b) => s + b.available, 0));
  }
  const remainingOf = (line: DemandLine) =>
    Math.max(0, line.approvedBaseQty - (transferred.get(line.id) ?? 0));
  const suggestedByLine = new Map<string, number>();

  for (const line of demand) {
    if (line.request.priority === 'normal') continue;
    const remaining = remainingOf(line);
    if (remaining <= 0) continue;
    const key = String(line.itemId);
    const suggested = Math.min(remaining, remainingPool.get(key) ?? 0);
    suggestedByLine.set(line.id, suggested);
    remainingPool.set(key, (remainingPool.get(key) ?? 0) - suggested);
  }

  const normalByItem = new Map<string, DemandLine[]>();
  for (const line of demand) {
    if (line.request.priority !== 'normal' || remainingOf(line) <= 0) continue;
    const key = String(line.itemId);
    const arr = normalByItem.get(key) ?? [];
    arr.push(line);
    normalByItem.set(key, arr);
  }
  for (const [key, lines] of normalByItem) {
    const poolLeft = remainingPool.get(key) ?? 0;
    const totalRemaining = lines.reduce((s, l) => s + remainingOf(l), 0);
    if (poolLeft >= totalRemaining) {
      for (const line of lines) suggestedByLine.set(line.id, remainingOf(line));
      remainingPool.set(key, poolLeft - totalRemaining);
      continue;
    }
    const shares = lines.map((line) => {
      const exact = totalRemaining > 0 ? (remainingOf(line) * poolLeft) / totalRemaining : 0;
      return { line, exact, base: Math.floor(exact) };
    });
    let leftover = poolLeft - shares.reduce((s, x) => s + x.base, 0);
    const byRemainder = [...shares].sort(
      (a, b) => b.exact - b.base - (a.exact - a.base) || a.line.request.submittedAt.getTime() - b.line.request.submittedAt.getTime(),
    );
    for (const share of byRemainder) {
      if (leftover <= 0) break;
      if (share.base < remainingOf(share.line)) {
        share.base += 1;
        leftover -= 1;
      }
    }
    for (const share of shares) suggestedByLine.set(share.line.id, share.base);
    remainingPool.set(key, 0);
  }

  const rows: AllocationPreviewRow[] = [];
  for (const line of demand) {
    const transferredBase = transferred.get(line.id) ?? 0;
    const remaining = Math.max(0, line.approvedBaseQty - transferredBase);
    if (remaining <= 0) continue;
    const key = String(line.itemId);
    const suggested = suggestedByLine.get(line.id) ?? 0;
    const incoming = inboundByLine.get(line.id) ?? 0;
    rows.push({
      requestLineId: line.id,
      requestId: line.request.id,
      requestNo: line.request.requestNo,
      branchId: line.request.branchId,
      priority: line.request.priority,
      itemRowId: key,
      itemId: line.browserItemId,
      itemNameEn: line.itemNameEn,
      itemNameAr: line.itemNameAr,
      orderUnit: line.orderUnit,
      packFactor: line.packFactor,
      coverDays: line.coverDays,
      approvedBaseQty: line.approvedBaseQty,
      transferredBaseQty: transferredBase,
      remainingBaseQty: remaining,
      suggestedAllocQty: suggested,
      incomingSourcedQty: incoming,
      incomingPo: inboundPoByLine.get(line.id) ?? null,
      backorderQty: Math.max(0, remaining - suggested - incoming),
      fefoBatches: (pool.get(key) ?? []).slice(0, 3).map((b) => ({
        batchNo: b.batchNo,
        expiryDate: b.expiryDate.toISOString().slice(0, 10),
        availableQty: b.available,
      })),
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    hqBranch: hq,
    totals: {
      lines: rows.length,
      remainingUnits: rows.reduce((s, r) => s + r.remainingBaseQty, 0),
      allocatableUnits: rows.reduce((s, r) => s + r.suggestedAllocQty, 0),
      backorderUnits: rows.reduce((s, r) => s + r.backorderQty, 0),
    },
    rows,
  };
}

// ---------------------------------------------------------------------------
// Allocation confirm
// ---------------------------------------------------------------------------

export interface AllocationDecision {
  requestLineId: string;
  qtyBase: number;
}

export function validateConfirmBody(body: unknown): AllocationDecision[] {
  const input = object(body);
  if (!Array.isArray(input.decisions) || input.decisions.length === 0) {
    throw badRequest('At least one allocation decision is required.');
  }
  if (input.decisions.length > 500) throw badRequest('At most 500 allocation decisions per confirm.');
  const seen = new Set<string>();
  return input.decisions.map((raw, index) => {
    const decision = object(raw);
    const requestLineId = text(decision.requestLineId, `decisions[${index}].requestLineId`, 100);
    if (seen.has(requestLineId)) throw badRequest(`decisions[${index}] repeats request line ${requestLineId}.`);
    seen.add(requestLineId);
    return {
      requestLineId,
      qtyBase: integer(decision.qtyBase, `decisions[${index}].qtyBase`, 1, 100_000_000),
    };
  });
}

export interface CreatedAllocationTransfer {
  id: string;
  transferNo: string;
  toBranchId: string;
  sourceRequestId: string;
  lineCount: number;
  totalQty: number;
}

export async function confirmAllocation(
  db: PrismaClient,
  args: { companyId: string; actor: string; decisions: AllocationDecision[] },
): Promise<{ transfers: CreatedAllocationTransfer[]; allocated: Array<{ requestLineId: string; allocatedBaseQty: number }> }> {
  const hq = await getHqBranch(db, args.companyId);
  if (!hq) throw new RequestError(400, 'No head-office branch (isHq) is configured for this company.');

  return db.$transaction(async (tx) => {
    const demand = sortDemand(await loadDemandLines(tx as unknown as PrismaClient, args.companyId));
    const byId = new Map(demand.map((l) => [l.id, l]));
    for (const decision of args.decisions) {
      if (!byId.has(decision.requestLineId)) {
        throw badRequest(`Request line ${decision.requestLineId} is not awaiting allocation.`);
      }
    }

    const transferred = await transferredByLine(tx as unknown as PrismaClient, args.companyId, ['pending', 'approved']);
    const itemIds = [...new Set(args.decisions.map((d) => byId.get(d.requestLineId)!.itemId))];
    const pool = await loadFefoPool(tx as unknown as PrismaClient, args.companyId, hq.id, itemIds);
    // Mutable FEFO consumption inside this transaction (pool batches are copies).
    const consumption = new Map<string, number>(); // batchKey -> consumed by this confirm

    const orderedDecisions = sortDemand(
      args.decisions.map((d) => byId.get(d.requestLineId)!).filter(Boolean),
    ).map((line) => ({
      line,
      qtyBase: args.decisions.find((d) => d.requestLineId === line.id)!.qtyBase,
    }));

    // Group picked quantities by request (one transfer per destination request).
    const picksByRequest = new Map<
      string,
      Array<{ line: DemandLine; batch: FefoBatch; qty: number }>
    >();
    const allocated: Array<{ requestLineId: string; allocatedBaseQty: number }> = [];

    for (const { line, qtyBase } of orderedDecisions) {
      const remaining = line.approvedBaseQty - (transferred.get(line.id) ?? 0);
      if (qtyBase > remaining) {
        throw badRequest(
          `Allocation for ${line.itemNameEn || line.itemNameAr} (${qtyBase}) exceeds the remaining ${remaining} on ${line.request.requestNo}.`,
        );
      }
      let need = qtyBase;
      const batches = pool.get(String(line.itemId)) ?? [];
      for (const batch of batches) {
        if (need <= 0) break;
        const batchKey = `${String(line.itemId)}\u0000${batch.batchNo}`;
        const alreadyConsumed = consumption.get(batchKey) ?? 0;
        const available = Math.max(0, batch.available - alreadyConsumed);
        if (available <= 0) continue;
        const take = Math.min(available, need);
        consumption.set(batchKey, alreadyConsumed + take);
        const picks = picksByRequest.get(line.request.id) ?? [];
        picks.push({ line, batch, qty: take });
        picksByRequest.set(line.request.id, picks);
        need -= take;
      }
      if (need > 0) {
        throw new RequestError(
          409,
          `Insufficient HQ stock for ${line.itemNameEn || line.itemNameAr}: ${need} more units needed than FEFO can supply.`,
        );
      }
      allocated.push({ requestLineId: line.id, allocatedBaseQty: qtyBase });
    }

    const prefix = hq.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'HQ';
    const transfers: CreatedAllocationTransfer[] = [];

    for (const [requestId, picks] of picksByRequest) {
      const requestLine = picks[0].line;
      const sequence = await tx.$queryRaw<Array<{ value: number }>>(Prisma.sql`
        SELECT NEXT VALUE FOR [dbo].[stock_transfer_no_seq] AS [value]
      `);
      const transferNo = `${prefix}-TRF-${String(Number(sequence[0].value)).padStart(6, '0')}`;
      const transferId = `alloc-${randomUUID()}`;
      await tx.stockTransfer.create({
        data: {
          id: transferId,
          transferNo,
          companyId: args.companyId,
          fromBranchId: hq.id,
          toBranchId: requestLine.request.branchId,
          status: 'pending',
          notes: `Replenishment allocation for ${requestLine.request.requestNo}`,
          requestedBy: args.actor,
          sourceRequestId: requestId,
          lines: {
            create: picks.map((pick, index) => ({
              lineNo: index + 1,
              itemId: pick.line.browserItemId,
              itemRowId: pick.line.itemId,
              itemNameEn: pick.line.itemNameEn,
              itemNameAr: pick.line.itemNameAr,
              batchNo: pick.batch.batchNo,
              qty: pick.qty,
              unitCost: new Prisma.Decimal(pick.batch.costPrice),
              sourceRequestLineId: pick.line.id,
            })),
          },
        },
      });
      transfers.push({
        id: transferId,
        transferNo,
        toBranchId: requestLine.request.branchId,
        sourceRequestId: requestId,
        lineCount: picks.length,
        totalQty: picks.reduce((s, p) => s + p.qty, 0),
      });
    }

    // Header/line status: fully allocated lines become 'allocated'; the header follows when every
    // approved line is fully covered by transfers (pending counts — the transfer is the promise).
    const requestIds = [...new Set(orderedDecisions.map((d) => d.line.request.id))];
    for (const requestId of requestIds) {
      const lines = demand.filter((l) => l.request.id === requestId);
      let allAllocated = true;
      for (const line of lines) {
        const allocatedNow = orderedDecisions
          .filter((d) => d.line.id === line.id)
          .reduce((s, d) => s + d.qtyBase, 0);
        const total = (transferred.get(line.id) ?? 0) + allocatedNow;
        if (total >= line.approvedBaseQty) {
          await tx.replenishmentRequestLine.update({
            where: { id: line.id },
            data: { allocatedQty: line.approvedQty, lineStatus: 'allocated' },
          });
        } else {
          allAllocated = false;
        }
      }
      if (allAllocated) {
        await tx.replenishmentRequest.update({
          where: { id: requestId },
          data: { status: 'allocated', rowVersion: { increment: 1 } },
        });
      }
    }

    return { transfers, allocated };
  });
}

// ---------------------------------------------------------------------------
// PO receiving
// ---------------------------------------------------------------------------

export interface ReceivePoLineInput {
  poLineId: string;
  receivedPacks: number;
  batchNo: string;
  expiryDate: Date;
}

export function validateReceivePoBody(body: unknown): ReceivePoLineInput[] {
  const input = object(body);
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw badRequest('At least one receiving line is required.');
  }
  return input.lines.map((raw, index) => {
    const line = object(raw);
    const receivedPacks = integer(line.receivedPacks, `lines[${index}].receivedPacks`, 1, 100_000_000);
    const batchNo = text(line.batchNo, `lines[${index}].batchNo`, 50);
    const expiryText = text(line.expiryDate, `lines[${index}].expiryDate`, 20);
    const expiryDate = new Date(`${expiryText}T00:00:00.000Z`);
    if (Number.isNaN(expiryDate.getTime())) {
      throw badRequest(`lines[${index}].expiryDate must be an ISO date (YYYY-MM-DD).`);
    }
    return {
      poLineId: text(line.poLineId, `lines[${index}].poLineId`, 100),
      receivedPacks,
      batchNo,
      expiryDate,
    };
  });
}

export async function receivePurchaseOrder(
  db: PrismaClient,
  args: { companyId: string; actor: string; poId: string; lines: ReceivePoLineInput[] },
): Promise<PurchaseOrderDto> {
  return db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findFirst({
      where: { id: args.poId, companyId: args.companyId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!po) throw new RequestError(404, 'Purchase order not found.');
    if (!['sent', 'confirmed', 'partially_received'].includes(po.status)) {
      throw new RequestError(409, `Only a sent/confirmed purchase order can be received (current status: ${po.status}).`);
    }
    const lineById = new Map(po.lines.map((l) => [l.id, l]));
    const hqBranchId = po.branchId;
    const touchedItems = new Set<number>();

    for (const receipt of args.lines) {
      const poLine = lineById.get(receipt.poLineId);
      if (!poLine) throw badRequest(`Unknown purchase-order line ${receipt.poLineId}.`);
      const receivedBase = receipt.receivedPacks * poLine.packFactor;
      const remaining = poLine.baseQty - poLine.receivedQty;
      if (receivedBase > remaining) {
        throw badRequest(
          `Received quantity for ${poLine.itemNameEn || poLine.itemNameAr} exceeds what is still open on ${po.poNo}.`,
        );
      }
      const itemRowId = Number(poLine.itemId);
      touchedItems.add(itemRowId);
      // The batch inherits the PO line's ACTUAL purchase cost, per base unit.
      const costPerBase = Number(poLine.unitCost) / poLine.packFactor;
      const existing = await tx.batch.findFirst({
        where: { companyId: args.companyId, branchId: hqBranchId, itemId: itemRowId, batchNo: receipt.batchNo },
        select: { id: true, qtyOnHand: true, costPrice: true, purchasePrice: true },
      });
      if (existing) {
        const oldQty = existing.qtyOnHand;
        const totalQty = oldQty + receivedBase;
        const weighted = (oldValue: unknown, newValue: number) =>
          totalQty > 0 ? (oldQty * Number(oldValue ?? 0) + receivedBase * newValue) / totalQty : newValue;
        await tx.batch.update({
          where: { id: existing.id },
          data: {
            qtyOnHand: { increment: receivedBase },
            costPrice: round3(weighted(existing.costPrice, costPerBase)),
            purchasePrice: round3(weighted(existing.purchasePrice, costPerBase)),
          },
        });
      } else {
        await tx.batch.create({
          data: {
            id: `rcv-${randomUUID()}`,
            branchId: hqBranchId,
            companyId: args.companyId,
            itemId: itemRowId,
            batchNo: receipt.batchNo,
            expiryDate: receipt.expiryDate,
            receivedDate: new Date(),
            qtyOnHand: receivedBase,
            purchasePrice: costPerBase,
            purchaseDiscountPercent: Number(poLine.discount1Percent ?? 0),
            costPrice: costPerBase,
          },
        });
      }
      await tx.purchaseOrderLine.update({
        where: { id: poLine.id },
        data: { receivedQty: { increment: receivedBase } },
      });
    }

    for (const itemId of touchedItems) {
      await refreshItemAverageCost(tx, args.companyId, itemId);
    }

    const updatedLines = await tx.purchaseOrderLine.findMany({
      where: { poId: po.id },
      orderBy: { lineNo: 'asc' },
    });
    const fullyReceived = updatedLines.every((l) => l.receivedQty >= l.baseQty);
    const updated = await tx.purchaseOrder.update({
      where: { id: po.id },
      data: {
        status: fullyReceived ? 'received' : 'partially_received',
        rowVersion: { increment: 1 },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    void args.actor;
    return mapPurchaseOrder(updated, true);
  });
}

// ---------------------------------------------------------------------------
// Branch receipt confirmation
// ---------------------------------------------------------------------------

export async function receiveReplenishmentRequest(
  db: PrismaClient,
  args: { companyId: string; branchId: string; id: string; isAdmin: boolean },
): Promise<RequestDto> {
  return db.$transaction(async (tx) => {
    const row = await tx.replenishmentRequest.findFirst({
      where: { id: args.id, companyId: args.companyId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!row) throw new RequestError(404, 'Replenishment request not found.');
    if (!args.isAdmin && row.branchId !== args.branchId) {
      throw new RequestError(403, 'Only the requesting branch or an administrator can confirm receipt.');
    }
    if (row.status === 'received') return mapRequest(row, true);
    if (!['allocated', 'approved', 'partially_approved'].includes(row.status)) {
      throw new RequestError(409, `This request cannot be received yet (current status: ${row.status}).`);
    }

    // Fulfilment is proven by APPROVED transfers (stock actually moved), not by promises.
    const fulfilled = await transferredByLine(tx as unknown as PrismaClient, args.companyId, ['approved']);
    const short: string[] = [];
    for (const line of row.lines) {
      const approvedBase = (line.approvedQty ?? 0) * line.packFactor;
      if (approvedBase <= 0) continue;
      if ((fulfilled.get(line.id) ?? 0) < approvedBase) {
        short.push(line.itemNameEn || line.itemNameAr || line.browserItemId);
      }
    }
    if (short.length) {
      throw new RequestError(
        409,
        `Receipt is incomplete — these items have not been fully delivered yet: ${short.join(', ')}.`,
      );
    }

    for (const line of row.lines) {
      if ((line.approvedQty ?? 0) <= 0) continue;
      await tx.replenishmentRequestLine.update({
        where: { id: line.id },
        data: { fulfilledQty: line.approvedQty, lineStatus: 'fulfilled' },
      });
    }
    const updated = await tx.replenishmentRequest.update({
      where: { id: row.id },
      data: { status: 'received', rowVersion: { increment: 1 } },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return mapRequest(updated, true);
  });
}

export { round2 };
