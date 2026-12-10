// Phase 0 replenishment: idempotent daily-sales rebuild.
//
// The aggregate table is rebuilt by deleting the requested day range and inserting from sales and
// returns in one transaction. Never "add a delta": a replayed job, a late return or a corrected
// invoice would then double-count. The window is capped so an accidental year-long run cannot lock
// the tables for minutes.
import { Prisma, type PrismaClient } from '@prisma/client';
import { RequestError } from '../validation/common.js';

const MAX_REBUILD_DAYS = 366;

export interface RebuildRange {
  companyId: string;
  branchId: string;
  from: Date;
  /** Exclusive: the whole `to` day is included when the caller passes the next midnight. */
  toExclusive: Date;
}

export interface RebuildResult {
  deleted: number;
  inserted: number;
}

export function assertRebuildRange(range: RebuildRange): void {
  if (!(range.from instanceof Date) || Number.isNaN(range.from.getTime())) {
    throw new RequestError(400, '`from` must be a valid date.');
  }
  if (!(range.toExclusive instanceof Date) || Number.isNaN(range.toExclusive.getTime())) {
    throw new RequestError(400, '`toExclusive` must be a valid date.');
  }
  if (range.toExclusive.getTime() <= range.from.getTime()) {
    throw new RequestError(400, '`toExclusive` must be after `from`.');
  }
  const days = Math.ceil((range.toExclusive.getTime() - range.from.getTime()) / 86_400_000);
  if (days > MAX_REBUILD_DAYS) {
    throw new RequestError(400, `A rebuild may cover at most ${MAX_REBUILD_DAYS} days.`);
  }
}

/** Inclusive window ending on `asOf` (UTC day), e.g. days=3 -> [asOf-2, asOf+1). */
export function recentWindow(asOf: Date, days: number): { from: Date; toExclusive: Date } {
  const end = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()),
  );
  const from = new Date(end.getTime());
  from.setUTCDate(from.getUTCDate() - Math.max(1, Math.floor(days)) + 1);
  const toExclusive = new Date(end.getTime());
  toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
  return { from, toExclusive };
}

export async function rebuildItemDailySales(
  db: PrismaClient,
  range: RebuildRange,
): Promise<RebuildResult> {
  assertRebuildRange(range);

  const remove = Prisma.sql`
    DELETE FROM [dbo].[item_daily_sales]
    WHERE [companyId] = ${range.companyId}
      AND [branchId]  = ${range.branchId}
      AND [salesDate] >= ${range.from}
      AND [salesDate] <  ${range.toExclusive}
  `;

  const insert = Prisma.sql`
    ;WITH sold AS (
      SELECT
        sl.[itemId] AS [itemId],
        CAST(s.[date] AS DATE) AS [salesDate],
        SUM(sl.[qty]) AS [qtySold],
        SUM(CAST(sl.[netExclVat] AS DECIMAL(14,3))) AS [revenue],
        COUNT(DISTINCT s.[id]) AS [invoiceCount]
      FROM [dbo].[sale_lines] sl
      INNER JOIN [dbo].[sales] s ON s.[id] = sl.[saleId]
      WHERE s.[companyId] = ${range.companyId}
        AND s.[branchId]  = ${range.branchId}
        AND s.[date] >= ${range.from}
        AND s.[date] <  ${range.toExclusive}
      GROUP BY sl.[itemId], CAST(s.[date] AS DATE)
    ),
    returned AS (
      SELECT
        sl.[itemId] AS [itemId],
        CAST(r.[date] AS DATE) AS [salesDate],
        SUM(rl.[qty]) AS [qtyReturned]
      FROM [dbo].[return_lines] rl
      INNER JOIN [dbo].[return_records] r ON r.[id] = rl.[returnRecordId]
      INNER JOIN [dbo].[sale_lines] sl ON sl.[id] = rl.[saleLineId]
      WHERE r.[companyId] = ${range.companyId}
        AND r.[branchId]  = ${range.branchId}
        AND r.[date] >= ${range.from}
        AND r.[date] <  ${range.toExclusive}
      GROUP BY sl.[itemId], CAST(r.[date] AS DATE)
    )
    INSERT INTO [dbo].[item_daily_sales]
      ([companyId], [branchId], [itemId], [salesDate],
       [qtySold], [qtyReturned], [netQty], [revenue], [invoiceCount], [CreatedBy], [CreatedById])
    SELECT
      ${range.companyId},
      ${range.branchId},
      COALESCE(sold.[itemId], returned.[itemId]),
      COALESCE(sold.[salesDate], returned.[salesDate]),
      ISNULL(sold.[qtySold], 0),
      ISNULL(returned.[qtyReturned], 0),
      ISNULL(sold.[qtySold], 0) - ISNULL(returned.[qtyReturned], 0),
      ISNULL(sold.[revenue], 0),
      ISNULL(sold.[invoiceCount], 0),
      N'system', NULL
    FROM sold
    FULL OUTER JOIN returned
      ON returned.[itemId] = sold.[itemId]
     AND returned.[salesDate] = sold.[salesDate]
  `;

  const [deleted, inserted] = await db.$transaction([
    db.$executeRaw(remove),
    db.$executeRaw(insert),
  ]);
  return { deleted: Number(deleted), inserted: Number(inserted) };
}

/**
 * Background refresh (Phase 6): every REPL_DAILY_REFRESH_MINUTES (default 15) rebuild the last
 * 3 days for every active branch, so the daily aggregate stays current for the shortage screen
 * without a nightly-only job. Idempotent per branch/day by construction (delete + insert).
 */
export function startDailySalesRefresh(db: PrismaClient): NodeJS.Timeout {
  const minutes = Number(process.env.REPL_DAILY_REFRESH_MINUTES ?? 15);
  const intervalMs = Math.max(1, Number.isFinite(minutes) ? minutes : 15) * 60_000;
  const timer = setInterval(async () => {
    try {
      const branches = await db.branch.findMany({
        where: { isActive: true },
        select: { id: true, companyId: true },
      });
      const window = recentWindow(new Date(), 3);
      for (const branch of branches) {
        await rebuildItemDailySales(db, {
          companyId: branch.companyId,
          branchId: branch.id,
          from: window.from,
          toExclusive: window.toExclusive,
        });
      }
    } catch (err) {
      console.error('[repl] daily-sales refresh failed:', err instanceof Error ? err.message : String(err));
    }
  }, intervalMs);
  timer.unref();
  return timer;
}
