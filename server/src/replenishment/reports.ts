// Phase 4 replenishment: HQ reports (design §8.7 / §10) — fill rate, cycle time, stockouts.
// All aggregates are computed from the request/transfer/PO ledgers in SQL-friendly grouped
// queries (no per-request N+1, no loading sale lines); percentile math runs over the bounded
// received-request set in memory. Administrator-only at the route.
import { Prisma, type PrismaClient } from '@prisma/client';

const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10_000) / 10_000;

export interface FillRateRow {
  branchId: string;
  requestedBaseQty: number;
  approvedBaseQty: number;
  fulfilledBaseQty: number;
  approvalRate: number | null;
  fillRate: number | null;
}

export async function buildFillRate(db: PrismaClient, companyId: string): Promise<{
  rows: FillRateRow[];
  totals: Omit<FillRateRow, 'branchId'>;
}> {
  // One bounded pass over decided request lines (indexed by request status), plus fulfilled sums
  // from approved transfers grouped by request line — no per-line queries.
  const withIds = await db.replenishmentRequestLine.findMany({
    where: {
      request: {
        companyId,
        status: { in: ['approved', 'partially_approved', 'allocated', 'fulfilled', 'received'] },
      },
    },
    select: {
      id: true,
      requestedQty: true,
      approvedQty: true,
      packFactor: true,
      request: { select: { branchId: true } },
    },
    take: 5000,
  });
  const fulfilledGroups = await db.stockTransferLine.groupBy({
    by: ['sourceRequestLineId'],
    where: {
      sourceRequestLineId: { not: null },
      transfer: { companyId, status: 'approved' },
    },
    _sum: { qty: true },
  });
  const fulfilledByLine = new Map(
    fulfilledGroups.map((g) => [String(g.sourceRequestLineId), g._sum.qty ?? 0]),
  );

  const totals: FillRateRow = { branchId: 'all', requestedBaseQty: 0, approvedBaseQty: 0, fulfilledBaseQty: 0, approvalRate: null, fillRate: null };
  const perBranch = new Map<string, FillRateRow>();
  const blank = (branchId: string): FillRateRow => ({
    branchId,
    requestedBaseQty: 0,
    approvedBaseQty: 0,
    fulfilledBaseQty: 0,
    approvalRate: null,
    fillRate: null,
  });
  for (const line of withIds) {
    const branchId = line.request.branchId;
    const row = perBranch.get(branchId) ?? blank(branchId);
    const requestedBase = line.requestedQty * line.packFactor;
    const approvedBase = (line.approvedQty ?? 0) * line.packFactor;
    const fulfilledBase = fulfilledByLine.get(line.id) ?? 0;
    row.requestedBaseQty += requestedBase;
    row.approvedBaseQty += approvedBase;
    row.fulfilledBaseQty += fulfilledBase;
    totals.requestedBaseQty += requestedBase;
    totals.approvedBaseQty += approvedBase;
    totals.fulfilledBaseQty += fulfilledBase;
    perBranch.set(branchId, row);
  }
  const finish = (row: FillRateRow) => {
    row.approvalRate = row.requestedBaseQty > 0 ? round4(row.approvedBaseQty / row.requestedBaseQty) : null;
    row.fillRate = row.approvedBaseQty > 0 ? round4(row.fulfilledBaseQty / row.approvedBaseQty) : null;
  };
  for (const row of perBranch.values()) finish(row);
  finish(totals);
  return { rows: [...perBranch.values()].sort((a, b) => a.branchId.localeCompare(b.branchId)), totals };
}

function percentile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 10) / 10;
}

function stats(values: number[]): { count: number; avgHours: number | null; p50Hours: number | null; p95Hours: number | null } {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    avgHours: sorted.length ? Math.round((sorted.reduce((s, v) => s + v, 0) / sorted.length) * 10) / 10 : null,
    p50Hours: percentile(sorted, 50),
    p95Hours: percentile(sorted, 95),
  };
}

export async function buildCycleTime(db: PrismaClient, companyId: string) {
  const rows = await db.replenishmentRequest.findMany({
    where: { companyId, status: 'received' },
    select: { submittedAt: true, reviewedAt: true, updatedAt: true },
    take: 1000,
  });
  const reviewHours = rows
    .filter((r) => r.reviewedAt)
    .map((r) => (r.reviewedAt!.getTime() - r.submittedAt.getTime()) / 3_600_000);
  const totalHours = rows.map((r) => (r.updatedAt.getTime() - r.submittedAt.getTime()) / 3_600_000);
  return {
    receivedRequests: rows.length,
    submitToReview: stats(reviewHours),
    submitToReceive: stats(totalHours),
  };
}

export interface VendorOtifRow {
  vendorId: string;
  vendorNo: string | null;
  vendorNameEn: string;
  totalReceived: number;
  datedReceived: number;
  onTime: number;
  otifRate: number | null;
  avgDaysLate: number | null;
}

export async function buildVendorOtif(
  db: PrismaClient,
  companyId: string,
): Promise<{ rows: VendorOtifRow[]; totals: Omit<VendorOtifRow, 'vendorId' | 'vendorNo' | 'vendorNameEn'> }> {
  const orders = await db.purchaseOrder.findMany({
    where: { companyId, status: { in: ['received', 'partially_received'] } },
    select: { vendorId: true, vendorNo: true, vendorNameEn: true, expectedDate: true, updatedAt: true },
    take: 2000,
  });
  const byVendor = new Map<string, VendorOtifRow & { lateDaysSum: number }>();
  const blank = (po: (typeof orders)[number]): VendorOtifRow & { lateDaysSum: number } => ({
    vendorId: po.vendorId,
    vendorNo: po.vendorNo,
    vendorNameEn: po.vendorNameEn,
    totalReceived: 0,
    datedReceived: 0,
    onTime: 0,
    otifRate: null,
    avgDaysLate: null,
    lateDaysSum: 0,
  });
  for (const po of orders) {
    const row = byVendor.get(po.vendorId) ?? blank(po);
    row.totalReceived += 1;
    if (po.expectedDate) {
      row.datedReceived += 1;
      if (po.updatedAt.getTime() <= po.expectedDate.getTime()) row.onTime += 1;
      else row.lateDaysSum += (po.updatedAt.getTime() - po.expectedDate.getTime()) / 86_400_000;
    }
    byVendor.set(po.vendorId, row);
  }
  const finish = (row: VendorOtifRow & { lateDaysSum: number }) => {
    row.otifRate = row.datedReceived > 0 ? round4(row.onTime / row.datedReceived) : null;
    const lateCount = row.datedReceived - row.onTime;
    row.avgDaysLate = lateCount > 0 ? Math.round((row.lateDaysSum / lateCount) * 10) / 10 : null;
  };
  const rows = [...byVendor.values()];
  for (const row of rows) finish(row);
  rows.sort((a, b) => a.vendorNameEn.localeCompare(b.vendorNameEn));

  const totalsAcc = blank(orders[0] ?? ({ vendorId: '', vendorNo: null, vendorNameEn: '' } as never));
  for (const row of byVendor.values()) {
    totalsAcc.totalReceived += row.totalReceived;
    totalsAcc.datedReceived += row.datedReceived;
    totalsAcc.onTime += row.onTime;
    totalsAcc.lateDaysSum += row.lateDaysSum;
  }
  finish(totalsAcc);
  const { vendorId: _v, vendorNo: _n, vendorNameEn: _e, lateDaysSum: _l, ...totals } = totalsAcc;
  return { rows, totals };
}

export interface SuggestionAccuracyRow {
  branchId: string;
  lines: number;
  accepted: number;
  edited: number;
  accuracyRate: number | null;
}

export async function buildSuggestionAccuracy(
  db: PrismaClient,
  companyId: string,
): Promise<{ rows: SuggestionAccuracyRow[]; totals: Omit<SuggestionAccuracyRow, 'branchId'> }> {
  const lines = await db.replenishmentRequestLine.findMany({
    where: {
      request: {
        companyId,
        status: { in: ['approved', 'partially_approved', 'allocated', 'fulfilled', 'received', 'rejected'] },
      },
      suggestedQty: { gt: 0 },
    },
    select: {
      requestedQty: true,
      packFactor: true,
      suggestedQty: true,
      overrideReason: true,
      request: { select: { branchId: true } },
    },
    take: 5000,
  });
  const blank = (branchId: string): SuggestionAccuracyRow => ({
    branchId, lines: 0, accepted: 0, edited: 0, accuracyRate: null,
  });
  const perBranch = new Map<string, SuggestionAccuracyRow>();
  const totals = blank('all');
  for (const line of lines) {
    const requestedBase = line.requestedQty * line.packFactor;
    const accepted = !line.overrideReason && requestedBase === line.suggestedQty;
    for (const row of [perBranch.get(line.request.branchId) ?? blank(line.request.branchId), totals]) {
      row.lines += 1;
      if (accepted) row.accepted += 1;
      else row.edited += 1;
      if (row.branchId !== 'all') perBranch.set(row.branchId, row);
    }
  }
  for (const row of [...perBranch.values(), totals]) {
    row.accuracyRate = row.lines > 0 ? round4(row.accepted / row.lines) : null;
  }
  const { branchId: _b, ...totalsOut } = totals;
  return { rows: [...perBranch.values()].sort((a, b) => a.branchId.localeCompare(b.branchId)), totals: totalsOut };
}

export interface StockoutRow {
  branchId: string;
  itemRowId: string;
  itemId: string;
  barcode: string;
  nameAr: string;
  nameEn: string;
  netQty90: number;
  avgDaily90: number;
  lastSaleDate: string | null;
  sellableQty: number;
}

export async function buildStockouts(
  db: PrismaClient,
  args: { companyId: string; branchId?: string },
): Promise<{ rows: StockoutRow[] }> {
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT
      s.[branchId] AS [branchId],
      i.[id] AS [itemRowId],
      ISNULL(i.[legacyId], ISNULL(i.[itemCode], CAST(i.[id] AS NVARCHAR(20)))) AS [itemId],
      i.[barcode] AS [barcode],
      i.[nameAr] AS [nameAr],
      i.[nameEn] AS [nameEn],
      s.[netQty90] AS [netQty90],
      s.[lastSaleDate] AS [lastSaleDate],
      ISNULL(b.[sellableQty], 0) AS [sellableQty]
    FROM [dbo].[items] i
    INNER JOIN (
      SELECT ids.[branchId] AS [branchId], ids.[itemId] AS [itemId],
             SUM(ids.[netQty]) AS [netQty90], MAX(ids.[salesDate]) AS [lastSaleDate]
      FROM [dbo].[item_daily_sales] ids
      WHERE ids.[companyId] = ${args.companyId}
        ${args.branchId ? Prisma.sql`AND ids.[branchId] = ${args.branchId}` : Prisma.empty}
        AND ids.[salesDate] > DATEADD(DAY, -90, CAST(GETUTCDATE() AS DATE))
        AND ids.[salesDate] <= CAST(GETUTCDATE() AS DATE)
      GROUP BY ids.[branchId], ids.[itemId]
      HAVING SUM(ids.[netQty]) > 0
    ) s ON s.[itemId] = i.[id]
    LEFT JOIN (
      SELECT b.[branchId] AS [branchId], b.[itemId] AS [itemId], SUM(b.[qtyOnHand]) AS [sellableQty]
      FROM [dbo].[batches] b
      WHERE b.[companyId] = ${args.companyId} AND b.[qtyOnHand] > 0 AND b.[expiryDate] > GETUTCDATE()
      GROUP BY b.[branchId], b.[itemId]
    ) b ON b.[itemId] = i.[id] AND b.[branchId] = s.[branchId]
    WHERE i.[isActive] = 1 AND ISNULL(b.[sellableQty], 0) = 0
    ORDER BY s.[netQty90] DESC
    OFFSET 0 ROWS FETCH NEXT 100 ROWS ONLY
  `);
  return {
    rows: rows.map((row) => {
      const netQty90 = Number(row.netQty90 ?? 0);
      return {
        branchId: String(row.branchId ?? ''),
        itemRowId: String(row.itemRowId ?? ''),
        itemId: String(row.itemId ?? ''),
        barcode: String(row.barcode ?? ''),
        nameAr: String(row.nameAr ?? ''),
        nameEn: String(row.nameEn ?? ''),
        netQty90,
        avgDaily90: Math.round((netQty90 / 90) * 100) / 100,
        lastSaleDate: row.lastSaleDate ? new Date(row.lastSaleDate as Date).toISOString().slice(0, 10) : null,
        sellableQty: Number(row.sellableQty ?? 0),
      };
    }),
  };
}
