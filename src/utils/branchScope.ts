// Branch ownership for the browser's local-first records.
//
// The server already stamps SQL sales/returns/batches with the terminal branch from
// config/branch.json. The old browser stores did not: one localStorage held every document ever
// issued on this PC, so changing the terminal branch only relabelled the sidebar - old invoices,
// stock and reports stayed visible. Every local row now carries branchId; rows saved before this
// existed are treated as the unconfigured demo register (Riyadh, cc-br-001), which is the branch
// the server used as its fallback. New rows are stamped from the cached /api/context branch.
import type { BranchContext } from '../types/branch';
import type { StoreSettings } from '../types/settings';
import { useSettingsStore } from '../store/settingsStore';

// Same id as server/src/branch.ts's fallback and the RIY seed row in prisma/seed.ts.
export const LEGACY_BRANCH_ID = 'cc-br-001';

// Phase 2 (Governance §13.2 #6): rows stamped with the old demo marker 'shared-seed' are NOT
// visible on any branch. Nothing in the current code stamps that marker and a fresh catalogue
// starts empty, so the previous wildcard only kept legacy demo stock sellable as if it were
// real received goods on every terminal.

export function currentBranchId(): string {
  return useSettingsStore.getState().settings.branchId?.trim() || LEGACY_BRANCH_ID;
}

export function branchIdOf(row?: { branchId?: string } | null): string {
  return row?.branchId?.trim() || LEGACY_BRANCH_ID;
}

export function belongsToBranch<T extends { branchId?: string }>(row: T, branchId: string): boolean {
  return branchIdOf(row) === branchId;
}

export function belongsToCurrentBranch<T extends { branchId?: string }>(row: T): boolean {
  return belongsToBranch(row, currentBranchId());
}

export function rowsForBranch<T extends { branchId?: string }>(rows: T[], branchId: string): T[] {
  return rows.filter((row) => belongsToBranch(row, branchId));
}

export function stampBranch<T extends { branchId?: string }>(row: T, branchId = currentBranchId()): T {
  return { ...row, branchId };
}

export function stampLegacyBranch<T extends { branchId?: string }>(row: T): T {
  return row.branchId ? row : { ...row, branchId: LEGACY_BRANCH_ID };
}

// Applied by GET /api/context, which is called at boot AND again just before checkout. The
// checkout refresh matters when the cashier changed branch.json without hard-refreshing the
// browser: the sale must never inherit a stale unprefixed number from the previous register.
export function applyBranchContext(ctx: BranchContext): void {
  const settings = useSettingsStore.getState().settings;
  // Always record the server's verdict so the layout can warn on an unconfigured or deactivated
  // terminal (Governance §13.2 #3/#4) instead of silently selling into the default register.
  const verdict: Pick<StoreSettings, 'branchConfigured' | 'branchIsActive'> = {
    branchConfigured: ctx.configured,
    branchIsActive: ctx.branch.isActive !== false,
  };
  if (!ctx.configured) {
    useSettingsStore.getState().update(verdict);
    return;
  }
  useSettingsStore.getState().update({
    ...verdict,
    branchId: ctx.branch.id,
    branchCode: ctx.branch.code,
    branchNameEn: ctx.branch.nameEn,
    branchNameAr: ctx.branch.nameAr,
    costCenterId: ctx.branch.costCenterId || settings.costCenterId,
  });
}
