// A local stand-in for SFDA's two services, used by RSD_MODE=mock.
//
// It implements the parts of the real state machine that matter to this app:
//   * only a unit accepted into the pharmacy's inventory can be sold;
//   * the same unit cannot be sold twice;
//   * only a currently sold unit can be cancelled, and only once.
//
// SEC-07: the default file is server/data/<companyId>/rsd-mock.json. Inventory and sale rows carry
// tenant tags, and reset is scoped to the caller, so two companies can share one mock process.
//
// Failure injection (serial prefixes) lets the trial suite exercise SOAP faults, HTTP 500 and
// network loss without touching SFDA:
//   FAULT-...   -> SOAP fault FC 98765
//   HTTP500-... -> HTTP 500
//   NET-...     -> connection reset
//   RC-#####-.. -> that return code (e.g. RC-11043-X)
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
import type { RsdUnit } from './types.js';

const FILENAME = 'rsd-mock.json';

interface MockInventoryUnit extends RsdUnit, TenantTags {
  acceptedAt: string;
}

interface MockSale extends TenantTags {
  gtin: string;
  serialNo: string;
  notificationId: string;
  soldAt: string;
  cancelledAt?: string;
  cancelNotificationId?: string;
}

interface MockState extends TenantTags {
  inventory: MockInventoryUnit[];
  sales: MockSale[];
  counters: { sale: number; cancel: number };
}

export interface MockResponse {
  // null when the failure happened before HTTP (network/timeout), mirroring postSoap.
  httpStatus: number | null;
  rc?: string;
  message?: string;
  notificationId?: string;
  fault?: { code?: string; message: string };
  networkError?: string;
}

const io = plainJsonIO<MockState>();

async function readState(tenant?: TenantContext): Promise<MockState> {
  const scope = resolveTenant(tenant);
  const { file, override } = resolveTenantFile(scope.tenant, FILENAME, 'RSD_MOCK_FILE');
  const raw = override
    ? await io.read(file)
    : await readTenantObject<MockState>(scope.tenant, FILENAME, {
        envName: 'RSD_MOCK_FILE',
        io,
        tag: scope.scoped,
      });

  const allowLegacy = !override && scope.tenant.companyId === DEFAULT_TENANT.companyId;
  const visibleTenant = scope.scoped ? scope.tenant : undefined;
  const tagRow = <T extends { companyId?: string }>(row: T): T =>
    allowLegacy ? tagLegacyRecord(row, scope.tenant) : tagTenantRecord(row, scope.tenant);
  const inventory = (Array.isArray(raw?.inventory) ? raw.inventory : [])
    .filter((row) => tenantRecordMatches(row, visibleTenant, allowLegacy))
    .map((row) => (scope.scoped && !row.companyId ? tagRow(row) : row));
  const sales = (Array.isArray(raw?.sales) ? raw.sales : [])
    .filter((row) => tenantRecordMatches(row, visibleTenant, allowLegacy))
    .map((row) => (scope.scoped && !row.companyId ? tagRow(row) : row));
  const maxCounter = (prefix: string): number =>
    sales.reduce((max, row) => {
      const match = new RegExp(`^${prefix}-(\\d+)$`).exec(row.notificationId ?? '');
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
  return {
    ...raw,
    ...(scope.scoped ? tagTenantRecord({}, scope.tenant) : {}),
    inventory,
    sales,
    counters: {
      sale: maxCounter('MOCK-SALE'),
      cancel: maxCounter('MOCK-CANCEL'),
    },
  };
}

async function writeState(state: MockState, tenant?: TenantContext): Promise<void> {
  const scope = resolveTenant(tenant);
  const { file, override } = resolveTenantFile(scope.tenant, FILENAME, 'RSD_MOCK_FILE');
  const previous = override ? await io.read(file) : null;
  const otherInventory = (previous?.inventory ?? []).filter((row) => !tenantRecordMatches(row, scope.tenant));
  const otherSales = (previous?.sales ?? []).filter((row) => !tenantRecordMatches(row, scope.tenant));
  await io.write(file, {
    ...state,
    ...(scope.scoped ? tagTenantRecord({}, scope.tenant) : {}),
    inventory: [
      ...otherInventory,
      ...state.inventory.map((row) => (row.companyId ? row : tagTenantRecord(row, scope.tenant))),
    ],
    sales: [
      ...otherSales,
      ...state.sales.map((row) => (row.companyId ? row : tagTenantRecord(row, scope.tenant))),
    ],
  });
}

function mutate<T>(fn: (state: MockState) => T | Promise<T>, tenant?: TenantContext): Promise<T> {
  const scope = resolveTenant(tenant);
  const { file } = resolveTenantFile(scope.tenant, FILENAME, 'RSD_MOCK_FILE');
  return withFileWriteLock(file, async () => {
    const state = await readState(scope.tenant);
    const result = await fn(state);
    await writeState(state, scope.tenant);
    return result;
  });
}

function injection(unit: RsdUnit): MockResponse | undefined {
  if (unit.serialNo.startsWith('NET-')) {
    return { httpStatus: null, networkError: 'Mock connection reset' };
  }
  if (unit.serialNo.startsWith('FAULT-')) {
    return { httpStatus: 400, fault: { code: '98765', message: 'Mock SOAP fault' } };
  }
  if (unit.serialNo.startsWith('HTTP500-')) {
    return { httpStatus: 500, message: 'Mock internal server error' };
  }
  const rc = /^RC-(\d{5})-/i.exec(unit.serialNo);
  if (rc) return { httpStatus: 200, rc: rc[1], message: `Mock return code ${rc[1]}` };
  return undefined;
}

// Mirrors Accept, which is outside this app's RSD scope but is what puts a unit into the
// pharmacy's RSD inventory. In mock mode it is how the trial suite prepares a sellable unit.
export function mockAcceptUnit(unit: RsdUnit, tenant?: TenantContext): Promise<boolean> {
  return mutate((state) => {
    const exists = state.inventory.some(
      (u) => u.gtin === unit.gtin && u.serialNo === unit.serialNo,
    );
    if (exists) return false;
    state.inventory.push({ ...unit, acceptedAt: new Date().toISOString() });
    return true;
  }, tenant);
}

// Reset only the caller's tenant. Other companies' inventory and sales survive untouched.
export function mockReset(tenant?: TenantContext): Promise<void> {
  return mutate((state) => {
    state.inventory = [];
    state.sales = [];
    state.counters = { sale: 0, cancel: 0 };
  }, tenant);
}

export function mockInventorySize(tenant?: TenantContext): Promise<number> {
  return readState(tenant).then((state) => state.inventory.length);
}

export function mockSendSale(unit: RsdUnit, tenant?: TenantContext): Promise<MockResponse> {
  const injected = injection(unit);
  if (injected) return Promise.resolve(injected);

  return mutate((state) => {
    const accepted = state.inventory.find(
      (u) => u.gtin === unit.gtin && u.serialNo === unit.serialNo,
    );
    if (!accepted) {
      return {
        httpStatus: 200,
        rc: '11043',
        message: 'Unit is not in the pharmacy RSD inventory (supplier dispatch/accept missing).',
      } satisfies MockResponse;
    }
    if (accepted.batchNo !== unit.batchNo) {
      return { httpStatus: 200, rc: '11036', message: 'Batch number does not match the sold unit.' } satisfies MockResponse;
    }
    if (accepted.expiryDate !== unit.expiryDate) {
      return { httpStatus: 200, rc: '11035', message: 'Expiry date does not match the sold unit.' } satisfies MockResponse;
    }
    const active = state.sales.find(
      (s) => s.gtin === unit.gtin && s.serialNo === unit.serialNo && !s.cancelledAt,
    );
    if (active) {
      return { httpStatus: 200, rc: '10224', message: 'Product already sold by pharmacy.' } satisfies MockResponse;
    }
    state.counters.sale += 1;
    const notificationId = `MOCK-SALE-${String(state.counters.sale).padStart(6, '0')}`;
    state.sales.push({
      gtin: unit.gtin,
      serialNo: unit.serialNo,
      notificationId,
      soldAt: new Date().toISOString(),
    });
    return { httpStatus: 200, rc: '00000', notificationId } satisfies MockResponse;
  }, tenant);
}

export function mockSendCancel(unit: RsdUnit, tenant?: TenantContext): Promise<MockResponse> {
  const injected = injection(unit);
  if (injected) return Promise.resolve(injected);

  return mutate((state) => {
    const active = state.sales.find(
      (s) => s.gtin === unit.gtin && s.serialNo === unit.serialNo && !s.cancelledAt,
    );
    if (!active) {
      return {
        httpStatus: 200,
        rc: '98765',
        message: 'No active sale for this unit (already cancelled or never sold).',
      } satisfies MockResponse;
    }
    state.counters.cancel += 1;
    const notificationId = `MOCK-CANCEL-${String(state.counters.cancel).padStart(6, '0')}`;
    active.cancelledAt = new Date().toISOString();
    active.cancelNotificationId = notificationId;
    return { httpStatus: 200, rc: '00000', notificationId } satisfies MockResponse;
  }, tenant);
}
