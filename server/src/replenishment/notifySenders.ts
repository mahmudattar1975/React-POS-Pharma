// Phase 5: channel senders for replenishment notifications.
//
// WhatsApp uses the official Cloud API over plain fetch (no SDK dependency): a text message
// inside the 24h customer-service window, or an approved template message when a templateName is
// configured (required for proactive business-initiated messages outside that window).
// Email goes through nodemailer SMTP. Webhook is a generic signed JSON POST for integrations.
import nodemailer from 'nodemailer';
import type { NotifySettings } from './notifySettings.js';
import type { ReplenishmentNotification } from './notifications.js';

export interface SendResult {
  ok: boolean;
  error?: string;
}

export interface NotifySenders {
  whatsapp(to: string, text: string): Promise<SendResult>;
  email(to: string, subject: string, text: string): Promise<SendResult>;
  webhook(payload: Record<string, unknown>): Promise<SendResult>;
}

type FetchImpl = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export function createSenders(args: {
  settings: NotifySettings;
  fetchImpl?: FetchImpl;
  mailTransport?: { sendMail(mail: Record<string, unknown>): Promise<unknown> };
}): NotifySenders {
  const { settings } = args;
  const doFetch: FetchImpl = args.fetchImpl ?? ((url, init) => fetch(url, init));

  return {
    async whatsapp(to, text) {
      const cfg = settings.whatsapp;
      if (!cfg.accessToken || !cfg.phoneNumberId) {
        return { ok: false, error: 'WhatsApp access token / phone number ID is not configured.' };
      }
      const version = cfg.apiVersion ? `v${cfg.apiVersion.replace(/^v/, '')}` : 'v21.0';
      const body = cfg.templateName
        ? {
            messaging_product: 'whatsapp',
            to,
            type: 'template',
            template: {
              name: cfg.templateName,
              language: { code: cfg.templateLanguage || 'ar' },
              components: [{ type: 'body', parameters: [{ type: 'text', text }] }],
            },
          }
        : {
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { body: text },
          };
      try {
        const res = await doFetch(`https://graph.facebook.com/${version}/${cfg.phoneNumberId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const detail = (await res.text()).slice(0, 300);
          return { ok: false, error: `WhatsApp API ${res.status}: ${detail}` };
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async email(to, subject, text) {
      const cfg = settings.email;
      if (!cfg.host || !cfg.from) {
        return { ok: false, error: 'SMTP host / from address is not configured.' };
      }
      try {
        const transport =
          args.mailTransport ??
          nodemailer.createTransport({
            host: cfg.host,
            port: cfg.port,
            secure: cfg.secure,
            auth: cfg.username ? { user: cfg.username, pass: cfg.password } : undefined,
          });
        await transport.sendMail({ from: cfg.from, to, subject, text });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async webhook(payload) {
      const cfg = settings.webhook;
      if (!cfg.url) return { ok: false, error: 'Webhook URL is not configured.' };
      try {
        const res = await doFetch(cfg.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(cfg.secret ? { 'X-Webhook-Secret': cfg.secret } : {}),
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) return { ok: false, error: `Webhook responded ${res.status}.` };
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
  };
}

export function webhookPayload(
  notification: ReplenishmentNotification,
  message: { subject: string; text: string },
): Record<string, unknown> {
  return {
    event: 'replenishment.notification',
    type: notification.type,
    severity: notification.severity,
    branchId: notification.branchId,
    requestNo: notification.requestNo,
    poNo: notification.poNo,
    itemName: notification.itemName,
    ageHours: notification.ageHours,
    expectedDate: notification.expectedDate,
    subject: message.subject,
    text: message.text,
    sentAt: new Date().toISOString(),
  };
}
