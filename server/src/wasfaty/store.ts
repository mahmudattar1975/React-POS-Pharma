// Durable-enough operational store for Wasfaty dispenses and claims.
//
// The browser's own sale is the tax/clinical record and lives in localStorage + the sales mirror.
// This file is the CLAIM ledger: which dispense went to NUPCO, under which authorization, and what
// was reported/paid. It must therefore be append-friendly and idempotent - a retried mirror of the
// same sale must return the SAME dispense and claim, never a duplicate claim.
//
// SEC-07: the default file is server/data/<companyId>/wasfaty.json. Every dispense/claim carries
// companyId + branchId + schemaVersion; the idempotency key is companyId + saleId. Writes are
// serialised per file, so two companies can dispense concurrently without blocking each other. An
// explicit WASFATY_DATA_FILE override stays one file, but its records are still tagged and filtered.
//
// Like the rest of server/src/store, this is DEV-GRADE plaintext on disk. It contains patient ID
// last-4 only (never the full national ID) and no credentials, but production still needs an
// access-controlled database with a backup policy.
import type { TenantContext } from '../tenant.js';
import {
  DEFAULT_TENANT,
  plainJsonIO,
  readTenantObject,
  resolveTenant,
  resolveTenantFile,
  tagLegacyRecord,
  tagTenantRecord,
  tenantRecordMatches,
  withFileWriteLock,
  type TenantTags,
} from '../store/tenantFile.js';
import type { WasfatyClaim, WasfatyDispenseRecord } from './types.js';

const FILENAME = 'wasfaty.json';

interface WasfatyState extends TenantTags {
  dispenses: WasfatyDispenseRecord[];
  claims: WasfatyClaim[];
  counters: { dispense: number; claim: number };
}

const io = plainJsonIO<WasfatyState>();
const EMPTY: WasfatyState = { dispenses: [], claims: [], counters: { dispense: 0, claim: 0 } };

function countersOf(dispenses: WasfatyDispenseRecord[], claims: WasfatyClaim[]): WasfatyState['counters'] {
  const maxId = (rows: Array<{ id?: string }>, prefix: string): number =>
    rows.reduce((max, row) => {
      const match = new RegExp(`^${prefix}-(\\d+)$`).exec(row.id ?? '');
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
  return { dispense: maxId(dispenses, 'WDSP'), claim: maxId(claims, 'WCLM') };
}

async function readState(tenant?: TenantContext): Promise<WasfatyState> {
  const scope = resolveTenant(tenant);
  const { file, override } = resolveTenantFile(scope.tenant, FILENAME, 'WASFATY_DATA_FILE');
  // An explicit path may hold several companies; the object tag is a deployment hint there, while
  // the per-record tags are authoritative. Default paths are strictly per company.
  const raw = override
    ? await io.read(file)
    : await readTenantObject<WasfatyState>(scope.tenant, FILENAME, {
        envName: 'WASFATY_DATA_FILE',
        io,
        tag: scope.scoped,
      });

  if (!raw) {
    return scope.scoped
      ? { ...tagTenantRecord(EMPTY, scope.tenant), dispenses: [], claims: [] }
      : { ...EMPTY, dispenses: [], claims: [] };
  }

  const allowLegacy = !override && scope.tenant.companyId === DEFAULT_TENANT.companyId;
  const visibleTenant = scope.scoped ? scope.tenant : undefined;
  const tagRow = <T extends { companyId?: string }>(row: T): T =>
    allowLegacy ? tagLegacyRecord(row, scope.tenant) : tagTenantRecord(row, scope.tenant);
  const dispenses = (Array.isArray(raw.dispenses) ? raw.dispenses : [])
    .filter((row) => tenantRecordMatches(row, visibleTenant, allowLegacy))
    .map((row) => (scope.scoped && !row.companyId ? tagRow(row) : row));
  const claims = (Array.isArray(raw.claims) ? raw.claims : [])
    .filter((row) => tenantRecordMatches(row, visibleTenant, allowLegacy))
    .map((row) => (scope.scoped && !row.companyId ? tagRow(row) : row));
  return {
    ...raw,
    dispenses,
    claims,
    counters: countersOf(dispenses, claims),
  };
}

async function writeState(state: WasfatyState, tenant: TenantContext, scoped: boolean): Promise<void> {
  const { file, override } = resolveTenantFile(tenant, FILENAME, 'WASFATY_DATA_FILE');
  const previous = override ? await io.read(file) : null;
  // Never lose records from another tenant in a shared override file.
  const otherDispenses = (previous?.dispenses ?? []).filter((row) => !tenantRecordMatches(row, tenant));
  const otherClaims = (previous?.claims ?? []).filter((row) => !tenantRecordMatches(row, tenant));
  const value: WasfatyState = {
    ...state,
    dispenses: [...otherDispenses, ...state.dispenses.map((row) => (row.companyId ? row : tagTenantRecord(row, tenant)))],
    claims: [...otherClaims, ...state.claims.map((row) => (row.companyId ? row : tagTenantRecord(row, tenant)))],
    counters: state.counters,
  };
  await io.write(file, scoped ? tagTenantRecord(value, tenant) : value);
}

// Every mutation goes through a per-file serialised chain. The callback's return value is handed
// back to the caller, so an idempotent "find or create" can be expressed in one pass.
export function mutateState<T>(
  fn: (state: WasfatyState) => T | Promise<T>,
  tenant?: TenantContext,
): Promise<T> {
  const scope = resolveTenant(tenant);
  const { file } = resolveTenantFile(scope.tenant, FILENAME, 'WASFATY_DATA_FILE');
  return withFileWriteLock(file, async () => {
    const state = await readState(scope.tenant);
    const result = await fn(state);
    await writeState(state, scope.tenant, scope.scoped);
    return result;
  });
}

export async function readOnlyState(tenant?: TenantContext): Promise<WasfatyState> {
  return readState(tenant);
}

export function nextDispenseId(state: WasfatyState): string {
  state.counters.dispense += 1;
  return `WDSP-${String(state.counters.dispense).padStart(6, '0')}`;
}

export function nextClaimId(state: WasfatyState): string {
  state.counters.claim += 1;
  return `WCLM-${String(state.counters.claim).padStart(6, '0')}`;
}

export function findDispense(state: WasfatyState, id: string, tenant?: TenantContext): WasfatyDispenseRecord | undefined {
  const scope = resolveTenant(tenant);
  return state.dispenses.find((d) =>
    (!scope.scoped || tenantRecordMatches(d, scope.tenant)) && (d.id === id || d.nupcoDispenseId === id));
}

export function findDispenseBySale(
  state: WasfatyState,
  saleId: string,
  tenant?: TenantContext,
): WasfatyDispenseRecord | undefined {
  const scope = resolveTenant(tenant);
  // Composite idempotency key: companyId + saleId (branch is carried on the row for audit only).
  return state.dispenses.find((d) =>
    (!scope.scoped || tenantRecordMatches(d, scope.tenant)) && d.saleId === saleId);
}

export function findClaim(state: WasfatyState, id: string, tenant?: TenantContext): WasfatyClaim | undefined {
  const scope = resolveTenant(tenant);
  return state.claims.find((c) =>
    (!scope.scoped || tenantRecordMatches(c, scope.tenant)) && c.id === id);
}

export function claimForDispense(
  state: WasfatyState,
  dispenseId: string,
  tenant?: TenantContext,
): WasfatyClaim | undefined {
  const scope = resolveTenant(tenant);
  return state.claims.find((c) =>
    (!scope.scoped || tenantRecordMatches(c, scope.tenant)) && c.dispenseId === dispenseId);
}

export function resetStoreForTest(): void {
  // Production never calls this; it only exists for legacy in-process tests.
  void import('../store/tenantFile.js').then(({ resetTenantFileLocks }) => resetTenantFileLocks());
}

export { EMPTY as EMPTY_WASFATY_STATE };
