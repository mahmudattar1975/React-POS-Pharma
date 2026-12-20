import { Router } from 'express';
import { prisma } from '../db/prisma.js';

// Lightweight change-version endpoint for near-live multi-branch refresh (roadmap 4.2).
// Returns tiny stamps only; clients poll and re-run existing boot syncs for changed keys.
export const updatesRouter = Router();

type MaxUpdatedAt = { updatedAt: Date | null };

function stamp(count: number, updatedAt: Date | null | undefined): string {
  return `${count}:${updatedAt ? updatedAt.toISOString() : ''}`;
}

async function stampCountAndUpdatedAt(
  countFn: () => Promise<number>,
  maxFn: () => Promise<MaxUpdatedAt | null>,
): Promise<string> {
  const [count, max] = await Promise.all([countFn(), maxFn()]);
  return stamp(count, max?.updatedAt);
}

updatesRouter.get('/versions', async (_req, res) => {
  try {
    // Use real updatedAt where the schema supports it (catches in-place edits), else count.
    const [vendors, catalog, manufacturers, categories, brands] = await Promise.all([
      // Vendor has updatedAt.
      stampCountAndUpdatedAt(
        () => prisma.vendor.count(),
        () => prisma.vendor.findFirst({ orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
      ),
      // Item has no updatedAt in schema; count is the safe change signal.
      prisma.item.count().then((n) => stamp(n, null)),
      // Manufacturer has updatedAt.
      stampCountAndUpdatedAt(
        () => prisma.manufacturer.count(),
        () => prisma.manufacturer.findFirst({ orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
      ),
      // ItemCategory has no updatedAt in schema; count is the safe change signal.
      prisma.itemCategory.count().then((n) => stamp(n, null)),
      // Brand has no updatedAt in schema; count is the safe change signal.
      prisma.brand.count().then((n) => stamp(n, null)),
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
