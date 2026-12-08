// Phase 4.2 (Governance §14): RSD settings resolve branch first, then company, then `.env`.
//
// The stored RSD settings (settings.ts) are company-wide credentials. The GLN, however, is the
// physical pharmacy location registered with SFDA, and each branch has its own. A branch row's
// `glnNo` therefore wins when it is a valid 13-digit GS1 number; otherwise the company's stored GLN
// (or the `.env` seed) is kept unchanged, so an installation that has never filled branch GLNs
// behaves exactly as before.
//
// The lookup is scoped by the verified tenant. The pure rule is separated from the Prisma lookup so
// it can be tested without a database.
import { resolveTenant } from '../store/tenantFile.js';
import type { TenantContext } from '../tenant.js';
import type { RsdConfig } from './config.js';

export interface BranchGlnRow {
  glnNo?: string | null;
}

export interface BranchGlnLookup {
  branch: {
    findFirst(args: {
      where: { id: string; companyId: string };
      select: { glnNo: true };
    }): Promise<BranchGlnRow | null>;
  };
}

const GLN_RE = /^\d{13}$/;

export function normalizeBranchGln(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D/g, '');
  return GLN_RE.test(digits) ? digits : null;
}

// Only the GLN is overridden: username/password/environment/endpoints remain the verified company
// credentials, because the branch GLN identifies the location on the same SFDA account.
export function applyBranchGln(config: RsdConfig, branchGln: string | null | undefined): RsdConfig {
  const gln = normalizeBranchGln(branchGln);
  return gln ? { ...config, gln } : config;
}

export async function loadBranchGln(
  db: BranchGlnLookup | null | undefined,
  tenant?: TenantContext,
): Promise<string | null> {
  const scope = resolveTenant(tenant).tenant;
  if (!db || !scope.companyId || !scope.branchId) return null;

  try {
    const row = await db.branch.findFirst({
      where: { id: scope.branchId, companyId: scope.companyId },
      select: { glnNo: true },
    });
    return normalizeBranchGln(row?.glnNo);
  } catch {
    // Offline server or migration not applied: keep the company GLN rather than blocking the till.
    return null;
  }
}
