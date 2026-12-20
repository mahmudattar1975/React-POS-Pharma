import { Router } from 'express';
import { prisma } from '../db/prisma.js';

// Lightweight change-version endpoint for near-live multi-branch refresh (roadmap 4.2).
// Returns tiny counts only; clients poll and re-run existing boot syncs for changed keys.
export const updatesRouter = Router();

updatesRouter.get('/versions', async (_req, res) => {
  try {
    // Counts are cheap change signals (no heavy payload). Good enough to trigger a refresh.
    const [vendors, catalog, manufacturers, categories, brands] = await Promise.all([
      prisma.vendor.count().then((n) => String(n)),
      prisma.item.count().then((n) => String(n)),
      prisma.manufacturer.count().then((n) => String(n)),
      prisma.itemCategory.count().then((n) => String(n)),
      prisma.brand.count().then((n) => String(n)),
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
