// Phase 5: notification dispatcher — turns the derived in-app notifications into external
// deliveries (WhatsApp/email/webhook) with a ledger-backed dedupe so retries and scheduler
// ticks never double-send. Failed attempts are recorded and may be retried next dispatch;
// only 'sent' rows block re-sends.
import type { PrismaClient } from '@prisma/client';
import type { TenantContext } from '../tenant.js';
import { DEFAULT_COMPANY_ID } from '../companies.js';
import { buildNotifications, type ReplenishmentNotification } from './notifications.js';
import {
  anyChannelEnabled,
  loadNotifySettings,
  messageFor,
  type NotifyChannel,
  type NotifySettings,
} from './notifySettings.js';
import { createSenders, webhookPayload, type NotifySenders } from './notifySenders.js';

export interface DispatchSummary {
  sent: number;
  skipped: number;
  failed: number;
  results: Array<{
    channel: NotifyChannel;
    recipient: string;
    type: string;
    ok: boolean;
    error?: string;
  }>;
}

function dedupeKeyFor(n: ReplenishmentNotification, now: Date): string {
  switch (n.type) {
    case 'sla_breach':
      return `sla:${n.requestNo ?? ''}`;
    case 'po_overdue':
      return `po:${n.poNo ?? ''}:${n.expectedDate ?? ''}`;
    case 'request_decided':
      return `decided:${n.requestNo ?? ''}:${n.itemName ?? ''}`;
    case 'low_cover':
      // Daily reminder cadence: the same critical item re-alerts tomorrow, not every tick.
      return `low:${n.branchId ?? ''}:${n.itemName ?? ''}:${now.toISOString().slice(0, 10)}`;
  }
}

function recipientsFor(
  settings: NotifySettings,
  n: ReplenishmentNotification,
  channel: NotifyChannel,
): string[] {
  const branchEntry = n.branchId
    ? settings.branchRecipients.find((b) => b.branchId === n.branchId)
    : undefined;
  const fromBranch = branchEntry
    ? channel === 'whatsapp'
      ? branchEntry.whatsapp
      : channel === 'email'
        ? branchEntry.emails
        : []
    : [];
  const isHqEvent = n.type === 'sla_breach' || n.type === 'po_overdue';
  const fromHq = isHqEvent
    ? channel === 'whatsapp'
      ? settings.hqRecipients.whatsapp
      : channel === 'email'
        ? settings.hqRecipients.emails
        : []
    : [];
  return [...new Set([...fromHq, ...fromBranch])];
}

export async function dispatchNotifications(
  db: PrismaClient,
  tenant: TenantContext,
  opts?: { settings?: NotifySettings; senders?: NotifySenders },
): Promise<DispatchSummary> {
  const settings = opts?.settings ?? (await loadNotifySettings(tenant));
  const summary: DispatchSummary = { sent: 0, skipped: 0, failed: 0, results: [] };
  if (!anyChannelEnabled(settings)) return summary;

  const senders = opts?.senders ?? createSenders({ settings });
  const branchRows = await db.branch.findMany({
    where: { companyId: tenant.companyId, isActive: true },
    select: { id: true, code: true, nameEn: true, nameAr: true },
  });
  const branchLabel = (branchId: string | null): string => {
    if (!branchId) return '';
    const branch = branchRows.find((b) => b.id === branchId);
    return branch ? `${branch.code} — ${branch.nameAr || branch.nameEn}` : branchId;
  };

  // HQ-scoped events (SLA/PO/decided-all) plus per-branch low-cover scans.
  const notifications: ReplenishmentNotification[] = [];
  const adminFeed = await buildNotifications(db, {
    companyId: tenant.companyId,
    branchId: tenant.branchId,
    isAdmin: true,
  });
  notifications.push(...adminFeed.items);
  for (const branch of branchRows) {
    const branchFeed = await buildNotifications(db, {
      companyId: tenant.companyId,
      branchId: branch.id,
      isAdmin: false,
    });
    for (const item of branchFeed.items) {
      if (item.type === 'low_cover') notifications.push(item);
    }
  }

  const now = new Date();
  for (const notification of notifications) {
    const toggle = settings.events[notification.type];
    if (!toggle) continue;
    const message = messageFor(notification, branchLabel(notification.branchId));
    const dedupeKey = dedupeKeyFor(notification, now);

    for (const channel of ['whatsapp', 'email', 'webhook'] as NotifyChannel[]) {
      if (!settings[channel].enabled || !toggle[channel]) continue;
      const recipients =
        channel === 'webhook'
          ? ['webhook']
          : recipientsFor(settings, notification, channel);
      for (const recipient of recipients) {
        const existing = await db.notificationDelivery.findFirst({
          where: {
            companyId: tenant.companyId,
            channel,
            dedupeKey,
            recipient,
            status: 'sent',
          },
          select: { id: true },
        });
        if (existing) {
          summary.skipped++;
          continue;
        }
        const result =
          channel === 'whatsapp'
            ? await senders.whatsapp(recipient, message.text)
            : channel === 'email'
              ? await senders.email(recipient, message.subject, message.text)
              : await senders.webhook(webhookPayload(notification, message));
        await db.notificationDelivery.create({
          data: {
            companyId: tenant.companyId,
            channel,
            dedupeKey,
            recipient,
            notificationType: notification.type,
            branchId: notification.branchId,
            requestNo: notification.requestNo,
            poNo: notification.poNo,
            status: result.ok ? 'sent' : 'failed',
            error: result.ok ? null : (result.error ?? 'unknown error').slice(0, 500),
          },
        });
        if (result.ok) summary.sent++;
        else summary.failed++;
        summary.results.push({
          channel,
          recipient,
          type: notification.type,
          ok: result.ok,
          ...(result.error ? { error: result.error } : {}),
        });
      }
    }
  }
  return summary;
}

/**
 * Background scheduler: every NOTIFY_DISPATCH_MINUTES (default 15) dispatch for the deployment's
 * default company when any channel is enabled. Errors are logged, never thrown into the server.
 */
export function startNotifyScheduler(db: PrismaClient): NodeJS.Timeout {
  const minutes = Number(process.env.NOTIFY_DISPATCH_MINUTES ?? 15);
  const intervalMs = Math.max(1, Number.isFinite(minutes) ? minutes : 15) * 60_000;
  const timer = setInterval(async () => {
    try {
      const tenant = { companyId: DEFAULT_COMPANY_ID, branchId: 'cc-br-001' };
      const settings = await loadNotifySettings(tenant);
      if (!anyChannelEnabled(settings)) return;
      const summary = await dispatchNotifications(db, tenant, { settings });
      if (summary.sent > 0 || summary.failed > 0) {
        console.log(
          `[notify] dispatch sent=${summary.sent} skipped=${summary.skipped} failed=${summary.failed}`,
        );
      }
    } catch (err) {
      console.error('[notify] dispatch failed:', err instanceof Error ? err.message : String(err));
    }
  }, intervalMs);
  timer.unref();
  return timer;
}
