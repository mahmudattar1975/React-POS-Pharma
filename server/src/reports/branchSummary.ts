import { Prisma, type PrismaClient } from '@prisma/client';
import { RequestError, badRequest, date, round2 } from '../validation/common.js';
import type { TenantContext } from '../tenant.js';

// Phase 5.3 (Governance §14): the head-office branch report, computed centrally from SQL instead
// of asking each terminal's browser. Aggregation happens in the database (groupBy + one raw SQL
// aggregate for stock value), never by loading rows into memory - the report covers a whole year
// across every branch, so row-level reads would be wasteful and unbounded.
//
// Scope rule: a cashier may only ever see their own branch; an admin may see all branches or one
// named branch. The company always comes from the verified tenant, never from the query string.

const MAX_RANGE_DAYS = 366;

export interface BranchSummaryRange {
  from: Date;
  to: Date;
  /** Exclusive upper bound: the whole `to` day is included. */
  toExclusive: Date;
  fromText: string;
  toText: string;
}

export interface BranchSummaryMoneyTotals {
  documents: number;
  gross: number;
  vat: number;
  discount: number;
}

export interface BranchSummaryBranch {
  branchId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
  sales: BranchSummaryMoneyTotals;
  returns: { documents: number; refund: number };
  purchases: { documents: number; net: number; vat: number; gross: number };
  purchaseReturns: { documents: number; net: number; vat: number; gross: number };
  receiving: { events: number; qty: number };
  inventory: { qtyOnHand: number; stockValue: number };
}

export interface BranchSummary {
  from: string;
  to: string;
  companyId: string;
  branchId: string | null;
  allBranches: boolean;
  branches: BranchSummaryBranch[];
  totals: Omit<BranchSummaryBranch, 'branchId' | 'code' | 'nameEn' | 'nameAr' | 'isActive'>;
}

export interface BranchSummaryOptions {
  companyId: string;
  /** `null` means every branch in the company; a list restricts to those branch ids. */
  branchIds: string[] | null;
  range: BranchSummaryRange;
}

function dayText(value: Date): string {
  return value.toISOString().slice(0, 10);
}

// Dates arrive from a query string as `YYYY-MM-DD`; treat the whole `to` day as included so the
// caller does not have to send 23:59:59.999 and lose the last second of the day.
export function parseReportRange(fromRaw: unknown, toRaw: unknown): BranchSummaryRange {
  const from = date(fromRaw, 'from');
  const to = date(toRaw, 'to');
  if (to.getTime() < from.getTime()) throw badRequest('`to` must be on or after `from`.');
  const toExclusive = new Date(to.getTime());
  toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
  const days = Math.round((toExclusive.getTime() - from.getTime()) / 86_400_000);
  if (days > MAX_RANGE_DAYS) throw badRequest(`Date range must be at most ${MAX_RANGE_DAYS} days.`);
  return { from, to, toExclusive, fromText: dayText(from), toText: dayText(to) };
}

// A cashier is pinned to their terminal branch even if they try to pass another one. An admin may
// request a single branch or omit it to see the whole company. No branch existence check is needed:
// the queries are company-scoped, so a foreign or unknown id simply yields no rows.
export function resolveBranchScope(
  tenant: TenantContext,
  isAdmin: boolean,
  requested: unknown,
): string[] | null {
  const branchId = typeof requested === 'string' ? requested.trim() : '';
  if (!isAdmin) {
    if (branchId && branchId !== tenant.branchId) {
      throw new RequestError(403, 'Only an administrator may report on another branch.');
    }
    return [tenant.branchId];
  }
  if (branchId) return [branchId];
  return null;
}

function num(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function emptyBranch(branchId: string): BranchSummaryBranch {
  return {
    branchId,
    code: branchId.toUpperCase().slice(0, 8),
    nameEn: branchId,
    nameAr: branchId,
    isActive: false,
    sales: { documents: 0, gross: 0, vat: 0, discount: 0 },
    returns: { documents: 0, refund: 0 },
    purchases: { documents: 0, net: 0, vat: 0, gross: 0 },
    purchaseReturns: { documents: 0, net: 0, vat: 0, gross: 0 },
    receiving: { events: 0, qty: 0 },
    inventory: { qtyOnHand: 0, stockValue: 0 },
  };
}

type SummaryRow = Record<string, unknown> & {
  branchId: string;
  isReturn?: boolean;
  kind?: string;
  _count?: { _all?: number };
  _sum?: Record<string, unknown>;
};

export async function buildBranchSummary(
  db: PrismaClient,
  options: BranchSummaryOptions,
): Promise<BranchSummary> {
  const { companyId, branchIds, range } = options;
  const branchFilter = branchIds ? { branchId: { in: branchIds } } : {};
  const dateFilter = { gte: range.from, lt: range.toExclusive };

  const inventoryBranchClause = branchIds
    ? Prisma.sql`AND [branchId] IN (${Prisma.join(branchIds)})`
    : Prisma.empty;

  const [salesRows, returnRows, purchaseRows, receivingRows, inventoryRows, branchRows] =
    await Promise.all([
      db.sale.groupBy({
        by: ['branchId'],
        where: { companyId, date: dateFilter, ...branchFilter },
        _count: { _all: true },
        _sum: { totalInclVat: true, totalVatAmount: true, totalDiscount: true },
      }),
      db.returnRecord.groupBy({
        by: ['branchId'],
        where: { companyId, date: dateFilter, ...branchFilter },
        _count: { _all: true },
        _sum: { totalRefund: true },
      }),
      db.purchaseInvoiceMirror.groupBy({
        by: ['branchId', 'isReturn'],
        where: { companyId, date: dateFilter, ...branchFilter },
        _count: { _all: true },
        _sum: { totalInclVat: true, totalVatAmount: true, netExclVat: true },
      }),
      db.receivingBackupEvent.groupBy({
        by: ['branchId', 'kind'],
        where: { companyId, createdAt: dateFilter, ...branchFilter },
        _count: { _all: true },
        _sum: { qty: true },
      }),
      db.$queryRaw<SummaryRow[]>(Prisma.sql`
        SELECT
          [branchId] AS [branchId],
          SUM([qtyOnHand]) AS [qtyOnHand],
          SUM([qtyOnHand] * [costPrice]) AS [stockValue]
        FROM [batches]
        WHERE [companyId] = ${companyId} ${inventoryBranchClause}
        GROUP BY [branchId]
      `),
      db.branch.findMany({
        where: { companyId, ...(branchIds ? { id: { in: branchIds } } : {}) },
        select: { id: true, code: true, nameEn: true, nameAr: true, isActive: true },
        orderBy: { code: 'asc' },
      }),
    ]);

  const branches = new Map<string, BranchSummaryBranch>();
  const inScope = (branchId: string): boolean => !branchIds || branchIds.includes(branchId);
  const ensure = (branchId: string): BranchSummaryBranch => {
    let row = branches.get(branchId);
    if (!row) {
      row = emptyBranch(branchId);
      branches.set(branchId, row);
    }
    return row;
  };

  for (const master of branchRows) {
    if (!inScope(master.id)) continue;
    const row = ensure(master.id);
    row.code = master.code;
    row.nameEn = master.nameEn;
    row.nameAr = master.nameAr;
    row.isActive = master.isActive;
  }

  for (const raw of salesRows as SummaryRow[]) {
    if (!inScope(raw.branchId)) continue;
    const sum = raw._sum ?? {};
    ensure(raw.branchId).sales = {
      documents: raw._count?._all ?? 0,
      gross: round2(num(sum.totalInclVat)),
      vat: round2(num(sum.totalVatAmount)),
      discount: round2(num(sum.totalDiscount)),
    };
  }

  for (const raw of returnRows as SummaryRow[]) {
    if (!inScope(raw.branchId)) continue;
    ensure(raw.branchId).returns = {
      documents: raw._count?._all ?? 0,
      refund: round2(num(raw._sum?.totalRefund)),
    };
  }

  for (const raw of purchaseRows as SummaryRow[]) {
    if (!inScope(raw.branchId)) continue;
    const row = ensure(raw.branchId);
    const bucket = raw.isReturn ? row.purchaseReturns : row.purchases;
    bucket.documents = raw._count?._all ?? 0;
    bucket.net = round2(num(raw._sum?.netExclVat));
    bucket.vat = round2(num(raw._sum?.totalVatAmount));
    bucket.gross = round2(num(raw._sum?.totalInclVat));
  }

  for (const raw of receivingRows as SummaryRow[]) {
    // Reversals reduce stock; only deliveries count as receiving volume.
    if (raw.kind !== 'receive' || !inScope(raw.branchId)) continue;
    ensure(raw.branchId).receiving = {
      events: raw._count?._all ?? 0,
      qty: num(raw._sum?.qty),
    };
  }

  for (const raw of inventoryRows) {
    if (!inScope(raw.branchId)) continue;
    ensure(raw.branchId).inventory = {
      qtyOnHand: num(raw.qtyOnHand),
      stockValue: round2(num(raw.stockValue)),
    };
  }

  const ordered = [...branches.values()].sort(
    (a, b) => a.code.localeCompare(b.code) || a.branchId.localeCompare(b.branchId),
  );

  const totals: BranchSummary['totals'] = {
    sales: { documents: 0, gross: 0, vat: 0, discount: 0 },
    returns: { documents: 0, refund: 0 },
    purchases: { documents: 0, net: 0, vat: 0, gross: 0 },
    purchaseReturns: { documents: 0, net: 0, vat: 0, gross: 0 },
    receiving: { events: 0, qty: 0 },
    inventory: { qtyOnHand: 0, stockValue: 0 },
  };

  for (const row of ordered) {
    totals.sales.documents += row.sales.documents;
    totals.sales.gross += row.sales.gross;
    totals.sales.vat += row.sales.vat;
    totals.sales.discount += row.sales.discount;
    totals.returns.documents += row.returns.documents;
    totals.returns.refund += row.returns.refund;
    totals.purchases.documents += row.purchases.documents;
    totals.purchases.net += row.purchases.net;
    totals.purchases.vat += row.purchases.vat;
    totals.purchases.gross += row.purchases.gross;
    totals.purchaseReturns.documents += row.purchaseReturns.documents;
    totals.purchaseReturns.net += row.purchaseReturns.net;
    totals.purchaseReturns.vat += row.purchaseReturns.vat;
    totals.purchaseReturns.gross += row.purchaseReturns.gross;
    totals.receiving.events += row.receiving.events;
    totals.receiving.qty += row.receiving.qty;
    totals.inventory.qtyOnHand += row.inventory.qtyOnHand;
    totals.inventory.stockValue += row.inventory.stockValue;
  }
  totals.sales.gross = round2(totals.sales.gross);
  totals.sales.vat = round2(totals.sales.vat);
  totals.sales.discount = round2(totals.sales.discount);
  totals.returns.refund = round2(totals.returns.refund);
  totals.purchases.net = round2(totals.purchases.net);
  totals.purchases.vat = round2(totals.purchases.vat);
  totals.purchases.gross = round2(totals.purchases.gross);
  totals.purchaseReturns.net = round2(totals.purchaseReturns.net);
  totals.purchaseReturns.vat = round2(totals.purchaseReturns.vat);
  totals.purchaseReturns.gross = round2(totals.purchaseReturns.gross);
  totals.inventory.stockValue = round2(totals.inventory.stockValue);

  return {
    from: range.fromText,
    to: range.toText,
    companyId,
    branchId: branchIds && branchIds.length === 1 ? branchIds[0] : null,
    allBranches: branchIds === null,
    branches: ordered,
    totals,
  };
}
