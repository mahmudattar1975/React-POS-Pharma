// Runtime-editable RSD settings for Settings > RSD.
//
// `server/.env` stays the seed: it is what a fresh installation uses. Once the panel saves, the
// values live in server/data/<companyId>/rsd-settings.json. They are resolved per request from that
// tenant-scoped store and are NEVER pushed into process.env, so one company cannot change another
// company's credentials, environment or mode. The browser only receives booleans such as
// `hasPassword` / `credentialsConfigured`; the password is never returned.
//
// SEC-09: with SECURE_STORE_KEY configured (required in production) the whole file is an AES-256-GCM
// envelope, so the username/password pair is never plaintext on disk. Without a key outside
// production, the original plaintext workflow is preserved for local development. See
// store/secretFile.ts for the migration and failure rules.
import type { TenantContext } from '../tenant.js';
import {
  DEFAULT_TENANT,
  readTenantObject,
  resolveTenant,
  writeTenantObject,
} from '../store/tenantFile.js';
import { readSecretJson, writeSecretJson } from '../store/secretFile.js';
import { setDefaultRsdModeForLegacy } from '../config.js';
import {
  getRsdConfig,
  getRsdEnvironment,
  getRsdMode,
  getRsdUrls,
  type RsdConfig,
} from './config.js';
import { badRequest } from './errors.js';
import type { RsdEnvironment, RsdMode } from './types.js';
import { applyBranchGln, normalizeBranchGln } from './branchGln.js';

const FILENAME = 'rsd-settings.json';

export interface RsdEnvSettings {
  gln: string;
  username: string;
  password: string;
  saleUrl: string;
  cancelUrl: string;
}

export interface RsdStoredSettings {
  mode: RsdMode;
  environment: RsdEnvironment;
  test: RsdEnvSettings;
  production: RsdEnvSettings;
  directToGln: string;
  directPrescriptionId: string;
  updatedAt: string;
}

// What the browser is allowed to see. Deliberately no password field.
export interface RsdSettingsView {
  mode: RsdMode;
  environment: RsdEnvironment;
  gln: string;
  username: string;
  hasPassword: boolean;
  credentialsConfigured: boolean;
  saleUrl: string;
  cancelUrl: string;
  directToGln: string;
  directPrescriptionId: string;
  // 'stored' once the panel has saved; 'env' means the values still come from server/.env.
  source: 'stored' | 'env';
  // Phase 4.2: where the effective GLN came from. 'branch' means the terminal branch's registered
  // GS1 location wins over the company value; the panel must not present it as editable company data.
  glnSource: 'branch' | 'stored' | 'env';
}

export interface RsdSettingsUpdate {
  mode?: string;
  environment?: string;
  gln?: string;
  username?: string;
  // Blank/absent keeps the stored password: the UI never receives it back, so an empty box must
  // not wipe a working credential.
  password?: string;
  saleUrl?: string;
  cancelUrl?: string;
  directToGln?: string;
  directPrescriptionId?: string;
}

const ENVIRONMENTS: RsdEnvironment[] = ['test', 'production'];

const io = {
  read: (file: string) => readSecretJson<Partial<RsdStoredSettings>>(file),
  write: (file: string, value: Partial<RsdStoredSettings>) => writeSecretJson(file, value),
};

function envPrefix(environment: RsdEnvironment): string {
  return environment === 'production' ? 'RSD_PROD' : 'RSD_TEST';
}

function currentEnvSettings(environment: RsdEnvironment): RsdEnvSettings {
  const prefix = envPrefix(environment);
  const urls = getRsdUrls(environment);
  return {
    gln: (process.env[`${prefix}_GLN`] ?? '').trim(),
    username: (process.env[`${prefix}_USERNAME`] ?? '').trim(),
    password: process.env[`${prefix}_PASSWORD`] ?? '',
    saleUrl: urls.saleUrl,
    cancelUrl: urls.cancelUrl,
  };
}

function seedSettings(): RsdStoredSettings {
  const config = getRsdConfig();
  return {
    mode: getRsdMode(),
    environment: getRsdEnvironment(),
    test: currentEnvSettings('test'),
    production: currentEnvSettings('production'),
    directToGln: config.directToGln,
    directPrescriptionId: config.directPrescriptionId,
    updatedAt: new Date(0).toISOString(),
  };
}

export async function loadStoredSettings(tenant?: TenantContext): Promise<RsdStoredSettings | null> {
  // A missing file means "no saved overrides yet" and falls back to the .env seed. A wrong key,
  // tampered envelope or foreign tenant tag must throw: silently falling back could point the
  // adapter at a different credential/environment than the one the operator saved.
  const scope = resolveTenant(tenant);
  const parsed = await readTenantObject<Partial<RsdStoredSettings>>(scope.tenant, FILENAME, {
    envName: 'RSD_SETTINGS_FILE',
    io,
    tag: scope.scoped,
  });
  if (!parsed || typeof parsed !== 'object') return null;

  const base = seedSettings();
  for (const environment of ENVIRONMENTS) {
    const block = parsed[environment];
    if (block && typeof block === 'object') {
      base[environment] = { ...base[environment], ...block };
    }
  }
  return {
    ...base,
    mode: parsed.mode === 'live' ? 'live' : parsed.mode === 'mock' ? 'mock' : base.mode,
    environment:
      parsed.environment === 'production'
        ? 'production'
        : parsed.environment === 'test'
          ? 'test'
          : base.environment,
    directToGln: typeof parsed.directToGln === 'string' ? parsed.directToGln : base.directToGln,
    directPrescriptionId:
      typeof parsed.directPrescriptionId === 'string'
        ? parsed.directPrescriptionId
        : base.directPrescriptionId,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt,
  };
}

// Build the adapter's config from the effective settings instead of reading global process.env.
export function configFromStored(stored: RsdStoredSettings | null): RsdConfig {
  const config = getRsdConfig();
  if (!stored) return config;
  const active = stored[stored.environment];
  return {
    mode: stored.mode,
    environment: stored.environment,
    gln: active.gln,
    username: active.username,
    password: active.password,
    saleUrl: active.saleUrl,
    cancelUrl: active.cancelUrl,
    timeoutMs: config.timeoutMs,
    directToGln: stored.directToGln,
    directPrescriptionId: stored.directPrescriptionId,
  };
}

export async function resolveRsdConfig(tenant?: TenantContext): Promise<RsdConfig> {
  return configFromStored(await loadStoredSettings(tenant));
}

// Called once at server start, before routes are mounted. A missing file leaves the .env seed in
// place. Only the legacy single-tenant boot path publishes the saved MODE to synchronous helpers;
// no credential, URL or environment is written back into process.env.
export async function initRsdSettings(tenant?: TenantContext): Promise<void> {
  const scope = resolveTenant(tenant);
  const stored = await loadStoredSettings(tenant);
  if (stored && scope.tenant.companyId === DEFAULT_TENANT.companyId) {
    setDefaultRsdModeForLegacy(stored.mode);
  }
}

export async function getRsdSettingsView(
  tenant?: TenantContext,
  branchGln?: string | null,
): Promise<RsdSettingsView> {
  const stored = await loadStoredSettings(tenant);
  const config = applyBranchGln(configFromStored(stored), branchGln);
  return {
    mode: config.mode,
    environment: config.environment,
    gln: config.gln,
    username: config.username,
    hasPassword: Boolean(config.password),
    credentialsConfigured: Boolean(config.gln && config.username && config.password),
    saleUrl: config.saleUrl,
    cancelUrl: config.cancelUrl,
    directToGln: config.directToGln,
    directPrescriptionId: config.directPrescriptionId,
    source: stored ? 'stored' : 'env',
    glnSource: normalizeBranchGln(branchGln) ? 'branch' : stored ? 'stored' : 'env',
  };
}

function clean(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

export async function updateRsdSettings(
  raw: RsdSettingsUpdate,
  tenant?: TenantContext,
  branchGln?: string | null,
): Promise<RsdSettingsView> {
  const scope = resolveTenant(tenant);
  const existing = await loadStoredSettings(tenant);
  const current = configFromStored(existing);
  const branchGlnValue = normalizeBranchGln(branchGln);
  const base: RsdStoredSettings = existing ?? {
    ...seedSettings(),
    test: currentEnvSettings('test'),
    production: currentEnvSettings('production'),
    directToGln: current.directToGln,
    directPrescriptionId: current.directPrescriptionId,
  };

  const mode: RsdMode = raw.mode === 'live' ? 'live' : raw.mode === 'mock' ? 'mock' : base.mode;
  const environment: RsdEnvironment =
    raw.environment === 'production'
      ? 'production'
      : raw.environment === 'test'
        ? 'test'
        : base.environment;
  const active = base[environment];
  const password = typeof raw.password === 'string' && raw.password.trim() !== ''
    ? raw.password
    : active.password;
  const nextBlock: RsdEnvSettings = {
    // Phase 4.2: when this terminal's branch supplies the GLN, saving other settings must NOT copy
    // that branch GLN into the company store - otherwise another branch with no GLN of its own
    // would start reporting under the wrong location. The company value is preserved untouched.
    gln: branchGlnValue ? active.gln : clean(raw.gln, active.gln),
    username: clean(raw.username, active.username),
    password,
    saleUrl: clean(raw.saleUrl, active.saleUrl),
    cancelUrl: clean(raw.cancelUrl, active.cancelUrl),
  };

  // Keep the stricter rule from this repo: a saved setting must never become a way to put HTTP
  // Basic credentials on the wire in clear text. The adapter also refuses at send time, but an
  // insecure value should not be persisted in the first place.
  if (environment === 'production' &&
      (!nextBlock.saleUrl.startsWith('https://') || !nextBlock.cancelUrl.startsWith('https://'))) {
    throw badRequest(
      'Production RSD endpoints must use https://; refusing plain HTTP.',
      'rsd_insecure_endpoint',
    );
  }

  const next: RsdStoredSettings = {
    ...base,
    mode,
    environment,
    test: environment === 'test' ? nextBlock : base.test,
    production: environment === 'production' ? nextBlock : base.production,
    directToGln: clean(raw.directToGln, base.directToGln) || base.directToGln,
    directPrescriptionId:
      clean(raw.directPrescriptionId, base.directPrescriptionId) || base.directPrescriptionId,
    updatedAt: new Date().toISOString(),
  };

  await writeTenantObject(scope.tenant, FILENAME, next, {
    envName: 'RSD_SETTINGS_FILE',
    io,
    tag: scope.scoped,
  });
  return getRsdSettingsView(tenant, branchGln);
}
