// Phase 5 replenishment notifications: tenant settings held server-side (Settings panel).
//
// Follows the RSD settings pattern exactly: values live in server/data/<companyId>/
// notify-settings.json, encrypted as an AES-256-GCM envelope when SECURE_STORE_KEY is set, and
// the browser only ever receives booleans (hasWhatsappToken …) — secrets are write-only over the
// API, and a blank secret field on save keeps the stored credential.
import type { TenantContext } from '../tenant.js';
import { resolveTenant, readTenantObject, writeTenantObject } from '../store/tenantFile.js';
import { readSecretJson, writeSecretJson } from '../store/secretFile.js';
import { badRequest, integer, object, text } from '../validation/common.js';
import type { ReplenishmentNotification } from './notifications.js';

const FILENAME = 'notify-settings.json';

export type NotifyChannel = 'whatsapp' | 'email' | 'webhook';
export type NotifyEventType = ReplenishmentNotification['type'];

export interface ChannelEventToggle {
  whatsapp: boolean;
  email: boolean;
  webhook: boolean;
}

export interface BranchRecipients {
  branchId: string;
  whatsapp: string[];
  emails: string[];
}

export interface NotifySettings {
  whatsapp: {
    enabled: boolean;
    accessToken: string;
    phoneNumberId: string;
    apiVersion: string;
    templateName: string;
    templateLanguage: string;
  };
  email: {
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    username: string;
    password: string;
    from: string;
  };
  webhook: {
    enabled: boolean;
    url: string;
    secret: string;
  };
  events: Record<NotifyEventType, ChannelEventToggle>;
  hqRecipients: { whatsapp: string[]; emails: string[] };
  branchRecipients: BranchRecipients[];
  updatedAt: string;
}

export interface NotifySettingsView {
  whatsapp: Omit<NotifySettings['whatsapp'], 'accessToken'> & { hasAccessToken: boolean };
  email: Omit<NotifySettings['email'], 'password'> & { hasPassword: boolean };
  webhook: Omit<NotifySettings['webhook'], 'secret'> & { hasSecret: boolean };
  events: NotifySettings['events'];
  hqRecipients: NotifySettings['hqRecipients'];
  branchRecipients: NotifySettings['branchRecipients'];
  updatedAt: string;
}

const EVENT_TYPES: NotifyEventType[] = ['sla_breach', 'po_overdue', 'request_decided', 'low_cover'];

export function defaultNotifySettings(): NotifySettings {
  const off: ChannelEventToggle = { whatsapp: false, email: false, webhook: false };
  return {
    whatsapp: { enabled: false, accessToken: '', phoneNumberId: '', apiVersion: 'v21.0', templateName: '', templateLanguage: 'ar' },
    email: { enabled: false, host: '', port: 587, secure: false, username: '', password: '', from: '' },
    webhook: { enabled: false, url: '', secret: '' },
    events: {
      sla_breach: { ...off },
      po_overdue: { ...off },
      request_decided: { ...off },
      low_cover: { ...off },
    },
    hqRecipients: { whatsapp: [], emails: [] },
    branchRecipients: [],
    updatedAt: new Date(0).toISOString(),
  };
}

const io = {
  read: (file: string) => readSecretJson<Partial<NotifySettings>>(file),
  write: (file: string, value: NotifySettings) => writeSecretJson(file, value),
};

type StoredNotify = Partial<NotifySettings>;

export async function loadNotifySettings(tenant?: TenantContext): Promise<NotifySettings> {
  const scope = resolveTenant(tenant);
  const parsed = await readTenantObject<StoredNotify>(scope.tenant, FILENAME, {
    envName: 'NOTIFY_SETTINGS_FILE',
    io,
    tag: scope.scoped,
  });
  const base = defaultNotifySettings();
  if (!parsed || typeof parsed !== 'object') return base;
  return {
    whatsapp: { ...base.whatsapp, ...(parsed.whatsapp ?? {}) },
    email: { ...base.email, ...(parsed.email ?? {}) },
    webhook: { ...base.webhook, ...(parsed.webhook ?? {}) },
    events: {
      sla_breach: { ...base.events.sla_breach, ...(parsed.events?.sla_breach ?? {}) },
      po_overdue: { ...base.events.po_overdue, ...(parsed.events?.po_overdue ?? {}) },
      request_decided: { ...base.events.request_decided, ...(parsed.events?.request_decided ?? {}) },
      low_cover: { ...base.events.low_cover, ...(parsed.events?.low_cover ?? {}) },
    },
    hqRecipients: {
      whatsapp: parsed.hqRecipients?.whatsapp ?? [],
      emails: parsed.hqRecipients?.emails ?? [],
    },
    branchRecipients: parsed.branchRecipients ?? [],
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt,
  };
}

async function saveNotifySettings(settings: NotifySettings, tenant?: TenantContext): Promise<void> {
  const scope = resolveTenant(tenant);
  await writeTenantObject(scope.tenant, FILENAME, settings, {
    envName: 'NOTIFY_SETTINGS_FILE',
    io,
    tag: scope.scoped,
  });
}

export function toNotifyView(settings: NotifySettings): NotifySettingsView {
  return {
    whatsapp: {
      enabled: settings.whatsapp.enabled,
      phoneNumberId: settings.whatsapp.phoneNumberId,
      apiVersion: settings.whatsapp.apiVersion,
      templateName: settings.whatsapp.templateName,
      templateLanguage: settings.whatsapp.templateLanguage,
      hasAccessToken: Boolean(settings.whatsapp.accessToken),
    },
    email: {
      enabled: settings.email.enabled,
      host: settings.email.host,
      port: settings.email.port,
      secure: settings.email.secure,
      username: settings.email.username,
      from: settings.email.from,
      hasPassword: Boolean(settings.email.password),
    },
    webhook: {
      enabled: settings.webhook.enabled,
      url: settings.webhook.url,
      hasSecret: Boolean(settings.webhook.secret),
    },
    events: settings.events,
    hqRecipients: settings.hqRecipients,
    branchRecipients: settings.branchRecipients,
    updatedAt: settings.updatedAt,
  };
}

export async function getNotifySettingsView(tenant?: TenantContext): Promise<NotifySettingsView> {
  return toNotifyView(await loadNotifySettings(tenant));
}

/** WhatsApp Cloud API wants digits only (no +, spaces or dashes), 8–15 digits (E.164 w/o +). */
export function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

function cleanPhoneList(values: unknown, field: string): string[] {
  if (values === undefined || values === null) return [];
  if (!Array.isArray(values)) throw badRequest(`${field} must be an array of phone numbers.`);
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string') throw badRequest(`${field} entries must be strings.`);
    const phone = normalizePhone(value);
    if (phone && (phone.length < 8 || phone.length > 15)) {
      throw badRequest(`${field} entry "${value}" is not a valid phone number.`);
    }
    if (phone && !out.includes(phone)) out.push(phone);
  }
  return out;
}

function cleanEmailList(values: unknown, field: string): string[] {
  if (values === undefined || values === null) return [];
  if (!Array.isArray(values)) throw badRequest(`${field} must be an array of email addresses.`);
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string') throw badRequest(`${field} entries must be strings.`);
    const email = value.trim().toLowerCase();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw badRequest(`${field} entry "${value}" is not a valid email address.`);
    }
    if (email && !out.includes(email)) out.push(email);
  }
  return out;
}

function bool(value: unknown): boolean {
  return value === true;
}

/**
 * Validate + merge an update over the stored settings. Blank secret fields keep the stored
 * credential (the UI never receives secrets back, so an empty box must not wipe them).
 */
export async function updateNotifySettings(
  body: unknown,
  tenant?: TenantContext,
): Promise<NotifySettingsView> {
  const input = object(body);
  const current = await loadNotifySettings(tenant);
  const next: NotifySettings = structuredClone(current);

  const wa = object(input.whatsapp ?? {});
  if (wa.enabled !== undefined) next.whatsapp.enabled = bool(wa.enabled);
  if (typeof wa.accessToken === 'string' && wa.accessToken.trim()) next.whatsapp.accessToken = wa.accessToken.trim();
  if (typeof wa.phoneNumberId === 'string') next.whatsapp.phoneNumberId = wa.phoneNumberId.trim();
  if (typeof wa.apiVersion === 'string' && wa.apiVersion.trim()) next.whatsapp.apiVersion = wa.apiVersion.trim().replace(/^v/, '');
  if (typeof wa.templateName === 'string') next.whatsapp.templateName = wa.templateName.trim();
  if (typeof wa.templateLanguage === 'string' && wa.templateLanguage.trim()) next.whatsapp.templateLanguage = wa.templateLanguage.trim();

  const em = object(input.email ?? {});
  if (em.enabled !== undefined) next.email.enabled = bool(em.enabled);
  if (typeof em.host === 'string') next.email.host = em.host.trim();
  if (em.port !== undefined && em.port !== null && em.port !== '') next.email.port = integer(em.port, 'email.port', 1, 65535);
  if (em.secure !== undefined) next.email.secure = bool(em.secure);
  if (typeof em.username === 'string') next.email.username = em.username.trim();
  if (typeof em.password === 'string' && em.password) next.email.password = em.password;
  if (typeof em.from === 'string') next.email.from = em.from.trim();

  const wh = object(input.webhook ?? {});
  if (wh.enabled !== undefined) next.webhook.enabled = bool(wh.enabled);
  if (typeof wh.url === 'string') {
    const url = wh.url.trim();
    if (url && !/^https?:\/\//i.test(url)) throw badRequest('webhook.url must start with http(s)://.');
    next.webhook.url = url;
  }
  if (typeof wh.secret === 'string' && wh.secret) next.webhook.secret = wh.secret;

  if (input.events !== undefined) {
    const events = object(input.events);
    for (const type of EVENT_TYPES) {
      const toggle = events[type];
      if (toggle === undefined) continue;
      const t = object(toggle);
      next.events[type] = {
        whatsapp: t.whatsapp === undefined ? next.events[type].whatsapp : bool(t.whatsapp),
        email: t.email === undefined ? next.events[type].email : bool(t.email),
        webhook: t.webhook === undefined ? next.events[type].webhook : bool(t.webhook),
      };
    }
  }

  if (input.hqRecipients !== undefined) {
    const hq = object(input.hqRecipients);
    next.hqRecipients = {
      whatsapp: cleanPhoneList(hq.whatsapp, 'hqRecipients.whatsapp'),
      emails: cleanEmailList(hq.emails, 'hqRecipients.emails'),
    };
  }

  if (input.branchRecipients !== undefined) {
    if (!Array.isArray(input.branchRecipients)) throw badRequest('branchRecipients must be an array.');
    next.branchRecipients = input.branchRecipients.map((raw, index) => {
      const entry = object(raw);
      return {
        branchId: text(entry.branchId, `branchRecipients[${index}].branchId`, 100),
        whatsapp: cleanPhoneList(entry.whatsapp, `branchRecipients[${index}].whatsapp`),
        emails: cleanEmailList(entry.emails, `branchRecipients[${index}].emails`),
      };
    });
  }

  next.updatedAt = new Date().toISOString();
  await saveNotifySettings(next, tenant);
  return toNotifyView(next);
}

/** Arabic-first message body for one notification, used by every channel. */
export function messageFor(
  notification: ReplenishmentNotification,
  branchLabel: string,
): { subject: string; text: string } {
  const branch = notification.branchId ? ` (${branchLabel})` : '';
  switch (notification.type) {
    case 'sla_breach':
      return {
        subject: `تنبيه توريد: تأخر مراجعة الطلب ${notification.requestNo ?? ''}`,
        text: `تنبيه توريد: الطلب ${notification.requestNo ?? ''}${branch} تجاوز مهلة المراجعة المطلوبة منذ ${notification.ageHours ?? '?'} ساعة. يرجى مراجعته من صندوق طلبات الفروع.`,
      };
    case 'po_overdue':
      return {
        subject: `تنبيه توريد: أمر الشراء ${notification.poNo ?? ''} متأخر`,
        text: `تنبيه توريد: أمر الشراء ${notification.poNo ?? ''} تجاوز موعد التسليم المتوقع (${notification.expectedDate ?? ''}) ولم يُستلم بعد.`,
      };
    case 'request_decided':
      return {
        subject: `تحديث طلب التوريد ${notification.requestNo ?? ''}`,
        text: `تحديث طلب التوريد ${notification.requestNo ?? ''}: الحالة الآن ${notification.itemName ?? ''}${branch}. تابع التفاصيل من شاشة النواقص والطلب.`,
      };
    case 'low_cover':
      return {
        subject: `تنبيه مخزون: تغطية حرجة — ${notification.itemName ?? ''}`,
        text: `تنبيه مخزون: الصنف ${notification.itemName ?? ''} وصل لتغطية حرجة${branch}. افتح شاشة النواقص والطلب لمراجعة الاقتراح.`,
      };
  }
}

export function anyChannelEnabled(settings: NotifySettings): boolean {
  return settings.whatsapp.enabled || settings.email.enabled || settings.webhook.enabled;
}
