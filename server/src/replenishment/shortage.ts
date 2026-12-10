// Phase 0 replenishment: branch shortage calculation.
//
// One database round-trip reads the pre-aggregated window plus current batch balances; the
// suggestion math is pure and unit-tested. The DTO deliberately has no cost or vendor fields:
// branch users must never receive commercial data (the design's hard rule).
import { Prisma, type PrismaClient } from '@prisma/client';
import { RequestError } from '../validation/common.js';
import {
  POLICY_SELECT,
  resolvePolicy,
  type PolicyRow,
  type ReplenishmentPolicyValues,
} from './policy.js';

export type ShortageSeverity = 'out' | 'critical' | 'soon' | 'low' | 'ok';

export interface ShortageSourceRow {
  itemId: Prisma.Decimal | string | number;
  legacyId: string | null;
  itemCode: string | null;
  barcode: string;
  nameAr: string;
  nameEn: string;
  unit: string;
  packSize: number | null;
  reorderLevel: number | null;
  maximumStock: number | null;
  qtySold: number | null;
  qtyReturned: number | null;
  netQty: number | null;
  stockQty: number | null;
  expiringQty: number | null;
  inboundQty: number | null;
  openRequestId: string | null;
  openRequestNo: string | null;
  openRequestStatus: string | null;
  // Phase 4 enrichment (all optional so older callers/tests keep working):
  categoryId?: number | null;
  revenue?: number | null;
  netQty90?: number | null;
  daysActive90?: number | null;
  netQty365?: number | null;
  firstSaleDate?: Date | string | null;
  seasonalFactor?: number;
  isNewItem?: boolean;
  /** Stddev of daily net qty over the sales window (statistical safety stock). */
  sigmaDaily?: number | null;
}

export const OPEN_REQUEST_STATUSES = [
  'submitted',
  'approved',
  'partially_approved',
  'allocated',
  'fulfilled',
] as const;

export interface ShortageItemDto {
  /** Browser-facing id: legacyId when present, else itemCode, else the row id as text. */
  itemId: string;
  /** SQL row id as text, for a later join back to batches. */
  itemRowId: string;
  itemCode: string | null;
  barcode: string;
  nameAr: string;
  nameEn: string;
  orderUnit: string;
  packFactor: number;
  stockQty: number;
  expiringQty: number;
  sellableQty: number;
  qtySold: number;
  qtyReturned: number;
  netQty: number;
  avgDaily: number;
  coverDays: number | null;
  targetQty: number;
  suggestedQty: number;
  packCount: number;
  /** Base units already in an open branch request for this item (submitted/approved/...). */
  inboundQty: number;
  openRequest: { id: string; requestNo: string; status: string } | null;
  reorderLevel: number;
  maxLevel: number | null;
  severity: ShortageSeverity;
  reasonCode: string;
  // Phase 4 classification + seasonality (see computeShortageItem / computeShortage).
  abcClass: 'A' | 'B' | 'C';
  fsnClass: 'F' | 'S' | 'N';
  seasonalFactor: number;
  isNewItem: boolean;
  /** Cover horizon actually used for this item's target (FSN-differentiated, Phase 7). */
  targetCoverDays: number;
}

export interface ShortageResponse {
  generatedAt: string;
  branch: {
    id: string;
    code: string;
    nameEn: string;
    nameAr: string;
    isHq: boolean;
  };
  policy: ReplenishmentPolicyValues;
  window: { from: string; to: string; days: number };
  totals: { items: number; units: number; outOfStock: number; inSupply: number };
  truncated: boolean;
  items: ShortageItemDto[];
}

const SEVERITY_RANK: Record<ShortageSeverity, number> = {
  out: 0,
  critical: 1,
  soon: 2,
  low: 3,
  ok: 4,
};

const MAX_LIMIT = 1000;
const DEFAULT_LIMIT = 500;

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function utcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function addUtcDays(value: Date, days: number): Date {
  const next = new Date(value.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/**
 * Bounded seasonal factor (design §3.2): compares the current window's daily average with the
 * trailing-year average and clamps the ratio to [0.7, 1.3] so a forecast miss cannot create dead
 * stock. Only applied when a full year of daily history exists; otherwise 1 (no adjustment).
 */
export function computeSeasonalFactor(args: {
  windowAvgDaily: number;
  yearNetQty: number;
  daysOfHistory: number;
}): number {
  if (args.daysOfHistory < 300 || args.yearNetQty <= 0 || args.windowAvgDaily <= 0) return 1;
  const yearAvg = args.yearNetQty / 365;
  if (yearAvg <= 0) return 1;
  return Math.min(1.3, Math.max(0.7, args.windowAvgDaily / yearAvg));
}

/** FSN by selling-day frequency over the trailing 90 days. */
export function fsnClassFor(daysActive90: number | null | undefined): 'F' | 'S' | 'N' {
  const days = Math.max(0, Number(daysActive90 ?? 0));
  if (days >= 30) return 'F';
  if (days >= 5) return 'S';
  return 'N';
}

const Z_TABLE: Array<[number, number]> = [
  [0.5, 0],
  [0.8, 0.842],
  [0.9, 1.282],
  [0.95, 1.645],
  [0.975, 1.96],
  [0.99, 2.326],
  [0.995, 2.576],
];

/** Standard-normal quantile for a service level, linearly interpolated and clamped to the table. */
export function zForServiceLevel(serviceLevel: number): number {
  const level = Number.isFinite(serviceLevel) ? serviceLevel : 0.95;
  if (level <= Z_TABLE[0][0]) return Z_TABLE[0][1];
  for (let i = 1; i < Z_TABLE.length; i++) {
    const [hiLevel, hiZ] = Z_TABLE[i];
    if (level <= hiLevel) {
      const [loLevel, loZ] = Z_TABLE[i - 1];
      const t = (level - loLevel) / (hiLevel - loLevel);
      return loZ + t * (hiZ - loZ);
    }
  }
  return Z_TABLE[Z_TABLE.length - 1][1];
}

/**
 * Movement-differentiated cover (design §16 Q1 / §3.1 #5): fast movers keep the full policy
 * cover, medium movers cap at 21 days, slow movers at 7 — a flat 30 days for every item
 * over-stocks slow lines. Unknown movement data (older callers without 90-day history) is
 * treated as fast so behavior is unchanged until real selling-day data exists.
 */
export function effectiveCoverDays(
  policy: ReplenishmentPolicyValues,
  fsnClass: 'F' | 'S' | 'N',
): number {
  if (fsnClass === 'S') return Math.min(policy.coverDays, 21);
  if (fsnClass === 'N') return Math.min(policy.coverDays, 7);
  return policy.coverDays;
}

/**
 * Pure suggestion math. Returns null for items with no positive net demand in the window (slow or
 * return-heavy), and for items whose sellable stock already covers the target.
 * Slow-mover fallback (§5.1): no sales in the window but sales in 90 days -> average over 90 days.
 */
export function computeShortageItem(
  row: ShortageSourceRow,
  policy: ReplenishmentPolicyValues,
): ShortageItemDto | null {
  if (!policy.autoSuggest) return null;
  const qtySold = Math.max(0, num(row.qtySold));
  const qtyReturned = Math.max(0, num(row.qtyReturned));
  const netQty = num(row.netQty);
  const windowDays = Math.max(1, policy.salesWindowDays);
  const net90 = num(row.netQty90);
  const baseAvgDaily = netQty > 0 ? netQty / windowDays : net90 > 0 ? net90 / 90 : 0;
  const seasonalFactor = row.seasonalFactor ?? 1;
  const avgDaily = baseAvgDaily * seasonalFactor;
  if (avgDaily <= 0) return null;

  const stockQty = Math.max(0, num(row.stockQty));
  const expiringQty = Math.max(0, num(row.expiringQty));
  const sellableQty = Math.max(0, stockQty - expiringQty);
  const coverDays = sellableQty / avgDaily;

  const reorderLevel = Math.max(0, num(row.reorderLevel));
  const maxLevel = row.maximumStock === null ? null : Math.max(0, num(row.maximumStock));
  const packFactor = Math.max(1, Math.floor(num(row.packSize) || 1));

  const fsnClass: 'F' | 'S' | 'N' =
    row.daysActive90 === undefined || row.daysActive90 === null ? 'F' : fsnClassFor(row.daysActive90);
  const coverHorizon = effectiveCoverDays(policy, fsnClass);

  let targetQty: number;
  if (policy.safetyMode === 'statistical') {
    // Statistical safety (§3.1 #3): z(service) x sigma(daily demand) x sqrt(lead + 1) on top of
    // the cover-days demand, still capped by maxCoverDays of average demand.
    const sigma = Math.max(0, num(row.sigmaDaily));
    const safetyQty = zForServiceLevel(policy.serviceLevel) * sigma * Math.sqrt(Math.max(0, policy.branchLeadTimeDays) + 1);
    targetQty = Math.min(
      avgDaily * coverHorizon + safetyQty,
      avgDaily * Math.max(1, policy.maxCoverDays),
    );
  } else {
    const targetDays = Math.min(coverHorizon + policy.safetyDays, policy.maxCoverDays);
    targetQty = avgDaily * targetDays;
  }
  if (maxLevel !== null && maxLevel > 0) targetQty = Math.min(targetQty, maxLevel);
  if (reorderLevel > 0) targetQty = Math.max(targetQty, reorderLevel);

  const inboundQty = Math.max(0, num(row.inboundQty));

  let raw = targetQty - sellableQty - inboundQty;
  if (raw <= 0 && inboundQty <= 0) return null;
  // A minimum order is a floor in base units, applied before pack rounding so the suggestion stays
  // a whole number of packs (50 units of a 12-pack item becomes 60, never a broken 50).
  if (raw > 0 && policy.minOrderQty > 0) raw = Math.max(raw, policy.minOrderQty);

  let suggestedQty = raw <= 0 ? 0 : Math.ceil(raw / packFactor) * packFactor;
  // An item already on an open request is shown as "in supply", never re-suggested (design §5.1):
  // a genuinely new need becomes a supplementary request after HQ decides, not a parallel one.
  if (row.openRequestId) suggestedQty = 0;
  if (suggestedQty > 0 && policy.orderMultipleOverride && policy.orderMultipleOverride > 0) {
    const multiple = policy.orderMultipleOverride;
    suggestedQty = Math.ceil(suggestedQty / multiple) * multiple;
  }

  let severity: ShortageSeverity;
  if (sellableQty <= 0) severity = 'out';
  else if (coverDays <= 3) severity = 'critical';
  else if (coverDays < 7) severity = 'soon';
  else if (coverDays < policy.coverDays) severity = 'low';
  else severity = 'ok';

  let reasonCode: string;
  if (sellableQty <= 0) reasonCode = 'out_of_stock';
  else if (row.isNewItem) reasonCode = 'new_item';
  else if (netQty <= 0 && net90 > 0) reasonCode = 'slow_mover_90d';
  else if (reorderLevel > 0 && sellableQty < reorderLevel) reasonCode = 'below_reorder';
  else if (coverDays < 7) reasonCode = 'cover_lt_7';
  else if (coverDays < policy.coverDays) reasonCode = 'cover_lt_30';
  else reasonCode = 'safety_stock';

  const externalId =
    row.legacyId?.trim() || row.itemCode?.trim() || String(row.itemId);

  return {
    itemId: externalId,
    itemRowId: String(row.itemId),
    itemCode: row.itemCode ?? null,
    barcode: row.barcode,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    orderUnit: row.unit,
    packFactor,
    stockQty,
    expiringQty,
    sellableQty,
    qtySold,
    qtyReturned,
    netQty,
    avgDaily,
    coverDays,
    targetQty,
    suggestedQty,
    packCount: suggestedQty / packFactor,
    inboundQty,
    openRequest: row.openRequestId
      ? {
          id: row.openRequestId,
          requestNo: row.openRequestNo ?? '',
          status: row.openRequestStatus ?? 'submitted',
        }
      : null,
    reorderLevel,
    maxLevel,
    severity,
    reasonCode,
    abcClass: 'C',
    fsnClass,
    seasonalFactor,
    isNewItem: row.isNewItem ?? false,
    targetCoverDays: coverHorizon,
  };
}

export function sortShortageItems(items: ShortageItemDto[]): ShortageItemDto[] {
  return items.sort((a, b) => {
    const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (bySeverity !== 0) return bySeverity;
    const aCover = a.coverDays ?? Number.POSITIVE_INFINITY;
    const bCover = b.coverDays ?? Number.POSITIVE_INFINITY;
    if (aCover !== bCover) return aCover - bCover;
    return a.nameAr.localeCompare(b.nameAr, 'ar');
  });
}

export function computeShortage(
  rows: readonly ShortageSourceRow[],
  policy: ReplenishmentPolicyValues,
  policyForRow?: (row: ShortageSourceRow) => ReplenishmentPolicyValues,
): ShortageItemDto[] {
  const items: ShortageItemDto[] = [];
  const revenueByRowId = new Map<string, number>();
  for (const row of rows) {
    const item = computeShortageItem(row, policyForRow ? policyForRow(row) : policy);
    if (item) {
      items.push(item);
      revenueByRowId.set(item.itemRowId, Math.max(0, num(row.revenue)));
    }
  }
  // ABC by revenue share across this branch's suggested items: A to 70% cumulative, B to 95%, C
  // rest (zero-revenue items are C). Deterministic tie-break by item id for stable paging.
  const byRevenue = [...items].sort((a, b) => {
    const diff = (revenueByRowId.get(b.itemRowId) ?? 0) - (revenueByRowId.get(a.itemRowId) ?? 0);
    return diff !== 0 ? diff : a.itemRowId.localeCompare(b.itemRowId);
  });
  const totalRevenue = byRevenue.reduce((s, i) => s + (revenueByRowId.get(i.itemRowId) ?? 0), 0);
  if (totalRevenue > 0) {
    let cumulativeBefore = 0;
    for (const item of byRevenue) {
      const shareBefore = cumulativeBefore / totalRevenue;
      item.abcClass = shareBefore < 0.7 ? 'A' : shareBefore < 0.95 ? 'B' : 'C';
      cumulativeBefore += revenueByRowId.get(item.itemRowId) ?? 0;
    }
  }
  return sortShortageItems(items);
}

/** One row per sold item; the inner join keeps the scan bounded to the window, not the catalogue. */
async function loadSourceRows(
  db: PrismaClient,
  args: { companyId: string; branchId: string; from: Date; to: Date; nearExpiryCutoff: Date },
): Promise<ShortageSourceRow[]> {
  return db.$queryRaw<ShortageSourceRow[]>(Prisma.sql`
    SELECT
      i.[id]                    AS [itemId],
      i.[legacyId]              AS [legacyId],
      i.[itemCode]              AS [itemCode],
      i.[barcode]               AS [barcode],
      i.[nameAr]                AS [nameAr],
      i.[nameEn]                AS [nameEn],
      i.[unit]                  AS [unit],
      i.[packSize]              AS [packSize],
      i.[categoryId]            AS [categoryId],
      i.[reorderLevel]          AS [reorderLevel],
      i.[maximumStock]          AS [maximumStock],
      s.[qtySold]               AS [qtySold],
      s.[qtyReturned]           AS [qtyReturned],
      s.[netQty]                AS [netQty],
      s.[revenue]               AS [revenue],
      s.[sigmaDaily]            AS [sigmaDaily],
      ISNULL(a90.[netQty90], 0) AS [netQty90],
      ISNULL(a90.[daysActive90], 0) AS [daysActive90],
      ISNULL(a365.[netQty365], 0) AS [netQty365],
      a365.[firstSaleDate]      AS [firstSaleDate],
      ISNULL(b.[stockQty], 0)   AS [stockQty],
      ISNULL(b.[expiringQty], 0) AS [expiringQty],
      ISNULL(openReq.[inboundQty], 0) AS [inboundQty],
      openReq.[requestId] AS [openRequestId],
      openReq.[requestNo] AS [openRequestNo],
      openReq.[status]    AS [openRequestStatus]
    FROM [dbo].[items] i
    INNER JOIN (
      SELECT
        ids.[itemId]     AS [itemId],
        SUM(ids.[qtySold])     AS [qtySold],
        SUM(ids.[qtyReturned]) AS [qtyReturned],
        SUM(ids.[netQty])      AS [netQty],
        SUM(ids.[revenue])     AS [revenue],
        ISNULL(STDEV(ids.[netQty]), 0) AS [sigmaDaily]
      FROM [dbo].[item_daily_sales] ids
      WHERE ids.[companyId] = ${args.companyId}
        AND ids.[branchId]  = ${args.branchId}
        AND ids.[salesDate] >= ${args.from}
        AND ids.[salesDate] <= ${args.to}
      GROUP BY ids.[itemId]
    ) s ON s.[itemId] = i.[id]
    LEFT JOIN (
      SELECT ids.[itemId] AS [itemId], SUM(ids.[netQty]) AS [netQty90],
             SUM(CASE WHEN ids.[netQty] > 0 THEN 1 ELSE 0 END) AS [daysActive90]
      FROM [dbo].[item_daily_sales] ids
      WHERE ids.[companyId] = ${args.companyId}
        AND ids.[branchId]  = ${args.branchId}
        AND ids.[salesDate] > DATEADD(DAY, -90, ${args.to})
        AND ids.[salesDate] <= ${args.to}
      GROUP BY ids.[itemId]
    ) a90 ON a90.[itemId] = i.[id]
    LEFT JOIN (
      SELECT ids.[itemId] AS [itemId], SUM(ids.[netQty]) AS [netQty365], MIN(ids.[salesDate]) AS [firstSaleDate]
      FROM [dbo].[item_daily_sales] ids
      WHERE ids.[companyId] = ${args.companyId}
        AND ids.[branchId]  = ${args.branchId}
        AND ids.[salesDate] > DATEADD(DAY, -365, ${args.to})
        AND ids.[salesDate] <= ${args.to}
      GROUP BY ids.[itemId]
    ) a365 ON a365.[itemId] = i.[id]
    LEFT JOIN (
      SELECT
        b.[itemId] AS [itemId],
        SUM(b.[qtyOnHand]) AS [stockQty],
        SUM(CASE WHEN b.[expiryDate] <= ${args.nearExpiryCutoff} THEN b.[qtyOnHand] ELSE 0 END) AS [expiringQty]
      FROM [dbo].[batches] b
      WHERE b.[companyId] = ${args.companyId}
        AND b.[branchId]  = ${args.branchId}
        AND b.[qtyOnHand] > 0
      GROUP BY b.[itemId]
    ) b ON b.[itemId] = i.[id]
    LEFT JOIN (
      SELECT ranked.[itemId], ranked.[requestId], ranked.[requestNo], ranked.[status], ranked.[inboundQty]
      FROM (
        SELECT
          rl.[itemId] AS [itemId],
          r.[id] AS [requestId],
          r.[requestNo] AS [requestNo],
          r.[status] AS [status],
          SUM(CASE
            WHEN (COALESCE(rl.[approvedQty], rl.[requestedQty]) - COALESCE(rl.[fulfilledQty], 0)) > 0
            THEN (COALESCE(rl.[approvedQty], rl.[requestedQty]) - COALESCE(rl.[fulfilledQty], 0)) * rl.[packFactor]
            ELSE 0 END) AS [inboundQty],
          ROW_NUMBER() OVER (PARTITION BY rl.[itemId] ORDER BY r.[submittedAt] DESC) AS [rn]
        FROM [dbo].[replenishment_request_lines] rl
        INNER JOIN [dbo].[replenishment_requests] r ON r.[id] = rl.[requestId]
        WHERE r.[companyId] = ${args.companyId}
          AND r.[branchId]  = ${args.branchId}
          AND r.[status] IN ('submitted','approved','partially_approved','allocated','fulfilled')
        GROUP BY rl.[itemId], r.[id], r.[requestNo], r.[status], r.[submittedAt]
      ) ranked
      WHERE ranked.[rn] = 1
    ) openReq ON openReq.[itemId] = i.[id]
    WHERE i.[isActive] = 1
  `);
}

export interface BranchShortageOptions {
  companyId: string;
  branchId: string;
  asOf?: Date;
  limit?: number;
}

/**
 * Loads one branch's shortage. The branch must belong to the verified company; the route never
 * accepts a company id from the browser. Returns null when the branch is unknown/inactive.
 */
export async function getBranchShortage(
  db: PrismaClient,
  opts: BranchShortageOptions,
): Promise<ShortageResponse | null> {
  const branch = await db.branch.findFirst({
    where: { id: opts.branchId, companyId: opts.companyId, isActive: true },
    select: { id: true, code: true, nameEn: true, nameAr: true, isHq: true },
  });
  if (!branch) return null;

  // One policies read for the whole company (admin-managed rows are few): the base company/branch
  // rows resolve the window policy now, item/category rows resolve per item after rows load —
  // a second round-trip for scoped rows was pure overhead on every shortage call.
  const allPolicyRows: PolicyRow[] = (
    await db.replenishmentPolicy.findMany({
      where: { companyId: opts.companyId },
      select: POLICY_SELECT,
      take: 2000,
    })
  ).map((row) => ({ ...row, serviceLevel: Number(row.serviceLevel) }));
  const policyRows = allPolicyRows.filter(
    (r) =>
      r.scopeType === 'company' ||
      (r.scopeType === 'branch' && r.scopeId === opts.branchId),
  );
  const policy = resolvePolicy(policyRows);

  const asOf = utcDay(opts.asOf ?? new Date());
  const days = Math.max(1, policy.salesWindowDays);
  const from = addUtcDays(asOf, -(days - 1));
  const nearExpiryCutoff = addUtcDays(asOf, Math.max(0, policy.nearExpiryDays));

  const rows = await loadSourceRows(db, {
    companyId: opts.companyId,
    branchId: opts.branchId,
    from,
    to: asOf,
    nearExpiryCutoff,
  });

  // Phase 4 enrichment: bounded seasonal factor (needs >=300 days of history) and new-item flag
  // (first sale in the trailing year is <14 days old), then per-item/category policy resolution.
  const enriched = rows.map((row) => {
    const firstSale = row.firstSaleDate ? new Date(row.firstSaleDate) : null;
    const daysOfHistory =
      firstSale && !Number.isNaN(firstSale.getTime())
        ? Math.floor((asOf.getTime() - utcDay(firstSale).getTime()) / 86_400_000)
        : 0;
    const windowAvg = num(row.netQty) > 0 ? num(row.netQty) / days : 0;
    return {
      ...row,
      seasonalFactor: computeSeasonalFactor({
        windowAvgDaily: windowAvg,
        yearNetQty: num(row.netQty365),
        daysOfHistory,
      }),
      isNewItem: daysOfHistory >= 0 && daysOfHistory < 14 && num(row.netQty365) > 0,
    };
  });

  const itemIds = [...new Set(enriched.map((r) => String(r.itemId)))];
  const categoryIds = [
    ...new Set(enriched.map((r) => (r.categoryId === null || r.categoryId === undefined ? '' : String(r.categoryId))).filter(Boolean)),
  ];
  const scopedRows: PolicyRow[] = allPolicyRows.filter((r) => {
    if (r.scopeType === 'item') return itemIds.includes(String(r.scopeId));
    if (r.scopeType === 'category') return categoryIds.includes(String(r.scopeId));
    return false;
  });
  const scopedByKey = new Map(
    scopedRows
      .filter((r) => r.scopeType === 'item' || r.scopeType === 'category')
      .map((r) => [`${r.scopeType}:${r.scopeId}`, r]),
  );
  const policyForRow = (row: ShortageSourceRow): ReplenishmentPolicyValues => {
    const extras: PolicyRow[] = [];
    if (row.categoryId !== null && row.categoryId !== undefined) {
      const category = scopedByKey.get(`category:${String(row.categoryId)}`);
      if (category) extras.push(category);
    }
    const itemPolicy = scopedByKey.get(`item:${String(row.itemId)}`);
    if (itemPolicy) extras.push(itemPolicy);
    return extras.length ? resolvePolicy([...policyRows, ...extras]) : policy;
  };

  const all = computeShortage(enriched, policy, policyForRow);
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(opts.limit ?? DEFAULT_LIMIT)));
  const items = all.slice(0, limit);

  return {
    generatedAt: new Date().toISOString(),
    branch,
    policy,
    window: { from: isoDay(from), to: isoDay(asOf), days },
    totals: {
      items: all.filter((item) => item.suggestedQty > 0).length,
      units: all.reduce((sum, item) => sum + item.suggestedQty, 0),
      outOfStock: all.filter((item) => item.severity === 'out' && item.suggestedQty > 0).length,
      inSupply: all.filter((item) => item.openRequest !== null).length,
    },
    truncated: all.length > items.length,
    items,
  };
}

/** Branch scoping: a cashier is pinned to their terminal branch; only an admin may ask for another. */
export function resolveShortageBranch(
  tenant: { companyId: string; branchId: string },
  isAdmin: boolean,
  requested: unknown,
): string {
  const asked = typeof requested === 'string' ? requested.trim() : '';
  if (!isAdmin) {
    if (asked && asked !== tenant.branchId) {
      throw new RequestError(403, 'Only an administrator may view another branch.');
    }
    return tenant.branchId;
  }
  return asked || tenant.branchId;
}
