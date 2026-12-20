import express from 'express';
import cors from 'cors';
import compression from 'compression';
import { config } from './config.js';
import { onboardingRouter } from './routes/onboarding.js';
import { invoicesRouter } from './routes/invoices.js';
import { incentivesRouter } from './routes/incentives.js';
import { erpRouter } from './routes/erp.js';
import { salesRouter } from './routes/sales.js';
import { receivingRouter } from './routes/receiving.js';
import { wasfatyRouter } from './routes/wasfaty.js';
import { rsdRouter } from './routes/rsd.js';
import { branchesRouter } from './routes/branches.js';
import { documentsRouter } from './routes/documents.js';
import { purchasesRouter } from './routes/purchases.js';
import { contextRouter } from './routes/context.js';
import { updatesRouter } from './routes/updates.js';
import { stockRouter } from './routes/stock.js';
import { reportsRouter } from './routes/reports.js';
import { replenishmentRouter } from './routes/replenishment.js';
import { stockTransfersRouter } from './routes/stockTransfers.js';
import { deliveryRouter } from './routes/delivery.js';
import { itemsRouter } from './routes/items.js';
import { itemCategoriesRouter } from './routes/itemCategories.js';
import { unitsRouter } from './routes/units.js';
import { locationsRouter } from './routes/locations.js';
import { brandsRouter } from './routes/brands.js';
import { scientificMaterialsRouter } from './routes/scientificMaterials.js';
import { manufacturersRouter } from './routes/manufacturers.js';
import { vendorsRouter } from './routes/vendors.js';
import { initRsdSettings } from './rsd/settings.js';
import { startNotifyScheduler } from './replenishment/notifyDispatch.js';
import { startDailySalesRefresh } from './replenishment/dailySales.js';
import { startSyncWorker } from './sync/worker.js';
import { prisma } from './db/prisma.js';
import { assertSecretStoreConfigured } from './store/secretFile.js';
import { terminalBranch } from './branch.js';
import { loadAuthConfig } from './auth/config.js';
import { requireAuth, requireAdmin } from './auth/middleware.js';
import { requireTenant } from './auth/tenant.js';
import {
  handleDeleteLoginHero,
  handleGetLoginHero,
  handleGetLoginHeroMeta,
  handlePutLoginHero,
} from './routes/loginHero.js';
import { syncRouter, syncStatusRouter } from './routes/sync.js';

async function main(): Promise<void> {
  // SEC-09: never accept traffic in production without a valid envelope key, even if no state file
  // exists yet. Fail before the listeners are created, not on the first invoice/credential read.
  assertSecretStoreConfigured();
  await config.ready();
  // Apply any saved Settings > RSD values before the first request. `.env` is only the seed.
  await initRsdSettings();
  // Phase 5: WhatsApp/email/webhook dispatcher for replenishment notifications (Settings >
  // Replenishment Notifications). No-ops until a channel is enabled there.
  startNotifyScheduler(prisma);
  // Phase 6: keep item_daily_sales current (last 3 days per branch) for the shortage screen.
  startDailySalesRefresh(prisma);
  // POS Sync Phase 3: branch outbox worker (no-op unless SYNC_ENABLED=true with central URL
  // and machine credentials configured in this deployment's env).
  startSyncWorker(prisma);
  // Fail closed if JWT validation is not configured; never start an open API by accident.
  const authConfig = await loadAuthConfig();

  const app = express();
  // Expose ETag so the browser catalogue sync can skip parsing an unchanged multi-MB response, the
  // version/count headers so it can verify that the rows it holds really match that version, and
  // cache the CORS preflight so the bearer-token calls do not pay for it on every request.
  app.use(cors({
    exposedHeaders: ['ETag', 'X-Catalogue-Version', 'X-Catalogue-Count'],
    maxAge: 600,
  }));
  // The shared item catalogue is ~4.6 MB of JSON before compression. gzip brings it under ~600 KB,
  // which matters for branch terminals on anything slower than localhost.
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req, res) => res.json({ ok: true, zatcaEnv: config.zatcaEnv }));

  // Public branding asset for the login screen (admin-uploaded hero image). Reads must work
  // before authentication; writes are mounted admin-only after the tenant gate below.
  app.get('/api/settings/login-hero/meta', handleGetLoginHeroMeta);
  app.get('/api/settings/login-hero', handleGetLoginHero);
  // POS Sync Phase 4: central sync API authenticates by per-branch machine credentials
  // (inside the router), so it mounts before the user-JWT gate like the public assets above.
  app.use('/api/sync', syncRouter);

  // Deny by default. Roles and identity come only from the verified JWT, never from the body.
  app.use('/api', requireAuth(authConfig));
  // SEC-07: token-derived tenant scope, checked before any router can read or write SQL mirrors.
  app.use('/api', requireTenant(authConfig));
  app.put('/api/settings/login-hero', requireAdmin, handlePutLoginHero);
  app.delete('/api/settings/login-hero', requireAdmin, handleDeleteLoginHero);

  // Mock-only RSD helpers are development tools; they must not exist in a production process.
  app.use('/api/rsd/mock', (_req, res, next) => {
    if (process.env.NODE_ENV === 'production') {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    next();
  });

  app.use('/api/zatca/onboarding', onboardingRouter);
  app.use('/api/zatca/invoices', invoicesRouter);
  app.use('/api/incentives', incentivesRouter);
  app.use('/api/erp', erpRouter);
  app.use('/api/sales', salesRouter);
  app.use('/api/receiving', receivingRouter);
  app.use('/api/wasfaty', wasfatyRouter);
  app.use('/api/rsd', rsdRouter);
  app.use('/api/branches', branchesRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/purchases', purchasesRouter);
  app.use('/api/context', contextRouter);
app.use('/api/updates', updatesRouter);
  app.use('/api/stock', stockRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/replenishment', replenishmentRouter);
  // POS Sync Phase 5: user-facing status + HQ branch monitoring. Mounted after the JWT tenant
  // gate; the machine router above does not match these paths and falls through to here.
  app.use('/api/sync', syncStatusRouter);
  app.use('/api/stock-transfers', stockTransfersRouter);
  app.use('/api/delivery', deliveryRouter);
  app.use('/api/items', itemsRouter);
  app.use('/api/item-categories', itemCategoriesRouter);
  app.use('/api/units', unitsRouter);
  app.use('/api/locations', locationsRouter);
  app.use('/api/brands', brandsRouter);
  app.use('/api/scientific-materials', scientificMaterialsRouter);
  app.use('/api/manufacturers', manufacturersRouter);
  app.use('/api/vendors', vendorsRouter);

  // Loopback by default; a staging/production proxy must explicitly opt in to another interface.
  const bindHost = process.env.BIND_HOST ?? '127.0.0.1';
  app.listen(config.port, bindHost, () => {
    console.log(`Pharmacy-App ZATCA server listening on http://${bindHost}:${config.port} (ZATCA env: ${config.zatcaEnv}, mode: ${config.zatcaMode})`);
    console.log(`Terminal branch: ${terminalBranch.id} (${terminalBranch.configured ? 'from config/branch.json' : 'fallback - set config/branch.json'})`);
  });
}

// Startup gates (SEC-09 key, state file, SEC-10 auth config) must stop the process before any
// listener opens. Print only the error message: none of these configs belong in a stack trace log.
main().catch((err) => {
  console.error(`[startup] refusing to start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
