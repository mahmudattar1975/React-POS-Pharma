// Append-oriented reporting ledger for RSD.
//
// Every sale/cancel attempt is kept forever, including rejections and the raw SOAP request and
// response. That is the audit trail an SFDA inspection asks for, and it is also what makes a
// retry safe: a unit whose sale already returned RC 00000 can never be sent a second time.
//
// SEC-07: the default file is server/data/<companyId>/rsd-ledger.json. Records carry companyId,
// branchId and schemaVersion; the idempotency key is companyId + kind + GTIN + serialNo. An explicit
// RSD_DATA_FILE override stays one file, but its records are still tagged and filtered.
//
// Writes go through one promise chain per resolved file: two tills in different companies can report
// at the same moment without blocking each other, while two writes to the same ledger remain atomic.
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
import type { RsdRecord } from './types.js';

const FILENAME = 'rsd-ledger.json';

export interface RsdLedgerState extends TenantTags {
  records: RsdRecord[];
  counters: { record: number };
}

interface TaggedRsdRecord extends RsdRecord, TenantTags {}

const io = plainJsonIO<RsdLedgerState>();

function countersOf(records: RsdRecord[]): { record: number } {
  return {
    record: records.reduce((max, row) => {
      // With a shared RSD_DATA_FILE, ids carry the company prefix; the last numeric segment stays
      // the authoritative sequence so a shared ledger never reissues an id to another tenant.
      const match = /-(\d+)$/.exec(row.id ?? '');
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0),
  };
}

async function readState(tenant?: TenantContext): Promise<RsdLedgerState> {
  const scope = resolveTenant(tenant);
  const { override } = resolveTenantFile(scope.tenant, FILENAME, 'RSD_DATA_FILE');
  // A shared explicit path may hold several companies, so the object tag is only a deployment hint
  // there; per-record tags remain authoritative. Default paths get verified and migrated by the
  // shared helper.
  const raw = override
    ? await io.read(resolveTenantFile(scope.tenant, FILENAME, 'RSD_DATA_FILE').file)
    : await readTenantObject<RsdLedgerState>(scope.tenant, FILENAME, {
        envName: 'RSD_DATA_FILE',
        io,
        tag: scope.scoped,
      });

  const allowLegacy = !override && scope.tenant.companyId === DEFAULT_TENANT.companyId;
  const visibleTenant = scope.scoped ? scope.tenant : undefined;
  const records = (Array.isArray(raw?.records) ? raw.records : [])
    .filter((row) => tenantRecordMatches(row, visibleTenant, allowLegacy))
    .map((row) => (scope.scoped && !row.companyId ? tagLegacyRecord(row, scope.tenant) : row));
  return {
    ...raw,
    ...(scope.scoped ? tagTenantRecord({}, scope.tenant) : {}),
    records,
    counters: countersOf(records),
  };
}

async function writeState(state: RsdLedgerState, tenant?: TenantContext): Promise<void> {
  const scope = resolveTenant(tenant);
  const { file, override } = resolveTenantFile(scope.tenant, FILENAME, 'RSD_DATA_FILE');
  // Never lose another tenant's records from a shared override file.
  const previous = override ? await io.read(file) : null;
  const otherRecords = (previous?.records ?? []).filter((row) => !tenantRecordMatches(row, scope.tenant));
  const records = [
    ...otherRecords,
    ...state.records.map((row) => (row.companyId ? row : tagTenantRecord(row, scope.tenant))),
  ] as TaggedRsdRecord[];
  const value: RsdLedgerState = {
    ...state,
    ...(scope.scoped ? tagTenantRecord({}, scope.tenant) : {}),
    records,
    counters: countersOf(records),
  };
  await io.write(file, value);
}

// The callback both mutates and may perform the (awaited) network send. Keeping the send inside
// the serialised section is deliberate: it guarantees two concurrent reports for the same unit
// cannot both observe "no sale yet" and send twice.
export function mutateLedger<T>(
  fn: (state: RsdLedgerState) => T | Promise<T>,
  tenant?: TenantContext,
): Promise<T> {
  const scope = resolveTenant(tenant);
  const { file } = resolveTenantFile(scope.tenant, FILENAME, 'RSD_DATA_FILE');
  return withFileWriteLock(file, async () => {
    const state = await readState(scope.tenant);
    const result = await fn(state);
    await writeState(state, scope.tenant);
    return result;
  });
}

export async function readLedger(tenant?: TenantContext): Promise<RsdLedgerState> {
  return readState(tenant);
}

export function nextRecordId(state: RsdLedgerState, tenant?: TenantContext): string {
  state.counters.record += 1;
  const scope = resolveTenant(tenant);
  // Default files are already company-scoped, so keep the historical RSD-###### shape there. Only a
  // deployment-level shared override needs a company-qualified id to stay globally unambiguous.
  const { override } = resolveTenantFile(scope.tenant, FILENAME, 'RSD_DATA_FILE');
  const prefix = scope.scoped && override
    ? `${scope.tenant.companyId.replace(/[^A-Za-z0-9_-]/g, '_')}-`
    : '';
  return `RSD-${prefix}${String(state.counters.record).padStart(6, '0')}`;
}

// Composite key: companyId + kind + GTIN + serialNo. readState already filters by companyId; the
// explicit check keeps the invariant visible at every call site.
function findRecord(
  state: RsdLedgerState,
  kind: RsdRecord['kind'],
  gtin: string,
  serialNo: string,
  tenant?: TenantContext,
): RsdRecord | undefined {
  return state.records.find((r) =>
    r.kind === kind &&
    r.gtin === gtin &&
    r.serialNo === serialNo &&
    tenantRecordMatches(r, tenant),
  );
}

export function findSaleRecord(
  state: RsdLedgerState,
  gtin: string,
  serialNo: string,
  tenant?: TenantContext,
): RsdRecord | undefined {
  return findRecord(state, 'sale', gtin, serialNo, tenant);
}

export function findCancelRecord(
  state: RsdLedgerState,
  gtin: string,
  serialNo: string,
  tenant?: TenantContext,
): RsdRecord | undefined {
  return findRecord(state, 'cancel', gtin, serialNo, tenant);
}
