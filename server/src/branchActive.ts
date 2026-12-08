import { conflict } from './validation/common.js';
import type { TenantContext } from './tenant.js';

// Write gate for a deactivated terminal branch (Phase 2, Governance §14 Phase 2.3). Settings can
// deactivate a branch, but until now its terminal kept posting documents: the tenant gate only
// proves the token matches this PC's branch, not that the branch may still trade. Document/stock
// write routes call this before opening their transaction. A missing branch row stays allowed
// (legacy databases and partial test doubles predate the branch master); the frontend banner and
// the JWT/branch.json agreement cover that configuration case.
interface BranchLookupDb {
  branch?: {
    findFirst?: (args: {
      where: { id: string; companyId: string };
      select: { isActive: true };
    }) => Promise<{ isActive: boolean } | null>;
  };
}

export async function assertBranchAcceptsWrites(db: BranchLookupDb, tenant: TenantContext): Promise<void> {
  if (typeof db.branch?.findFirst !== 'function') return;
  const row = await db.branch.findFirst({
    where: { id: tenant.branchId, companyId: tenant.companyId },
    select: { isActive: true },
  });
  if (row && row.isActive === false) {
    throw conflict('Branch is deactivated. Contact an administrator before posting documents.');
  }
}
