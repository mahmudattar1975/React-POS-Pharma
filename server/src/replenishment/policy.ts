// Phase 0 replenishment: scoped policy resolution.
//
// The database stores one row per scope (company / category / branch / item). Resolution is
// field-by-field so a branch can override only `coverDays` while the company row still supplies
// `safetyDays`. The order is item > category > branch > company (most specific wins).
import type { Prisma } from '@prisma/client';

export interface ReplenishmentPolicyValues {
  coverDays: number;
  safetyMode: string;
  safetyDays: number;
  serviceLevel: number;
  branchLeadTimeDays: number;
  salesWindowDays: number;
  maxCoverDays: number;
  nearExpiryDays: number;
  minOrderQty: number;
  orderMultipleOverride: number | null;
  autoSuggest: boolean;
}

export interface PolicyRow extends Partial<ReplenishmentPolicyValues> {
  scopeType: string;
  scopeId: string | null;
}

export const DEFAULT_POLICY: ReplenishmentPolicyValues = {
  coverDays: 30,
  safetyMode: 'days',
  safetyDays: 3,
  serviceLevel: 0.95,
  branchLeadTimeDays: 2,
  salesWindowDays: 30,
  maxCoverDays: 45,
  nearExpiryDays: 90,
  minOrderQty: 0,
  orderMultipleOverride: null,
  autoSuggest: true,
};

export const POLICY_SELECT = {
  scopeType: true,
  scopeId: true,
  coverDays: true,
  safetyMode: true,
  safetyDays: true,
  serviceLevel: true,
  branchLeadTimeDays: true,
  salesWindowDays: true,
  maxCoverDays: true,
  nearExpiryDays: true,
  minOrderQty: true,
  orderMultipleOverride: true,
  autoSuggest: true,
} satisfies Prisma.ReplenishmentPolicySelect;

const SCOPE_RANK: Record<string, number> = { company: 0, category: 1, branch: 2, item: 3 };

/** Merge scoped rows in precedence order. Unknown scopes are ignored rather than trusted. */
export function resolvePolicy(rows: readonly PolicyRow[]): ReplenishmentPolicyValues {
  const ordered = [...rows]
    .filter((row) => row.scopeType in SCOPE_RANK)
    .sort((a, b) => SCOPE_RANK[a.scopeType] - SCOPE_RANK[b.scopeType]);

  const resolved: ReplenishmentPolicyValues = { ...DEFAULT_POLICY };
  for (const row of ordered) {
    for (const key of Object.keys(DEFAULT_POLICY) as Array<keyof ReplenishmentPolicyValues>) {
      const value = row[key];
      if (value !== undefined && value !== null) {
        // Each key has one concrete type; the loop cannot preserve that narrowness.
        (resolved as unknown as Record<string, unknown>)[key] = value;
      }
    }
  }
  return resolved;
}

/** The company row plus the selected branch row, in one query. Item/category rows are Phase 4. */
export function policyWhere(companyId: string, branchId: string): Prisma.ReplenishmentPolicyWhereInput {
  return {
    companyId,
    OR: [
      { scopeType: 'company' },
      { scopeType: 'branch', scopeId: branchId },
    ],
  };
}
