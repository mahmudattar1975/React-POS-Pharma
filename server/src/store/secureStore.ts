// Persists ZATCA onboarding material (CSID private key, certificate, secrets) and the invoice
// chain counter (ICV) to a local JSON file.
//
// SEC-09: the whole file is encrypted with AES-256-GCM when SECURE_STORE_KEY is configured (required
// in production). Without a key outside production, the original plaintext workflow is preserved
// for local development. See store/secretFile.ts for the envelope, migration and failure rules.
//
// A real HSM/KMS would still be needed to stop a compromised running process from using the key.
// SEC-07: the default file is server/data/<companyId>/<branchId>/zatca-state.json because the ICV is
// per device, not merely per company. ZATCA_STATE_FILE remains an explicit deployment-level override
// (it may be one file for a pinned one-tenant process), but every state written through this module
// is tagged with companyId/branchId/schemaVersion and verified on read, so one tenant cannot reuse
// another's CSID or invoice chain.
import type { TenantContext } from '../tenant.js';
import type { ZatcaIdentity } from './identity.js';
import { readSecretJson, writeSecretJson } from './secretFile.js';
import {
  DEFAULT_TENANT,
  readTenantObject,
  resolveTenant,
  resolveTenantFile,
  tagTenantRecord,
  TENANT_SCHEMA_VERSION,
  type TenantTags,
} from './tenantFile.js';

export interface StoredCsid {
  requestId: string;
  binarySecurityToken: string;
  secret: string;
  certificatePem: string;
  privateKeyPem: string;
  issuedAt: string;
}

export type ZatcaEnv = 'sandbox' | 'simulation' | 'production';
export type ZatcaMode = 'mock' | 'live';

export interface ZatcaState extends TenantTags {
  environment: ZatcaEnv;
  mode?: ZatcaMode;
  compliance?: StoredCsid;
  production?: StoredCsid;
  icv: number; // last-used Invoice Counter Value, increments per invoice on this device
  lastInvoiceHash: string; // PIH for the next invoice; "0" (base64 of a single zero byte) for the very first
  complianceCheck?: {
    passed: boolean;
    passedAt?: string;
    results: Array<{ name: string; status: string }>;
  };
  identity?: ZatcaIdentity;
}

// Base64 of a single zero byte - the chain root ZATCA expects before the first invoice on a device.
export const ZERO_INVOICE_HASH = Buffer.from([0]).toString('base64');

const EMPTY_STATE: ZatcaState = {
  environment: 'sandbox', // safe default - no real Fatoora OTP needed, see config.ts
  icv: 0,
  lastInvoiceHash: ZERO_INVOICE_HASH,
};

function stateFile(tenant: TenantContext): string {
  return resolveTenantFile(tenant, 'zatca-state.json', 'ZATCA_STATE_FILE', true).file;
}

async function io() {
  return {
    read: (file: string) => readSecretJson<ZatcaState>(file),
    write: (file: string, value: ZatcaState) => writeSecretJson(file, value),
  };
}

export async function loadState(tenant?: TenantContext): Promise<ZatcaState> {
  const scope = resolveTenant(tenant);
  const fileIO = await io();
  let parsed = await readTenantObject<ZatcaState>(scope.tenant, 'zatca-state.json', {
    envName: 'ZATCA_STATE_FILE',
    branchScoped: true,
    io: fileIO,
    tag: scope.scoped,
  });

  if (parsed === null) {
    parsed = scope.scoped ? tagTenantRecord(EMPTY_STATE, scope.tenant) : { ...EMPTY_STATE };
    await fileIO.write(stateFile(scope.tenant), parsed);
  }

  return { ...EMPTY_STATE, ...parsed };
}

export async function saveState(state: ZatcaState, tenant?: TenantContext): Promise<void> {
  const scope = resolveTenant(tenant);
  const fileIO = await io();
  const value = scope.scoped ? tagTenantRecord(state, scope.tenant) : state;
  await fileIO.write(stateFile(scope.tenant), value);
}

export async function getEnvironment(tenant?: TenantContext): Promise<ZatcaEnv> {
  return (await loadState(tenant)).environment;
}

// Switching environment also clears any CSID material from a different environment - a
// compliance/production CSID issued against `sandbox` is meaningless (and will be rejected) if
// sent to `simulation`, so carrying it over silently would just produce confusing auth failures
// later instead of a clear "you need to onboard again" state right when the switch happens.
export async function setEnvironment(environment: ZatcaEnv, tenant?: TenantContext): Promise<void> {
  const state = await loadState(tenant);
  if (state.environment !== environment) {
    state.environment = environment;
    state.compliance = undefined;
    state.complianceCheck = undefined;
    state.production = undefined;
    state.icv = 0;
    state.lastInvoiceHash = EMPTY_STATE.lastInvoiceHash;
  }
  await saveState(state, tenant);
}

export async function getMode(tenant?: TenantContext): Promise<ZatcaMode> {
  const state = await loadState(tenant);
  return state.mode ?? ((process.env.ZATCA_MODE as ZatcaMode) ?? 'live');
}

// Switching mode clears any CSID material from the other mode - a mock CSID is meaningless against
// live ZATCA and vice versa, so carrying it over would only produce confusing failures later.
export async function setMode(mode: ZatcaMode, tenant?: TenantContext): Promise<void> {
  const state = await loadState(tenant);
  if ((state.mode ?? 'live') !== mode) {
    state.mode = mode;
    state.compliance = undefined;
    state.complianceCheck = undefined;
    state.production = undefined;
    state.icv = 0;
    state.lastInvoiceHash = EMPTY_STATE.lastInvoiceHash;
  } else {
    state.mode = mode;
  }
  await saveState(state, tenant);
}

export async function nextInvoiceCounter(tenant?: TenantContext): Promise<{ icv: number; previousHash: string }> {
  const state = await loadState(tenant);
  return { icv: state.icv + 1, previousHash: state.lastInvoiceHash };
}

export async function recordInvoice(
  icv: number,
  invoiceHashBase64: string,
  tenant?: TenantContext,
): Promise<void> {
  const state = await loadState(tenant);
  state.icv = icv;
  state.lastInvoiceHash = invoiceHashBase64;
  await saveState(state, tenant);
}

export { DEFAULT_TENANT, TENANT_SCHEMA_VERSION };
