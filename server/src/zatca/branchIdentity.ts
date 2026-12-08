// Phase 4.1 (Governance §14): per-branch seller identity for ZATCA.
//
// A chain may register each pharmacy branch under its own VAT/CR, while the terminal's stored
// identity (store/identity.ts) describes the company that was onboarded. The signed UBL document
// and the CSR must both use the identity that actually owns the invoice, so the branch master is
// consulted at request time and its VAT/CR override the stored company pair - but only when BOTH
// are complete and well formed. A half-filled branch row must never produce a tax document whose
// VAT and CR disagree with the business, so it falls back to the company identity and reports the
// missing fields instead.
//
// The lookup is scoped by the verified tenant (companyId + branchId), so one branch can never lend
// its registration to another. This module stays prisma-free; callers pass their client, which also
// keeps the pure resolution rule unit-testable.
import { resolveTenant } from '../store/tenantFile.js';
import type { SellerIdentity } from '../store/identity.js';
import type { TenantContext } from '../tenant.js';

export interface BranchSellerRow {
  id: string;
  vatNumber?: string | null;
  crNumber?: string | null;
}

export interface BranchLookup {
  branch: {
    findFirst(args: {
      where: { id: string; companyId: string };
      select: { id: true; vatNumber: true; crNumber: true };
    }): Promise<BranchSellerRow | null>;
  };
}

export interface BranchSellerResolution {
  seller: SellerIdentity;
  // 'branch' means the VAT/CR pair below came from the branch master; 'company' means the stored
  // company identity was kept (either no branch-specific registration or an incomplete one).
  source: 'branch' | 'company';
  branchId?: string;
  // Fields that prevented a branch override. Empty when source === 'branch' or no branch row exists.
  missing: string[];
}

const BRANCH_VAT_RE = /^3\d{13}3$/;
const BRANCH_CR_RE = /^\d{8,15}$/;

function digits(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\D/g, '') : '';
}

export function branchRegistrationComplete(
  branch: BranchSellerRow | null | undefined,
): boolean {
  if (!branch) return false;
  return BRANCH_VAT_RE.test(digits(branch.vatNumber)) && BRANCH_CR_RE.test(digits(branch.crNumber));
}

// Pure rule: apply a branch's VAT/CR on top of the stored seller only when the pair is complete.
// The seller name/address deliberately stay those of the stored (company) identity: the branch
// master has no city/postal/district, and inventing a legal address would make the document worse
// than the documented single-VAT fallback.
export function resolveSellerForBranch(
  base: SellerIdentity,
  branch: BranchSellerRow | null | undefined,
): BranchSellerResolution {
  if (!branch) return { seller: base, source: 'company', missing: [] };

  const vat = digits(branch.vatNumber);
  const cr = digits(branch.crNumber);
  const missing: string[] = [];
  if (!BRANCH_VAT_RE.test(vat)) missing.push('VAT number');
  if (!BRANCH_CR_RE.test(cr)) missing.push('CR number');

  if (missing.length > 0) {
    return { seller: base, source: 'company', branchId: branch.id, missing };
  }

  return {
    seller: { ...base, vatNumber: vat, crNumber: cr },
    source: 'branch',
    branchId: branch.id,
    missing: [],
  };
}

// Resolve the effective seller for the current request tenant. Any database problem (offline
// server, migration not applied) keeps the stored company identity: the till must keep issuing
// documents, and the fallback is the identity the CSID was actually issued under.
export async function resolveSellerForTenant(
  base: SellerIdentity,
  db: BranchLookup | null | undefined,
  tenant?: TenantContext,
): Promise<BranchSellerResolution> {
  const scope = resolveTenant(tenant).tenant;
  if (!db || !scope.companyId || !scope.branchId) {
    return { seller: base, source: 'company', missing: [] };
  }

  try {
    const row = await db.branch.findFirst({
      where: { id: scope.branchId, companyId: scope.companyId },
      select: { id: true, vatNumber: true, crNumber: true },
    });
    return resolveSellerForBranch(base, row);
  } catch {
    return { seller: base, source: 'company', missing: [] };
  }
}
