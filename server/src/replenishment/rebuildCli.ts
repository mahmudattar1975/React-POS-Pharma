// Phase 0 replenishment: daily-sales rebuild CLI.
//
//   npm run repl:rebuild -- --days=90                (all branches, last 90 days)
//   npm run repl:rebuild -- --days=3 --branch=cc-br-001
//   npm run repl:rebuild -- --from=2026-09-01 --to=2026-12-09 --branch=cc-br-001
//
// The rebuild is idempotent: each branch/day range is deleted and re-inserted from sales/returns in
// one transaction, so running it twice produces the same rows (unlike an incremental delta job).
import { prisma } from '../db/prisma.js';
import { rebuildItemDailySales, recentWindow } from './dailySales.js';

const DEFAULT_COMPANY = 'cc-co-001';
const MAX_DAYS = 366;

interface Args {
  companyId: string;
  branchId: string | 'all';
  days: number;
  from?: Date;
  to?: Date;
}

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((value) => value.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

function isoDay(value: string, name: string): Date {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) throw new Error(`--${name} must be an ISO date (YYYY-MM-DD).`);
  return parsed;
}

function parseArgs(): Args {
  const companyId = arg('company') || DEFAULT_COMPANY;
  const branchId = arg('branch') || 'all';
  const fromText = arg('from');
  const toText = arg('to');

  if (fromText || toText) {
    if (!fromText || !toText) throw new Error('Pass both --from and --to together.');
    const from = isoDay(fromText, 'from');
    const to = isoDay(toText, 'to');
    if (to.getTime() < from.getTime()) throw new Error('--to must not be before --from.');
    const days = Math.ceil((to.getTime() - from.getTime()) / 86_400_000) + 1;
    if (days > MAX_DAYS) throw new Error(`A rebuild may cover at most ${MAX_DAYS} days.`);
    return { companyId, branchId, days, from, to };
  }

  const days = Number(arg('days') ?? 3);
  if (!Number.isFinite(days) || days < 1 || days > MAX_DAYS) {
    throw new Error(`--days must be between 1 and ${MAX_DAYS}.`);
  }
  return { companyId, branchId, days: Math.floor(days) };
}

async function main(): Promise<void> {
  const args = parseArgs();

  const branches = await prisma.branch.findMany({
    where: {
      companyId: args.companyId,
      ...(args.branchId === 'all' ? {} : { id: args.branchId }),
    },
    select: { id: true, code: true, nameEn: true },
    orderBy: { code: 'asc' },
  });
  if (branches.length === 0) throw new Error('No matching branch found.');

  for (const branch of branches) {
    let from: Date;
    let toExclusive: Date;
    if (args.from && args.to) {
      from = args.from;
      toExclusive = new Date(args.to.getTime());
      toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
    } else {
      ({ from, toExclusive } = recentWindow(new Date(), args.days));
    }

    const started = Date.now();
    const result = await rebuildItemDailySales(prisma, {
      companyId: args.companyId,
      branchId: branch.id,
      from,
      toExclusive,
    });
    console.log(
      `${branch.code} (${branch.id}): ${from.toISOString().slice(0, 10)}..` +
        `${new Date(toExclusive.getTime() - 86_400_000).toISOString().slice(0, 10)} ` +
        `deleted=${result.deleted} inserted=${result.inserted} in ${Date.now() - started} ms`,
    );
  }
}

main()
  .catch((err) => {
    console.error(`[repl:rebuild] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
