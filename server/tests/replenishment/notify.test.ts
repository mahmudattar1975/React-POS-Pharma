// Phase 5: notification settings masking/validation helpers, channel senders (fake transport),
// and the dispatcher dedupe ledger behavior.
import { describe, expect, it, vi } from 'vitest';
import {
  defaultNotifySettings,
  messageFor,
  normalizePhone,
  toNotifyView,
  type NotifySettings,
} from '../../src/replenishment/notifySettings.js';
import { createSenders } from '../../src/replenishment/notifySenders.js';
import { dispatchNotifications } from '../../src/replenishment/notifyDispatch.js';
import type { ReplenishmentNotification } from '../../src/replenishment/notifications.js';

describe('normalizePhone', () => {
  it('strips formatting to E.164 digits without +', () => {
    expect(normalizePhone('+966 55-123 4567')).toBe('966551234567');
    expect(normalizePhone('')).toBe('');
  });
});

describe('toNotifyView masking', () => {
  it('never exposes secrets, only presence booleans', () => {
    const settings: NotifySettings = {
      ...defaultNotifySettings(),
      whatsapp: { ...defaultNotifySettings().whatsapp, accessToken: 'tok-secret', phoneNumberId: '123' },
      email: { ...defaultNotifySettings().email, password: 'smtp-secret' },
      webhook: { enabled: true, url: 'https://example.test/hook', secret: 'wh-secret' },
    };
    const view = toNotifyView(settings);
    expect(view.whatsapp.hasAccessToken).toBe(true);
    expect(view.email.hasPassword).toBe(true);
    expect(view.webhook.hasSecret).toBe(true);
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain('tok-secret');
    expect(serialized).not.toContain('smtp-secret');
    expect(serialized).not.toContain('wh-secret');
  });
});

describe('messageFor', () => {
  const base: ReplenishmentNotification = {
    type: 'sla_breach',
    severity: 'critical',
    branchId: 'cc-br-002',
    requestNo: 'BR-REQ-9',
    poNo: null,
    itemName: null,
    ageHours: 30,
    expectedDate: null,
  };
  it('builds an Arabic subject/body naming the request and branch', () => {
    const message = messageFor(base, 'JED — جدة');
    expect(message.subject).toContain('BR-REQ-9');
    expect(message.text).toContain('JED — جدة');
    expect(message.text).toContain('30');
  });
});

describe('channel senders (faked transports)', () => {
  it('sends a WhatsApp text message to the Cloud API with the digits-only recipient', async () => {
    const calls: Array<{ url: string; body: any }> = [];
    const senders = createSenders({
      settings: {
        ...defaultNotifySettings(),
        whatsapp: { enabled: true, accessToken: 'tok', phoneNumberId: '999', apiVersion: 'v21.0', templateName: '', templateLanguage: 'ar' },
      },
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        return { ok: true, status: 200, text: async () => '{}' };
      },
    });
    const result = await senders.whatsapp('966551234567', 'مرحبا');
    expect(result.ok).toBe(true);
    expect(calls[0].url).toBe('https://graph.facebook.com/v21.0/999/messages');
    expect(calls[0].body).toMatchObject({ to: '966551234567', type: 'text', text: { body: 'مرحبا' } });
  });

  it('uses a template message when a template name is configured', async () => {
    const calls: Array<{ body: any }> = [];
    const senders = createSenders({
      settings: {
        ...defaultNotifySettings(),
        whatsapp: { enabled: true, accessToken: 'tok', phoneNumberId: '999', apiVersion: '21.0', templateName: 'supply_alert', templateLanguage: 'ar' },
      },
      fetchImpl: async (_url, init) => {
        calls.push({ body: JSON.parse(String(init.body)) });
        return { ok: true, status: 200, text: async () => '{}' };
      },
    });
    await senders.whatsapp('966551234567', 'نص التنبيه');
    expect(calls[0].body.type).toBe('template');
    expect(calls[0].body.template.name).toBe('supply_alert');
    expect(calls[0].body.template.components[0].parameters[0].text).toBe('نص التنبيه');
  });

  it('sends email through the configured SMTP transport', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const senders = createSenders({
      settings: {
        ...defaultNotifySettings(),
        email: { enabled: true, host: 'smtp.test', port: 587, secure: false, username: 'u', password: 'p', from: 'hq@test' },
      },
      mailTransport: {
        sendMail: async (mail) => {
          sent.push(mail);
          return {};
        },
      },
    });
    const result = await senders.email('branch@test', 'موضوع', 'نص');
    expect(result.ok).toBe(true);
    expect(sent[0]).toMatchObject({ from: 'hq@test', to: 'branch@test', subject: 'موضوع' });
  });

  it('surfaces HTTP failures as ok=false instead of throwing', async () => {
    const senders = createSenders({
      settings: {
        ...defaultNotifySettings(),
        webhook: { enabled: true, url: 'https://example.test/hook', secret: '' },
      },
      fetchImpl: async () => ({ ok: false, status: 500, text: async () => 'boom' }),
    });
    const result = await senders.webhook({ event: 'x' });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('500');
  });
});

describe('dispatchNotifications dedupe', () => {
  function fakeDb() {
    const deliveries: Array<Record<string, unknown>> = [];
    const twoDaysAgo = new Date(Date.now() - 48 * 3_600_000);
    const db = {
      branch: {
        findMany: vi.fn(async () => [
          { id: 'cc-br-001', code: 'RIY', nameEn: 'Riyadh', nameAr: 'الرياض' },
          { id: 'cc-br-002', code: 'JED', nameEn: 'Jeddah', nameAr: 'جدة' },
        ]),
        findFirst: vi.fn(async () => ({ id: 'cc-br-001', code: 'RIY', nameEn: 'Riyadh', nameAr: 'الرياض', isHq: true })),
      },
      replenishmentRequest: {
        findMany: vi.fn(async (args: any) => {
          const status = args?.where?.status;
          if (status === 'submitted') {
            return [{ requestNo: 'BR-REQ-OLD', branchId: 'cc-br-002', priority: 'critical', submittedAt: twoDaysAgo }];
          }
          return [];
        }),
      },
      purchaseOrder: { findMany: vi.fn(async () => []) },
      replenishmentPolicy: {
        findMany: vi.fn(async () => [
          {
            scopeType: 'company', scopeId: null, coverDays: 30, safetyMode: 'days', safetyDays: 3,
            serviceLevel: 0.95, branchLeadTimeDays: 2, salesWindowDays: 30, maxCoverDays: 45,
            nearExpiryDays: 90, minOrderQty: 0, orderMultipleOverride: null, autoSuggest: true,
          },
        ]),
      },
      $queryRaw: vi.fn(async () => []),
      notificationDelivery: {
        findFirst: vi.fn(async ({ where }: any) =>
          deliveries.find(
            (d) =>
              d.companyId === where.companyId &&
              d.channel === where.channel &&
              d.dedupeKey === where.dedupeKey &&
              d.recipient === where.recipient &&
              d.status === 'sent',
          ) ?? null,
        ),
        create: vi.fn(async ({ data }: any) => {
          deliveries.push(data);
          return data;
        }),
      },
    };
    return { db, deliveries };
  }

  it('sends each alert once per recipient and skips duplicates on the next dispatch', async () => {
    const { db, deliveries } = fakeDb();
    const settings: NotifySettings = {
      ...defaultNotifySettings(),
      webhook: { enabled: true, url: 'https://example.test/hook', secret: '' },
      events: {
        ...defaultNotifySettings().events,
        sla_breach: { whatsapp: false, email: false, webhook: true },
      },
    };
    const sentPayloads: Array<Record<string, unknown>> = [];
    const senders = {
      whatsapp: vi.fn(async () => ({ ok: true })),
      email: vi.fn(async () => ({ ok: true })),
      webhook: vi.fn(async (payload: Record<string, unknown>) => {
        sentPayloads.push(payload);
        return { ok: true };
      }),
    };
    const tenant = { companyId: 'cc-co-001', branchId: 'cc-br-001' };

    const first = await dispatchNotifications(db as never, tenant, { settings, senders });
    expect(first.sent).toBe(1);
    expect(first.failed).toBe(0);
    expect(sentPayloads[0]).toMatchObject({ type: 'sla_breach', requestNo: 'BR-REQ-OLD' });
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({ channel: 'webhook', status: 'sent', dedupeKey: 'sla:BR-REQ-OLD' });

    const second = await dispatchNotifications(db as never, tenant, { settings, senders });
    expect(second.sent).toBe(0);
    expect(second.skipped).toBe(1);
    expect(senders.webhook).toHaveBeenCalledTimes(1);
  });
});
