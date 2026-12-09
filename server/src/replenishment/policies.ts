// Phase 4 replenishment: policy administration (screen E).
// Rows are stored per scope (company/branch/category/item); resolution (company < branch <
// category < item, field-by-field) lives in policy.ts and is unchanged. This module only adds
// the admin read/write surface with range validation and audit-friendly updatedBy stamps.
import type { PrismaClient } from '@prisma/client';
import { badRequest, integer, object, oneOf, text } from '../validation/common.js';
import {
  POLICY_SELECT,
  policyWhere,
  resolvePolicy,
  type PolicyRow,
  type ReplenishmentPolicyValues,
} from './policy.js';

export const POLICY_SCOPES = ['company', 'branch', 'category', 'item'] as const;

export interface PolicyDto extends Partial<ReplenishmentPolicyValues> {
  id: string;
  scopeType: string;
  scopeId: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

const NUMERIC_RANGES: Record<string, [number, number]> = {
  coverDays: [1, 365],
  safetyDays: [0, 90],
  branchLeadTimeDays: [0, 60],
  salesWindowDays: [7, 180],
  maxCoverDays: [1, 730],
  nearExpiryDays: [0, 720],
  minOrderQty: [0, 100_000_000],
};

export interface PolicyUpsertInput {
  scopeType: string;
  scopeId: string | null;
  values: Partial<ReplenishmentPolicyValues>;
}

export function validatePolicyBody(body: unknown): PolicyUpsertInput {
  const input = object(body);
  const scopeType = oneOf(input.scopeType, 'scopeType', POLICY_SCOPES);
  const scopeId =
    scopeType === 'company'
      ? null
      : text(input.scopeId, 'scopeId', 100);

  const values: Partial<ReplenishmentPolicyValues> = {};
  for (const [field, [min, max]] of Object.entries(NUMERIC_RANGES)) {
    const raw = input[field];
    if (raw === undefined || raw === null) continue;
    (values as unknown as Record<string, unknown>)[field] = integer(raw, field, min, max);
  }
  if (input.serviceLevel !== undefined && input.serviceLevel !== null) {
    const level = Number(input.serviceLevel);
    if (!Number.isFinite(level) || level < 0.5 || level > 0.999) {
      throw badRequest('`serviceLevel` must be between 0.5 and 0.999.');
    }
    values.serviceLevel = level;
  }
  if (input.safetyMode !== undefined && input.safetyMode !== null) {
    values.safetyMode = oneOf(input.safetyMode, 'safetyMode', ['days', 'statistical']);
  }
  if (input.orderMultipleOverride !== undefined && input.orderMultipleOverride !== null) {
    values.orderMultipleOverride = integer(input.orderMultipleOverride, 'orderMultipleOverride', 1, 100_000_000);
  }
  if (input.autoSuggest !== undefined && input.autoSuggest !== null) {
    if (typeof input.autoSuggest !== 'boolean') throw badRequest('`autoSuggest` must be true or false.');
    values.autoSuggest = input.autoSuggest;
  }
  if (
    values.coverDays !== undefined &&
    values.maxCoverDays !== undefined &&
    values.maxCoverDays < values.coverDays
  ) {
    throw badRequest('`maxCoverDays` must be at least `coverDays`.');
  }
  if (Object.keys(values).length === 0) {
    throw badRequest('At least one policy field is required.');
  }
  return { scopeType, scopeId, values };
}

function toDto(row: Record<string, unknown>): PolicyDto {
  return {
    id: String(row.id),
    scopeType: String(row.scopeType),
    scopeId: (row.scopeId as string | null) ?? null,
    coverDays: row.coverDays === undefined ? undefined : Number(row.coverDays),
    safetyMode: row.safetyMode as string | undefined,
    safetyDays: row.safetyDays === undefined ? undefined : Number(row.safetyDays),
    serviceLevel: row.serviceLevel === undefined ? undefined : Number(row.serviceLevel),
    branchLeadTimeDays: row.branchLeadTimeDays === undefined ? undefined : Number(row.branchLeadTimeDays),
    salesWindowDays: row.salesWindowDays === undefined ? undefined : Number(row.salesWindowDays),
    maxCoverDays: row.maxCoverDays === undefined ? undefined : Number(row.maxCoverDays),
    nearExpiryDays: row.nearExpiryDays === undefined ? undefined : Number(row.nearExpiryDays),
    minOrderQty: row.minOrderQty === undefined ? undefined : Number(row.minOrderQty),
    orderMultipleOverride:
      row.orderMultipleOverride === undefined || row.orderMultipleOverride === null
        ? (row.orderMultipleOverride ?? null)
        : Number(row.orderMultipleOverride),
    autoSuggest: row.autoSuggest as boolean | undefined,
    updatedBy: (row.updatedBy as string | null) ?? null,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt ?? ''),
  };
}

export async function listPolicies(db: PrismaClient, companyId: string): Promise<PolicyDto[]> {
  const rows = await db.replenishmentPolicy.findMany({
    where: { companyId },
    orderBy: [{ scopeType: 'asc' }, { scopeId: 'asc' }],
    take: 500,
  });
  return rows.map((row) => toDto(row as unknown as Record<string, unknown>));
}

export async function upsertPolicy(
  db: PrismaClient,
  args: { companyId: string; actor: string; input: PolicyUpsertInput },
): Promise<PolicyDto> {
  const { input } = args;
  const where = {
    companyId: args.companyId,
    scopeType: input.scopeType,
    scopeId: input.scopeId,
  };
  const existing = await db.replenishmentPolicy.findFirst({ where, select: { id: true } });
  const data = { ...input.values, updatedBy: args.actor };
  const row = existing
    ? await db.replenishmentPolicy.update({ where: { id: existing.id }, data })
    : await db.replenishmentPolicy.create({
        data: { companyId: args.companyId, scopeType: input.scopeType, scopeId: input.scopeId, ...data },
      });
  return toDto(row as unknown as Record<string, unknown>);
}

export async function effectivePolicy(
  db: PrismaClient,
  args: { companyId: string; branchId: string },
): Promise<ReplenishmentPolicyValues> {
  const rows: PolicyRow[] = (
    await db.replenishmentPolicy.findMany({
      where: policyWhere(args.companyId, args.branchId),
      select: POLICY_SELECT,
    })
  ).map((row) => ({ ...row, serviceLevel: Number(row.serviceLevel) }));
  return resolvePolicy(rows);
}

export { POLICY_SELECT };
