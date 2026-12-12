import 'dotenv/config';
import type { TenantContext } from './tenant.js';
import {
  loadState,
  setEnvironment,
  setMode,
  type ZatcaEnv,
  type ZatcaMode,
} from './store/secureStore.js';
import type { RsdMode } from './rsd/types.js';

export type { ZatcaEnv, ZatcaMode };

// Base URLs per ZATCA's e-invoicing gateway. VERIFY these against ZATCA's current developer
// documentation before relying on them - ZATCA has restructured these paths across spec versions.
//
// `sandbox` (ZATCA's public "developer portal") is the one worth starting with: it's designed for
// exactly this - testing an integration's mechanics with no real Fatoora account or OTP required
// (ZATCA documents a fixed test OTP for it). `simulation` and `production` both need a real
// business's actual onboarding credentials.
export const ZATCA_BASE_URLS: Record<ZatcaEnv, string> = {
  sandbox: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal',
  simulation: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation',
  production: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core',
};

// SEC-07: environment/mode are TENANT state in store/secureStore.ts. The old module-global cache is
// deliberately gone: updating one company must never change another company's CSID chain or the
// gateway this process uses for that company. These getters now expose only the deployment seed
// (.env) for health checks/legacy callers; request paths use getZatcaRuntime(tenant).
let stateError: unknown = null;
const stateReady = loadState()
  .then(() => undefined)
  .catch((err) => {
    // Do not turn a secret-file/key failure into an unhandled rejection at import time. The startup
    // gate in index.ts throws first; the getters here fail closed if a request is made anyway.
    stateError = err;
  });

// Deployment-wide RSD seed only. settings.ts sets this for a single-tenant boot so legacy sync
// helpers see the same mode as the saved default-tenant settings; per-request code always resolves
// rsd/settings.ts instead of reading process.env.
let defaultRsdModeOverride: RsdMode | null = null;

// Only initRsdSettings() may set this, once, for the single-tenant boot path. It is a mode seed for
// legacy synchronous helpers; credentials and endpoints are NEVER copied into process.env.
export function setDefaultRsdModeForLegacy(mode: RsdMode): void {
  defaultRsdModeOverride = mode;
}

export function getDefaultRsdModeForLegacy(): RsdMode | null {
  return defaultRsdModeOverride;
}

export async function getZatcaRuntime(tenant?: TenantContext): Promise<{ environment: ZatcaEnv; mode: ZatcaMode }> {
  const state = await loadState(tenant);
  return {
    environment: state.environment,
    mode: state.mode ?? ((process.env.ZATCA_MODE as ZatcaMode) ?? 'live'),
  };
}

export const config = {
  port: Number(process.env.PORT ?? 4300),
  async ready() {
    await stateReady;
    if (stateError) throw stateError;
  },
  // Seed values. Tenant-specific reads use getZatcaRuntime(tenant) or loadState(tenant).
  get zatcaEnv(): ZatcaEnv {
    if (stateError) throw stateError;
    return (process.env.ZATCA_ENV as ZatcaEnv) ?? 'sandbox';
  },
  async setZatcaEnv(env: ZatcaEnv, tenant?: TenantContext) {
    await setEnvironment(env, tenant);
  },
  get zatcaMode(): ZatcaMode {
    if (stateError) throw stateError;
    return (process.env.ZATCA_MODE as ZatcaMode) ?? 'live';
  },
  async setZatcaMode(mode: ZatcaMode, tenant?: TenantContext) {
    await setMode(mode, tenant);
  },
  get zatcaBaseUrl() {
    return ZATCA_BASE_URLS[this.zatcaEnv];
  },
  // Seed values only: the seller/device identity is stored in data/<tenant>/zatca-state.json and
  // edited in Settings > ZATCA > Company & Device (see store/identity.ts). These are read once, when
  // that tenant's stored identity is first created, so an existing `.env`-based installation keeps
  // working.
  seller: {
    nameEn: process.env.ZATCA_SELLER_NAME_EN ?? '',
    nameAr: process.env.ZATCA_SELLER_NAME_AR ?? '',
    vatNumber: process.env.ZATCA_VAT_NUMBER ?? '',
    crNumber: process.env.ZATCA_CR_NUMBER ?? '',
    street: process.env.ZATCA_STREET ?? '',
    city: process.env.ZATCA_CITY ?? '',
    postalCode: process.env.ZATCA_POSTAL_CODE ?? '',
    district: process.env.ZATCA_DISTRICT ?? '',
    country: process.env.ZATCA_COUNTRY ?? 'SA',
  },
  csr: {
    organizationUnit: process.env.ZATCA_CSR_ORGANIZATION_UNIT ?? '',
    // `1-<solution>|2-<release>|3-<uuid>` - parsed into the device identity's individual parts.
    serialNumber: process.env.ZATCA_CSR_SERIAL_NUMBER ?? '',
    invoiceType: process.env.ZATCA_CSR_INVOICE_TYPE ?? '1100',
  },
  erp: {
    baseUrl: process.env.ERP_API_BASE_URL ?? 'http://localhost:5000',
    serviceUserId: process.env.ERP_SERVICE_USER_ID ?? '',
    servicePassword: process.env.ERP_SERVICE_PASSWORD ?? '',
    storeNo: Number(process.env.ERP_STORE_NO ?? 0),
  },
};
