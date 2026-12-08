import { describe, expect, it, vi } from 'vitest';
import { assertBranchAcceptsWrites } from '../../src/branchActive.js';
import type { TenantContext } from '../../src/tenant.js';

// Phase 2 (Governance §14 Phase 2.3): a deactivated branch must not accept new documents on the
// server either (the frontend banner alone is not a control). Missing branch rows stay allowed
// for legacy/test environments; an unknown branch model (partial mocks) is a no-op.
const tenant: TenantContext = { companyId: 'cc-co-001', branchId: 'br-ph001' };

function dbWithBranch(row: { isActive: boolean } | null) {
  return {
    branch: {
      findFirst: vi.fn(async () => row),
    },
  };
}

describe('assertBranchAcceptsWrites', () => {
  it('rejects writes when the terminal branch is deactivated', async () => {
    const db = dbWithBranch({ isActive: false });
    await expect(assertBranchAcceptsWrites(db as never, tenant))
      .rejects.toMatchObject({ status: 409 });
    expect(db.branch.findFirst).toHaveBeenCalledWith({
      where: { id: 'br-ph001', companyId: 'cc-co-001' },
      select: { isActive: true },
    });
  });

  it('allows writes for an active branch', async () => {
    await expect(assertBranchAcceptsWrites(dbWithBranch({ isActive: true }) as never, tenant))
      .resolves.toBeUndefined();
  });

  it('allows writes when the branch row is absent (legacy environments)', async () => {
    await expect(assertBranchAcceptsWrites(dbWithBranch(null) as never, tenant))
      .resolves.toBeUndefined();
  });

  it('is a no-op when the db client has no branch model', async () => {
    await expect(assertBranchAcceptsWrites({} as never, tenant)).resolves.toBeUndefined();
  });
});
