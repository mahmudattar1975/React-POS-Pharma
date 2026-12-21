import { Router } from 'express';
import { prisma } from '../db/prisma.js';

// Lightweight change-version endpoint for near-live multi-branch refresh (roadmap 4.2).
// Returns tiny stamps only; clients poll and re-run existing boot syncs for changed keys.
export const updatesRouter = Router();

type MaxUpdatedAt = { updatedAt: Date | null };

function stamp(count: number, updatedAt: Date | null | undefined): string {
  return `${count}:${updatedAt ? updatedAt.toISOString() : ''}`;
}

// Uses `any` for model access so this compiles even before `prisma generate` picks up
// newly-added updatedAt columns; after generate the runtime shape is the same.
async function stampCountAndUpdatedAt(
  countFn: () => Promise<number>,
  model: any,
): Promise<string> {
  const [count, max] = await Promise.all([
    countFn(),
    model.findFirst({ orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }) as Promise<MaxUpdatedAt | null>,
  ]);
  return stamp(count, max?.updatedAt);
}

updatesRouter.get('/versions', async (_req, res) => {
  try {
    const p = prisma as any;
    const [vendors, catalog, manufacturers, categories, brands] = await Promise.all([
      stampCountAndUpdatedAt(() => prisma.vendor.count(), prisma.vendor),
      stampCountAndUpdatedAt(() => prisma.item.count(), p.item),
      stampCountAndUpdatedAt(() => prisma.manufacturer.count(), prisma.manufacturer),
      stampCountAndUpdatedAt(() => prisma.itemCategory.count(), p.itemCategory),
      stampCountAndUpdatedAt(() => prisma.brand.count(), p.brand),
    ]);

    res.json({
      versions: { vendors, catalog, manufacturers, categories, brands },
      at: new Date().toISOString(),
    });
  } catch (err) {
    // Never break the client; a polling miss is harmless (boot sync remains the source).
    const message = err instanceof Error ? err.message : 'failed';
    res.status(200).json({ versions: null, error: message, at: new Date().toISOString() });
  }
});
