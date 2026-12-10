import { Router, type Request, type Response } from 'express';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { isAdminRequest } from '../branchesView.js';
import { RequestError } from '../validation/common.js';
import { getBranchShortage, resolveShortageBranch } from '../replenishment/shortage.js';
import { rebuildItemDailySales, recentWindow } from '../replenishment/dailySales.js';
import {
  REQUEST_STATUSES,
  cancelReplenishmentRequest,
  createReplenishmentRequest,
  getReplenishmentRequest,
  listReplenishmentRequests,
  validateCreateRequest,
} from '../replenishment/requests.js';
import { assertBranchAcceptsWrites } from '../branchActive.js';
import { requirePermission } from '../auth/middleware.js';
import { securityAudit, type AuditOutcome } from '../audit.js';
import { oneOf } from '../validation/common.js';
import {
  PO_STATUSES,
  approveReplenishmentRequest,
  buildConsolidation,
  createPurchaseOrders,
  getPurchaseOrder,
  listPurchaseOrders,
  rejectReplenishmentRequest,
  sendPurchaseOrder,
  validateApproveBody,
  validateCreatePurchaseOrders,
  validateRejectBody,
} from '../replenishment/hq.js';
import {
  confirmAllocation,
  previewAllocation,
  receivePurchaseOrder,
  receiveReplenishmentRequest,
  validateConfirmBody,
  validateReceivePoBody,
} from '../replenishment/allocation.js';
import { effectivePolicy, listPolicies, upsertPolicy, validatePolicyBody } from '../replenishment/policies.js';
import { buildCycleTime, buildFillRate, buildStockouts, buildSuggestionAccuracy, buildVendorOtif } from '../replenishment/reports.js';
import { buildNotifications } from '../replenishment/notifications.js';
import {
  getNotifySettingsView,
  loadNotifySettings,
  updateNotifySettings,
  type NotifyChannel,
} from '../replenishment/notifySettings.js';
import { createSenders } from '../replenishment/notifySenders.js';
import { dispatchNotifications } from '../replenishment/notifyDispatch.js';

// Phase 0 replenishment foundation: the shortage feed the branch screen will consume.
//
// The response is a deliberate DTO: it carries item names, stock, sales velocity and a suggested
// quantity, and no cost, vendor or purchase data at all. Hiding those fields in the UI would still
// ship them over the wire, so they never enter this module's SQL projection.
export const replenishmentRouter = Router();

function fail(res: Response, err: unknown, fallback: string): void {
  if (err instanceof RequestError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  res.status(502).json({ error: fallback });
}

function parseLimit(value: unknown): number | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new RequestError(400, '`limit` must be a positive number.');
  }
  return Math.floor(parsed);
}

function parseAsOf(value: unknown): Date | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const parsed = new Date(`${value.trim()}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new RequestError(400, '`asOf` must be an ISO date (YYYY-MM-DD).');
  }
  return parsed;
}

replenishmentRouter.get('/shortage', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const branchId = resolveShortageBranch(tenant, isAdminRequest(req), req.query.branchId);
    const limit = parseLimit(req.query.limit);
    const asOf = parseAsOf(req.query.asOf);

    const shortage = await getBranchShortage(prisma, {
      companyId: tenant.companyId,
      branchId,
      asOf,
      limit,
    });
    if (!shortage) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }
    res.json(shortage);
  } catch (err) {
    fail(res, err, 'Could not calculate the branch shortage right now.');
  }
});

function actorName(req: Request): string {
  return req.auth?.username?.trim() || req.auth?.fullName?.trim() || 'unknown';
}

async function auditRequest(
  req: Request,
  action: string,
  outcome: AuditOutcome,
  detail: Record<string, string | number | boolean | null | undefined>,
): Promise<void> {
  try {
    await securityAudit(req, action, outcome, detail);
  } catch {
    // Audit is best-effort here; the branch request itself already committed.
  }
}

// Phase 1: branch replenishment requests. The branch always comes from the verified tenant; a
// cashier can only ever create/list/cancel their own branch's requests. HQ decision endpoints
// (approve/reject) arrive with Phase 2 and will be admin-only on this same router.
replenishmentRouter.post('/requests', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);

    const headerKey = req.header('Idempotency-Key')?.trim();
    const body = { ...((req.body ?? {}) as Record<string, unknown>) };
    if (headerKey && !body.idempotencyKey) body.idempotencyKey = headerKey;
    const input = validateCreateRequest(body);

    const outcome = await createReplenishmentRequest(prisma, {
      companyId: tenant.companyId,
      branchId: tenant.branchId,
      actor: actorName(req),
      input,
    });

    await auditRequest(req, 'replenishment.request.create', 'success', {
      requestId: outcome.request.id,
      requestNo: outcome.request.requestNo,
      branchId: tenant.branchId,
      lines: input.lines.length,
      duplicate: outcome.duplicate,
    });

    res.status(outcome.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: outcome.duplicate,
      request: outcome.request,
    });
  } catch (err) {
    await auditRequest(req, 'replenishment.request.create', 'failure', { reason: 'request_rejected' });
    fail(res, err, 'Could not submit the replenishment request right now.');
  }
});

replenishmentRouter.get('/requests', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const branchId = resolveShortageBranch(tenant, isAdminRequest(req), req.query.branchId);
    const status = oneOf(
      typeof req.query.status === 'string' ? req.query.status : 'all',
      'status',
      ['all', ...REQUEST_STATUSES],
    );
    const limit = parseLimit(req.query.limit);
    const requests = await listReplenishmentRequests(prisma, {
      companyId: tenant.companyId,
      branchId,
      status,
      limit,
    });
    res.json({ requests });
  } catch (err) {
    fail(res, err, 'Could not load replenishment requests right now.');
  }
});

replenishmentRouter.get('/requests/:id', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const isAdmin = isAdminRequest(req);
    const request = await getReplenishmentRequest(prisma, {
      companyId: tenant.companyId,
      // A cashier is pinned to their terminal branch; an admin may open any branch's request.
      branchId: isAdmin ? undefined : tenant.branchId,
      id: req.params.id,
    });
    if (!request) {
      res.status(404).json({ error: 'Replenishment request not found.' });
      return;
    }
    res.json({ request });
  } catch (err) {
    fail(res, err, 'Could not load the replenishment request right now.');
  }
});

replenishmentRouter.post('/requests/:id/cancel', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const outcome = await cancelReplenishmentRequest(prisma, {
      companyId: tenant.companyId,
      branchId: tenant.branchId,
      id: req.params.id,
      actor: actorName(req),
      isAdmin: isAdminRequest(req),
    });
    await auditRequest(req, 'replenishment.request.cancel', 'success', {
      requestId: outcome.request.id,
      requestNo: outcome.request.requestNo,
      alreadyCancelled: outcome.alreadyCancelled,
    });
    res.json({ ok: true, alreadyCancelled: outcome.alreadyCancelled, request: outcome.request });
  } catch (err) {
    await auditRequest(req, 'replenishment.request.cancel', 'failure', { reason: 'cancel_rejected' });
    fail(res, err, 'Could not cancel the replenishment request right now.');
  }
});

// Phase 2 (HQ): inbox decisions, consolidation plan, and purchase orders. Every route below is
// administrator-only (requirePermission) — branch users never reach HQ data, and shortage DTOs still
// carry no cost/vendor fields.
replenishmentRouter.get('/hq/requests', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const status = oneOf(
      typeof req.query.status === 'string' ? req.query.status : 'all',
      'status',
      ['all', ...REQUEST_STATUSES],
    );
    const branchId =
      typeof req.query.branchId === 'string' && req.query.branchId.trim() ? req.query.branchId.trim() : undefined;
    const requests = await listReplenishmentRequests(prisma, {
      companyId: tenant.companyId,
      branchId,
      status,
      limit: parseLimit(req.query.limit),
    });
    res.json({ requests });
  } catch (err) {
    fail(res, err, 'Could not load branch requests right now.');
  }
});

replenishmentRouter.post('/requests/:id/approve', requirePermission('inventory.transfers.approve'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const decision = validateApproveBody(req.body);
    const outcome = await approveReplenishmentRequest(prisma, {
      companyId: tenant.companyId,
      id: req.params.id,
      actor: actorName(req),
      lines: decision.lines,
      note: decision.note,
      rowVersion: decision.rowVersion,
    });
    await auditRequest(req, 'replenishment.request.approve', 'success', {
      requestId: outcome.request.id,
      requestNo: outcome.request.requestNo,
      status: outcome.request.status,
      alreadyDecided: outcome.alreadyDecided,
    });
    res.json({ ok: true, alreadyDecided: outcome.alreadyDecided, request: outcome.request });
  } catch (err) {
    await auditRequest(req, 'replenishment.request.approve', 'failure', { reason: 'approve_rejected' });
    fail(res, err, 'Could not approve the replenishment request right now.');
  }
});

replenishmentRouter.post('/requests/:id/reject', requirePermission('inventory.transfers.reject'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const { note } = validateRejectBody(req.body);
    const outcome = await rejectReplenishmentRequest(prisma, {
      companyId: tenant.companyId,
      id: req.params.id,
      actor: actorName(req),
      note,
    });
    await auditRequest(req, 'replenishment.request.reject', 'success', {
      requestId: outcome.request.id,
      requestNo: outcome.request.requestNo,
      alreadyDecided: outcome.alreadyDecided,
    });
    res.json({ ok: true, alreadyDecided: outcome.alreadyDecided, request: outcome.request });
  } catch (err) {
    await auditRequest(req, 'replenishment.request.reject', 'failure', { reason: 'reject_rejected' });
    fail(res, err, 'Could not reject the replenishment request right now.');
  }
});

replenishmentRouter.get('/hq/consolidation', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const includePending = req.query.includePending === '1' || req.query.includePending === 'true';
    const plan = await buildConsolidation(prisma, { companyId: tenant.companyId, includePending });
    res.json(plan);
  } catch (err) {
    fail(res, err, 'Could not build the consolidation plan right now.');
  }
});

replenishmentRouter.post('/hq/orders', requirePermission('purchasing.invoice.create'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const input = validateCreatePurchaseOrders(req.body);
    const orders = await createPurchaseOrders(prisma, {
      companyId: tenant.companyId,
      actor: actorName(req),
      lines: input.lines,
      expectedDate: input.expectedDate,
      notes: input.notes,
    });
    await auditRequest(req, 'replenishment.po.create', 'success', {
      orders: orders.length,
      lines: input.lines.length,
    });
    res.status(201).json({ ok: true, orders });
  } catch (err) {
    await auditRequest(req, 'replenishment.po.create', 'failure', { reason: 'po_rejected' });
    fail(res, err, 'Could not create the purchase orders right now.');
  }
});

replenishmentRouter.get('/hq/orders', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const status = oneOf(
      typeof req.query.status === 'string' ? req.query.status : 'all',
      'status',
      ['all', ...PO_STATUSES],
    );
    const orders = await listPurchaseOrders(prisma, {
      companyId: tenant.companyId,
      status,
      limit: parseLimit(req.query.limit),
    });
    res.json({ orders });
  } catch (err) {
    fail(res, err, 'Could not load purchase orders right now.');
  }
});

replenishmentRouter.get('/hq/orders/:id', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const order = await getPurchaseOrder(prisma, { companyId: tenant.companyId, id: req.params.id });
    if (!order) {
      res.status(404).json({ error: 'Purchase order not found.' });
      return;
    }
    res.json({ order });
  } catch (err) {
    fail(res, err, 'Could not load the purchase order right now.');
  }
});

replenishmentRouter.post('/hq/orders/:id/send', requirePermission('purchasing.invoice.create'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const outcome = await sendPurchaseOrder(prisma, {
      companyId: tenant.companyId,
      id: req.params.id,
      actor: actorName(req),
    });
    await auditRequest(req, 'replenishment.po.send', 'success', {
      poId: outcome.order.id,
      poNo: outcome.order.poNo,
      alreadySent: outcome.alreadySent,
    });
    res.json({ ok: true, alreadySent: outcome.alreadySent, order: outcome.order });
  } catch (err) {
    await auditRequest(req, 'replenishment.po.send', 'failure', { reason: 'send_rejected' });
    fail(res, err, 'Could not send the purchase order right now.');
  }
});

// Phase 3: allocation preview/confirm, PO receiving, and branch receipt confirmation.
replenishmentRouter.get('/hq/allocation/preview', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const preview = await previewAllocation(prisma, tenant.companyId);
    res.json(preview);
  } catch (err) {
    fail(res, err, 'Could not build the allocation preview right now.');
  }
});

replenishmentRouter.post('/hq/allocation/confirm', requirePermission('inventory.transfers.approve'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const decisions = validateConfirmBody(req.body);
    const outcome = await confirmAllocation(prisma, {
      companyId: tenant.companyId,
      actor: actorName(req),
      decisions,
    });
    await auditRequest(req, 'replenishment.allocation.confirm', 'success', {
      transfers: outcome.transfers.length,
      decisions: decisions.length,
    });
    res.status(201).json({ ok: true, ...outcome });
  } catch (err) {
    await auditRequest(req, 'replenishment.allocation.confirm', 'failure', { reason: 'allocation_rejected' });
    fail(res, err, 'Could not confirm the allocation right now.');
  }
});

replenishmentRouter.post('/hq/orders/:id/receive', requirePermission('inventory.stock.adjust'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const lines = validateReceivePoBody(req.body);
    const order = await receivePurchaseOrder(prisma, {
      companyId: tenant.companyId,
      actor: actorName(req),
      poId: req.params.id,
      lines,
    });
    await auditRequest(req, 'replenishment.po.receive', 'success', {
      poId: order.id,
      poNo: order.poNo,
      status: order.status,
      lines: lines.length,
    });
    res.json({ ok: true, order });
  } catch (err) {
    await auditRequest(req, 'replenishment.po.receive', 'failure', { reason: 'po_receive_rejected' });
    fail(res, err, 'Could not receive the purchase order right now.');
  }
});

replenishmentRouter.post('/requests/:id/receive', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const request = await receiveReplenishmentRequest(prisma, {
      companyId: tenant.companyId,
      branchId: tenant.branchId,
      id: req.params.id,
      isAdmin: isAdminRequest(req),
    });
    await auditRequest(req, 'replenishment.request.receive', 'success', {
      requestId: request.id,
      requestNo: request.requestNo,
    });
    res.json({ ok: true, request });
  } catch (err) {
    await auditRequest(req, 'replenishment.request.receive', 'failure', { reason: 'receipt_rejected' });
    fail(res, err, 'Could not confirm receipt right now.');
  }
});

// Phase 4: policies (admin), HQ reports (admin), derived notifications (scoped).
replenishmentRouter.get('/policies', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const policies = await listPolicies(prisma, tenant.companyId);
    res.json({ policies });
  } catch (err) {
    fail(res, err, 'Could not load replenishment policies right now.');
  }
});

replenishmentRouter.put('/policies', requirePermission('inventory.stock.adjust'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const input = validatePolicyBody(req.body);
    const policy = await upsertPolicy(prisma, { companyId: tenant.companyId, actor: actorName(req), input });
    await auditRequest(req, 'replenishment.policy.upsert', 'success', {
      scopeType: input.scopeType,
      scopeId: input.scopeId,
    });
    res.json({ ok: true, policy });
  } catch (err) {
    await auditRequest(req, 'replenishment.policy.upsert', 'failure', { reason: 'policy_rejected' });
    fail(res, err, 'Could not save the replenishment policy right now.');
  }
});

replenishmentRouter.get('/policies/effective', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const branchId = resolveShortageBranch(tenant, isAdminRequest(req), req.query.branchId);
    const policy = await effectivePolicy(prisma, { companyId: tenant.companyId, branchId });
    res.json({ branchId, policy });
  } catch (err) {
    fail(res, err, 'Could not resolve the effective policy right now.');
  }
});

replenishmentRouter.get('/reports/fill-rate', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    res.json(await buildFillRate(prisma, tenant.companyId));
  } catch (err) {
    fail(res, err, 'Could not build the fill-rate report right now.');
  }
});

replenishmentRouter.get('/reports/cycle-time', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    res.json(await buildCycleTime(prisma, tenant.companyId));
  } catch (err) {
    fail(res, err, 'Could not build the cycle-time report right now.');
  }
});

replenishmentRouter.get('/reports/stockouts', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const branchId =
      typeof req.query.branchId === 'string' && req.query.branchId.trim() ? req.query.branchId.trim() : undefined;
    res.json(await buildStockouts(prisma, { companyId: tenant.companyId, branchId }));
  } catch (err) {
    fail(res, err, 'Could not build the stockout report right now.');
  }
});

replenishmentRouter.get('/reports/vendor-otif', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    res.json(await buildVendorOtif(prisma, tenant.companyId));
  } catch (err) {
    fail(res, err, 'Could not build the vendor OTIF report right now.');
  }
});

replenishmentRouter.get('/reports/suggestion-accuracy', requirePermission('reports.view'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    res.json(await buildSuggestionAccuracy(prisma, tenant.companyId));
  } catch (err) {
    fail(res, err, 'Could not build the suggestion accuracy report right now.');
  }
});

replenishmentRouter.get('/notifications', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const notifications = await buildNotifications(prisma, {
      companyId: tenant.companyId,
      branchId: tenant.branchId,
      isAdmin: isAdminRequest(req),
    });
    res.json(notifications);
  } catch (err) {
    fail(res, err, 'Could not load notifications right now.');
  }
});

// Phase 5: external notification settings (admin), test send, and manual dispatch.
replenishmentRouter.get('/notifications/settings', requirePermission('notifications.manage'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    res.json(await getNotifySettingsView(tenant));
  } catch (err) {
    fail(res, err, 'Could not load notification settings right now.');
  }
});

replenishmentRouter.put('/notifications/settings', requirePermission('notifications.manage'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const view = await updateNotifySettings(req.body, tenant);
    await auditRequest(req, 'replenishment.notify.settings', 'success', {});
    res.json({ ok: true, settings: view });
  } catch (err) {
    await auditRequest(req, 'replenishment.notify.settings', 'failure', { reason: 'settings_rejected' });
    fail(res, err, 'Could not save notification settings right now.');
  }
});

replenishmentRouter.post('/notifications/test', requirePermission('notifications.manage'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const channel = body.channel as NotifyChannel;
    if (!['whatsapp', 'email', 'webhook'].includes(channel)) {
      throw new RequestError(400, '`channel` must be whatsapp, email or webhook.');
    }
    const settings = await loadNotifySettings(tenant);
    const senders = createSenders({ settings });
    const text = 'رسالة اختبار من نظام توريد الصيدلية — إذا وصلتك فالإعدادات تعمل.';
    let result;
    if (channel === 'whatsapp') {
      const to = settings.hqRecipients.whatsapp[0] ?? '';
      if (!to) throw new RequestError(400, 'Add at least one HQ WhatsApp recipient first.');
      result = await senders.whatsapp(to, text);
    } else if (channel === 'email') {
      const to = settings.hqRecipients.emails[0] ?? '';
      if (!to) throw new RequestError(400, 'Add at least one HQ email recipient first.');
      result = await senders.email(to, 'اختبار إشعارات التوريد', text);
    } else {
      result = await senders.webhook({
        event: 'replenishment.notification.test',
        text,
        sentAt: new Date().toISOString(),
      });
    }
    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.error ?? 'send failed' });
      return;
    }
    res.json({ ok: true, channel });
  } catch (err) {
    fail(res, err, 'Could not send the test notification right now.');
  }
});

replenishmentRouter.post('/notifications/dispatch', requirePermission('notifications.manage'), async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const summary = await dispatchNotifications(prisma, tenant);
    await auditRequest(req, 'replenishment.notify.dispatch', 'success', {
      sent: summary.sent,
      failed: summary.failed,
      skipped: summary.skipped,
    });
    res.json({ ok: true, ...summary });
  } catch (err) {
    fail(res, err, 'Could not dispatch notifications right now.');
  }
});

// Operational endpoint for the nightly job and the first backfill. Admin-only because rebuilding a
// long range touches every sale/return row for the branch; the CLI in src/replenishment/rebuildCli.ts
// is the same code path for a scheduled task.
replenishmentRouter.post('/rebuild-daily-sales', async (req: Request, res: Response) => {
  try {
    if (!isAdminRequest(req)) {
      throw new RequestError(403, 'Only an administrator may rebuild daily sales.');
    }
    const tenant = tenantOf(req);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const branchId =
      typeof body.branchId === 'string' && body.branchId.trim()
        ? body.branchId.trim()
        : tenant.branchId;
    const days = Number(body.days ?? 3);
    if (!Number.isFinite(days) || days < 1) {
      throw new RequestError(400, '`days` must be at least 1.');
    }

    const window = recentWindow(new Date(), Math.floor(days));
    const result = await rebuildItemDailySales(prisma, {
      companyId: tenant.companyId,
      branchId,
      from: window.from,
      toExclusive: window.toExclusive,
    });
    res.json({ branchId, days: Math.floor(days), ...result });
  } catch (err) {
    fail(res, err, 'Could not rebuild daily sales right now.');
  }
});
