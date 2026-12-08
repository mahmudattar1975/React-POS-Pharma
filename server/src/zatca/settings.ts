// Read/write model for Settings > ZATCA > Company & Device. Kept separate from the routes so the
// shape the frontend consumes is one explicit interface, and from store/identity.ts so the stored
// fields and the derived/read-only presentation can evolve independently.
import type { TenantContext } from '../tenant.js';
import { loadState, type ZatcaEnv } from '../store/secureStore.js';
import {
  deriveIdentity,
  loadIdentity,
  missingConfiguredFields,
  normalizeIdentityInput,
  saveIdentity,
  type DerivedIdentity,
  type DeviceIdentity,
  type SellerIdentity,
} from '../store/identity.js';
import { describeCsid, type CsidSummary } from './csidStatus.js';
import { prisma } from '../db/prisma.js';
import { resolveSellerForTenant } from './branchIdentity.js';

export interface ZatcaSettings {
  seller: SellerIdentity;
  device: DeviceIdentity;
  // Phase 4.1: which seller pair the next invoice/CSR will actually use. The editable fields below
  // always describe the stored company identity; when `source` is 'branch' the branch master's
  // VAT/CR override them, so the panel can label the inherited fields instead of implying they are
  // the values on the document.
  branchIdentity: {
    source: 'branch' | 'company';
    branchId?: string;
    missing: string[];
  };
  // Read-only values the server will actually put in the CSR / EGS serial, so the UI never has to
  // re-implement the format and drift from it.
  derived: DerivedIdentity;
  // 'env' = first run, values seeded from .env and not yet reviewed/saved by the user.
  source: 'stored' | 'env';
  configured: boolean;
  missing: string[];
  environment: ZatcaEnv;
  csid: {
    compliance?: CsidSummary;
    production?: CsidSummary;
  };
}

export interface ZatcaSettingsUpdate extends ZatcaSettings {
  // True when the CSR-relevant identity changed while a CSID existed, so the old certificate and
  // invoice chain were cleared and onboarding has to be repeated.
  csidsCleared: boolean;
}

export async function getZatcaSettings(tenant?: TenantContext): Promise<ZatcaSettings> {
  // Sequential, not Promise.all: `loadIdentity` may CREATE the stored identity (first run), and the
  // state file is written non-atomically - a concurrent read could catch a half-written file.
  const { identity, source } = await loadIdentity(tenant);
  const state = await loadState(tenant);
  const missing = missingConfiguredFields(identity);
  const branchSeller = await resolveSellerForTenant(identity.seller, prisma, tenant);
  return {
    seller: identity.seller,
    device: identity.device,
    branchIdentity: {
      source: branchSeller.source,
      ...(branchSeller.branchId ? { branchId: branchSeller.branchId } : {}),
      missing: branchSeller.missing,
    },
    derived: deriveIdentity(identity.device),
    source,
    configured: missing.length === 0,
    missing,
    environment: state.environment,
    csid: {
      compliance: describeCsid(state.compliance),
      production: describeCsid(state.production),
    },
  };
}

export async function updateZatcaSettings(
  body: unknown,
  tenant?: TenantContext,
): Promise<ZatcaSettingsUpdate> {
  const current = await loadIdentity(tenant);
  const next = normalizeIdentityInput(body, current.identity);
  const saved = await saveIdentity(next, tenant);
  return { ...(await getZatcaSettings(tenant)), csidsCleared: saved.csidsCleared };
}
