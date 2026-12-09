// Phase 1 replenishment: branch request creation and reads.
//
// Rules enforced here (design §5.1/§5.6/§11), server-side so a tampered client cannot bypass them:
//   * branch/company come from the verified tenant, never the payload;
//   * packFactor comes from the item master, never the client;
//   * snapshots (stock, sales velocity, suggested qty) are recomputed in SQL at submit time and
//     frozen on the line — the client's numbers are only a hint for the stepper;
//   * no item may sit on two open requests for the same branch (409, naming the items);
//   * a quantity deviating >20% from the suggestion, or pushing stock over maxLevel, or a manual
//     (no-sales) line, requires an override reason;
//   * idempotencyKey makes a retried submit return the original request instead of a duplicate.
import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { RequestError, badRequest, integer, object, oneOf, text } from '../validation/common.js';
import { resolveItemId, parseItemRowNumber, itemIdToDecimal } from '../items/ids.js';
import { POLICY_SELECT, policyWhere, resolvePolicy, type PolicyRow } from './policy.js';
import {
  OPEN_REQUEST_STATUSES,
  addUtcDays,
  computeShortageItem,
  utcDay,
  type ShortageSourceRow,
} from './shortage.js';

export const REQUEST_STATUSES = [
  'submitted',
  'approved',
  'partially_approved',
  'rejected',
  'allocated',
  'fulfilled',
  'received',
  'closed',
  'cancelled',
] as const;

export const MAX_REQUEST_LINES = 100;
const DEVIATION_LIMIT = 0.2;

export interface ReplenishmentLineInput {
  itemId: string;
  itemRowId?: string;
  /** Order units (packs/cartons) as chosen on the stepper. */
  requestedQty: number;
  overrideReason: string | null;
}

export interface CreateRequestInput {
  id: string;
  idempotencyKey: string | null;
  priority: string;
  neededBy: Date | null;
  notes: string | null;
  lines: ReplenishmentLineInput[];
}

export function validateCreateRequest(body: unknown): CreateRequestInput {
  const input = object(body);
  const id = text(input.id, 'id', 100, false) || `rr-${randomUUID()}`;
  const idempotencyKey = text(input.idempotencyKey, 'idempotencyKey', 100, false) || null;
  const priority =
    input.priority === undefined || input.priority === null || input.priority === ''
      ? 'normal'
      : oneOf(input.priority, 'priority', ['normal', 'urgent', 'critical']);
  const notes = text(input.notes, 'notes', 1000, false) || null;

  let neededBy: Date | null = null;
  if (input.neededBy !== undefined && input.neededBy !== null && input.neededBy !== '') {
    if (typeof input.neededBy !== 'string') throw badRequest('`neededBy` must be an ISO date.');
    const parsed = new Date(`${input.neededBy.trim()}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) throw badRequest('`neededBy` must be an ISO date (YYYY-MM-DD).');
    neededBy = parsed;
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw badRequest('At least one request line is required.');
  }
  if (input.lines.length > MAX_REQUEST_LINES) {
    throw badRequest(`A request may contain at most ${MAX_REQUEST_LINES} lines.`);
  }

  const seen = new Set<string>();
  const lines = input.lines.map((raw, index): ReplenishmentLineInput => {
    const line = object(raw);
    const itemId = text(line.itemId, `lines[${index}].itemId`, 100);
    if (seen.has(itemId)) throw badRequest(`Line ${index + 1} repeats item ${itemId}.`);
    seen.add(itemId);
    const itemRowId =
      line.itemRowId === undefined || line.itemRowId === null || line.itemRowId === ''
        ? undefined
        : text(line.itemRowId, `lines[${index}].itemRowId`, 20);
    if (itemRowId !== undefined && parseItemRowNumber(itemRowId) === undefined) {
      throw badRequest(`lines[${index}].itemRowId must be a numeric row id.`);
    }
    return {
      itemId,
      itemRowId,
      requestedQty: integer(line.requestedQty, `lines[${index}].requestedQty`, 1, 1_000_000),
      overrideReason: text(line.overrideReason, `lines[${index}].overrideReason`, 300, false) || null,
    };
  });

  return { id, idempotencyKey, priority, neededBy, notes, lines };
}

export interface RequestLineDto {
  id: string;
  lineNo: number;
  itemId: string;
  itemRowId: string;
  itemNameEn: string;
  itemNameAr: string;
  orderUnit: string;
  packFactor: number;
  requestedQty: number;
  baseQty: number;
  approvedQty: number | null;
  allocatedQty: number | null;
  fulfilledQty: number | null;
  stockSnapshot: number;
  sellableSnapshot: number;
  avgDailySales: number;
  coverDays: number;
  targetQty: number;
  suggestedQty: number;
  inboundSnapshot: number;
  reorderLevel: number | null;
  maxLevel: number | null;
  reasonCode: string;
  overrideReason: string | null;
  lineStatus: string;
}

export interface RequestDto {
  id: string;
  requestNo: string;
  companyId: string;
  branchId: string;
  status: string;
  priority: string;
  neededBy: string | null;
  notes: string | null;
  requestedBy: string;
  submittedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  rowVersion: number;
  lineCount: number;
  totalBaseQty: number;
  lines?: RequestLineDto[];
}

type RequestWithLines = {
  id: string;
  requestNo: string;
  companyId: string;
  branchId: string;
  status: string;
  priority: string;
  neededBy: Date | null;
  notes: string | null;
  requestedBy: string;
  submittedAt: Date;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  rowVersion: number;
  lines?: unknown[];
};

function mapLine(raw: unknown): RequestLineDto {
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
    requestedQty: num(line.requestedQty),
    baseQty: num(line.baseQty),
    approvedQty: line.approvedQty === null || line.approvedQty === undefined ? null : num(line.approvedQty),
    allocatedQty: line.allocatedQty === null || line.allocatedQty === undefined ? null : num(line.allocatedQty),
    fulfilledQty: line.fulfilledQty === null || line.fulfilledQty === undefined ? null : num(line.fulfilledQty),
    stockSnapshot: num(line.stockSnapshot),
    sellableSnapshot: num(line.sellableSnapshot),
    avgDailySales: num(line.avgDailySales),
    coverDays: num(line.coverDays),
    targetQty: num(line.targetQty),
    suggestedQty: num(line.suggestedQty),
    inboundSnapshot: num(line.inboundSnapshot),
    reorderLevel: line.reorderLevel === null || line.reorderLevel === undefined ? null : num(line.reorderLevel),
    maxLevel: line.maxLevel === null || line.maxLevel === undefined ? null : num(line.maxLevel),
    reasonCode: String(line.reasonCode ?? ''),
    overrideReason: (line.overrideReason as string | null) ?? null,
    lineStatus: String(line.lineStatus ?? 'pending'),
  };
}

export function mapRequest(raw: unknown, withLines: boolean): RequestDto {
  const req = raw as RequestWithLines;
  const lines = (req.lines ?? []).map(mapLine);
  return {
    id: req.id,
    requestNo: req.requestNo,
    companyId: req.companyId,
    branchId: req.branchId,
    status: req.status,
    priority: req.priority,
    neededBy: req.neededBy ? req.neededBy.toISOString().slice(0, 10) : null,
    notes: req.notes,
    requestedBy: req.requestedBy,
    submittedAt: req.submittedAt.toISOString(),
    reviewedBy: req.reviewedBy,
    reviewedAt: req.reviewedAt ? req.reviewedAt.toISOString() : null,
    reviewNote: req.reviewNote,
    rowVersion: req.rowVersion ?? 1,
    lineCount: lines.length,
    totalBaseQty: lines.reduce((sum, l) => sum + l.baseQty, 0),
    ...(withLines ? { lines } : {}),
  };
}

interface SnapshotRow extends ShortageSourceRow {
  itemId: Prisma.Decimal | string | number;
}

async function loadSnapshots(
  db: PrismaClient,
  args: { companyId: string; branchId: string; itemRowIds: number[] },
): Promise<SnapshotRow[]> {
  const policyRows: PolicyRow[] = (
    await db.replenishmentPolicy.findMany({
      where: policyWhere(args.companyId, args.branchId),
      select: POLICY_SELECT,
    })
  ).map((row) => ({ ...row, serviceLevel: Number(row.serviceLevel) }));
  const policy = resolvePolicy(policyRows);

  const asOf = utcDay(new Date());
  const days = Math.max(1, policy.salesWindowDays);
  const from = addUtcDays(asOf, -(days - 1));
  const nearExpiryCutoff = addUtcDays(asOf, Math.max(0, policy.nearExpiryDays));

  const ids = args.itemRowIds.map((id) => itemIdToDecimal(id));
  const rows = await db.$queryRaw<SnapshotRow[]>(Prisma.sql`
    SELECT
      i.[id] AS [itemId], i.[legacyId] AS [legacyId], i.[itemCode] AS [itemCode],
      i.[barcode] AS [barcode], i.[nameAr] AS [nameAr], i.[nameEn] AS [nameEn],
      i.[unit] AS [unit], i.[packSize] AS [packSize],
      i.[reorderLevel] AS [reorderLevel], i.[maximumStock] AS [maximumStock],
      ISNULL(s.[qtySold], 0) AS [qtySold], ISNULL(s.[qtyReturned], 0) AS [qtyReturned],
      ISNULL(s.[netQty], 0) AS [netQty],
      ISNULL(b.[stockQty], 0) AS [stockQty], ISNULL(b.[expiringQty], 0) AS [expiringQty],
      0 AS [inboundQty], NULL AS [openRequestId], NULL AS [openRequestNo], NULL AS [openRequestStatus]
    FROM [dbo].[items] i
    LEFT JOIN (
      SELECT ids.[itemId] AS [itemId], SUM(ids.[qtySold]) AS [qtySold],
             SUM(ids.[qtyReturned]) AS [qtyReturned], SUM(ids.[netQty]) AS [netQty]
      FROM [dbo].[item_daily_sales] ids
      WHERE ids.[companyId] = ${args.companyId} AND ids.[branchId] = ${args.branchId}
        AND ids.[salesDate] >= ${from} AND ids.[salesDate] <= ${asOf}
      GROUP BY ids.[itemId]
    ) s ON s.[itemId] = i.[id]
    LEFT JOIN (
      SELECT b.[itemId] AS [itemId], SUM(b.[qtyOnHand]) AS [stockQty],
             SUM(CASE WHEN b.[expiryDate] <= ${nearExpiryCutoff} THEN b.[qtyOnHand] ELSE 0 END) AS [expiringQty]
      FROM [dbo].[batches] b
      WHERE b.[companyId] = ${args.companyId} AND b.[branchId] = ${args.branchId} AND b.[qtyOnHand] > 0
      GROUP BY b.[itemId]
    ) b ON b.[itemId] = i.[id]
    WHERE i.[id] IN (${Prisma.join(ids)})
  `);
  return rows;
}

export interface CreateOutcome {
  duplicate: boolean;
  request: RequestDto;
}

export async function createReplenishmentRequest(
  db: PrismaClient,
  args: {
    companyId: string;
    branchId: string;
    actor: string;
    input: CreateRequestInput;
  },
): Promise<CreateOutcome> {
  const { input } = args;

  // Idempotent retry: same key returns the original request, whatever the payload now says.
  if (input.idempotencyKey) {
    const existing = await db.replenishmentRequest.findFirst({
      where: { companyId: args.companyId, idempotencyKey: input.idempotencyKey },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (existing) return { duplicate: true, request: mapRequest(existing, true) };
  }

  // Resolve every line to a live item-master row. The numeric row id from the shortage DTO wins
  // when present; otherwise the browser id (legacyId/itemCode/barcode) resolves through ids.ts.
  const resolved: Array<{ line: ReplenishmentLineInput; itemRowId: number }> = [];
  for (const line of input.lines) {
    const fromRow = line.itemRowId ? parseItemRowNumber(line.itemRowId) : undefined;
    const itemRowId = fromRow ?? (await resolveItemId(db, line.itemId));
    if (itemRowId === undefined) {
      throw badRequest(`Item ${line.itemId} does not exist in the item master.`);
    }
    resolved.push({ line, itemRowId });
  }

  const snapshots = await loadSnapshots(db, {
    companyId: args.companyId,
    branchId: args.branchId,
    itemRowIds: resolved.map((r) => r.itemRowId),
  });
  const policyRows: PolicyRow[] = (
    await db.replenishmentPolicy.findMany({
      where: policyWhere(args.companyId, args.branchId),
      select: POLICY_SELECT,
    })
  ).map((row) => ({ ...row, serviceLevel: Number(row.serviceLevel) }));
  const policy = resolvePolicy(policyRows);
  const byRowId = new Map(snapshots.map((row) => [String(row.itemId), row]));

  const prepared = resolved.map(({ line, itemRowId }, index) => {
    const snap = byRowId.get(String(itemRowId));
    if (!snap) throw badRequest(`Item ${line.itemId} does not exist in the item master.`);

    const computed = computeShortageItem(snap, policy);
    const packFactor = Math.max(1, Math.floor(Number(snap.packSize) || 1));
    const baseQty = line.requestedQty * packFactor;

    const qtySold = Math.max(0, Number(snap.qtySold ?? 0));
    const qtyReturned = Math.max(0, Number(snap.qtyReturned ?? 0));
    const netQty = Number(snap.netQty ?? 0);
    const sellableQty = computed
      ? computed.sellableQty
      : Math.max(0, Number(snap.stockQty ?? 0) - Number(snap.expiringQty ?? 0));
    const maxLevel = snap.maximumStock === null ? null : Number(snap.maximumStock);

    // Deviation / manual / over-max guards (server-enforced, see header comment).
    const isManual = !computed;
    if (isManual && !line.overrideReason) {
      throw badRequest(
        `Line ${index + 1} (${snap.nameEn || snap.nameAr}) has no sales-based suggestion; give an override reason for a manual request.`,
      );
    }
    if (computed && computed.suggestedQty > 0) {
      const deviation = Math.abs(baseQty - computed.suggestedQty) / computed.suggestedQty;
      if (deviation > DEVIATION_LIMIT && !line.overrideReason) {
        throw badRequest(
          `Line ${index + 1} (${snap.nameEn || snap.nameAr}) differs from the suggestion by more than 20%; give an override reason.`,
        );
      }
    }
    if (maxLevel !== null && maxLevel > 0 && sellableQty + baseQty > maxLevel && !line.overrideReason) {
      throw badRequest(
        `Line ${index + 1} (${snap.nameEn || snap.nameAr}) would exceed the maximum stock level; give an override reason.`,
      );
    }

    const windowDays = Math.max(1, policy.salesWindowDays);
    const avgDaily = computed ? computed.avgDaily : netQty > 0 ? netQty / windowDays : 0;

    return {
      lineNo: index + 1,
      itemId: itemIdToDecimal(itemRowId),
      browserItemId: line.itemId,
      itemNameEn: snap.nameEn,
      itemNameAr: snap.nameAr,
      orderUnit: snap.unit,
      packFactor,
      requestedQty: line.requestedQty,
      baseQty,
      stockSnapshot: Number(snap.stockQty ?? 0),
      sellableSnapshot: sellableQty,
      avgDailySales: new Prisma.Decimal(avgDaily.toFixed(4)),
      coverDays: new Prisma.Decimal(
        (computed ? (computed.coverDays ?? 0) : avgDaily > 0 ? sellableQty / avgDaily : 0).toFixed(2),
      ),
      targetQty: new Prisma.Decimal((computed ? computed.targetQty : avgDaily * Math.min(policy.coverDays + policy.safetyDays, policy.maxCoverDays)).toFixed(3)),
      suggestedQty: computed ? computed.suggestedQty : 0,
      inboundSnapshot: computed ? computed.inboundQty : 0,
      reorderLevel: snap.reorderLevel === null ? null : Number(snap.reorderLevel),
      maxLevel,
      reasonCode: computed ? computed.reasonCode : 'manual',
      overrideReason: line.overrideReason,
      lineStatus: 'pending',
      _qtySold: qtySold,
      _qtyReturned: qtyReturned,
    };
  });

  const created = await db.$transaction(async (tx) => {
    // Duplicate guard inside the transaction: no item may already be on an open request here.
    const openLines = await tx.replenishmentRequestLine.findMany({
      where: {
        itemId: { in: prepared.map((p) => p.itemId) },
        request: {
          companyId: args.companyId,
          branchId: args.branchId,
          status: { in: [...OPEN_REQUEST_STATUSES] },
        },
      },
      select: { itemId: true, request: { select: { requestNo: true } } },
    });
    if (openLines.length > 0) {
      const clash = openLines
        .map((l) => {
          const name = prepared.find((p) => String(p.itemId) === String(l.itemId));
          return `${name?.itemNameEn || name?.itemNameAr || String(l.itemId)} (already on ${l.request.requestNo})`;
        })
        .join(', ');
      throw new RequestError(409, `These items are already on an open request: ${clash}.`);
    }

    const sequence = await tx.$queryRaw<Array<{ value: number }>>(Prisma.sql`
      SELECT NEXT VALUE FOR [dbo].[replenishment_request_no_seq] AS [value]
    `);
    const requestNo = `BR-REQ-${String(Number(sequence[0].value)).padStart(6, '0')}`;

    const header = await tx.replenishmentRequest.create({
      data: {
        id: input.id,
        requestNo,
        companyId: args.companyId,
        branchId: args.branchId,
        status: 'submitted',
        priority: input.priority,
        neededBy: input.neededBy,
        notes: input.notes,
        requestedBy: args.actor,
        submittedAt: new Date(),
        idempotencyKey: input.idempotencyKey,
        lines: {
          create: prepared.map(({ _qtySold, _qtyReturned, ...line }) => line),
        },
      },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return header;
  });

  return { duplicate: false, request: mapRequest(created, true) };
}

export async function listReplenishmentRequests(
  db: PrismaClient,
  args: { companyId: string; branchId?: string; status?: string; limit?: number },
): Promise<RequestDto[]> {
  const rows = await db.replenishmentRequest.findMany({
    where: {
      companyId: args.companyId,
      ...(args.branchId ? { branchId: args.branchId } : {}),
      ...(args.status && args.status !== 'all' ? { status: args.status } : {}),
    },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
    orderBy: { submittedAt: 'desc' },
    take: Math.min(200, Math.max(1, Math.floor(args.limit ?? 100))),
  });
  return rows.map((row) => mapRequest(row, true));
}

export async function getReplenishmentRequest(
  db: PrismaClient,
  args: { companyId: string; branchId?: string; id: string },
): Promise<RequestDto | null> {
  const row = await db.replenishmentRequest.findFirst({
    where: {
      id: args.id,
      companyId: args.companyId,
      ...(args.branchId ? { branchId: args.branchId } : {}),
    },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  return row ? mapRequest(row, true) : null;
}

export async function cancelReplenishmentRequest(
  db: PrismaClient,
  args: { companyId: string; branchId: string; id: string; actor: string; isAdmin: boolean },
): Promise<{ request: RequestDto; alreadyCancelled: boolean }> {
  return db.$transaction(async (tx) => {
    const row = await tx.replenishmentRequest.findFirst({
      where: { id: args.id, companyId: args.companyId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    if (!row) throw new RequestError(404, 'Replenishment request not found.');
    if (!args.isAdmin && row.branchId !== args.branchId) {
      throw new RequestError(403, 'Only the requesting branch or an administrator can cancel this request.');
    }
    if (row.status === 'cancelled') return { request: mapRequest(row, true), alreadyCancelled: true };
    if (row.status !== 'submitted') {
      throw new RequestError(409, `Only a submitted request can be cancelled (current status: ${row.status}).`);
    }
    const updated = await tx.replenishmentRequest.update({
      where: { id: row.id },
      data: { status: 'cancelled', rowVersion: { increment: 1 } },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    void args.actor;
    return { request: mapRequest(updated, true), alreadyCancelled: false };
  });
}
