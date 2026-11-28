// SEC-07 RSD stores: idempotency is companyId + kind + GTIN + serialNo, mock state/reset is scoped,
// and saved settings never leak into another tenant or into process.env.
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptMockUnit,
  getStatus,
  listRecords,
  reportSale,
  resetMock,
  unitStatus,
} from '../../src/rsd/service';
import { getRsdSettingsView, updateRsdSettings } from '../../src/rsd/settings';
import { resolveTenantFile } from '../../src/store/tenantFile';
import type { TenantContext } from '../../src/tenant';

const A: TenantContext = { companyId: `rsd-a-${process.pid}`, branchId: 'br-a' };
const B: TenantContext = { companyId: `rsd-b-${process.pid}`, branchId: 'br-b' };

const UNIT = {
  gtin: '12345678901234',
  serialNo: 'SER-SHARED-001',
  batchNo: 'BATCH-1',
  expiryDate: '2028-12-31',
};

const KEYS = [
  'RSD_MODE', 'RSD_ENV', 'RSD_DATA_FILE', 'RSD_MOCK_FILE', 'RSD_SETTINGS_FILE',
  'RSD_TEST_GLN', 'RSD_TEST_USERNAME', 'RSD_TEST_PASSWORD',
  'RSD_TEST_SALE_URL', 'RSD_TEST_CANCEL_URL', 'SECURE_STORE_KEY', 'NODE_ENV',
] as const;
const saved: Record<string, string | undefined> = {};
for (const key of KEYS) saved[key] = process.env[key];

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'rsd-tenant-'));
  process.env.NODE_ENV = 'test';
  process.env.RSD_MODE = 'mock';
  process.env.RSD_ENV = 'test';
  process.env.RSD_DATA_FILE = path.join(dir, 'rsd-ledger.json');
  process.env.RSD_MOCK_FILE = path.join(dir, 'rsd-mock.json');
  delete process.env.RSD_SETTINGS_FILE;
  delete process.env.SECURE_STORE_KEY;
  process.env.RSD_TEST_GLN = '6286479000015';
  process.env.RSD_TEST_USERNAME = 'seed-user';
  process.env.RSD_TEST_PASSWORD = 'seed-password';
  process.env.RSD_TEST_SALE_URL = 'http://rsd-test/sale';
  process.env.RSD_TEST_CANCEL_URL = 'http://rsd-test/cancel';
});

afterEach(async () => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  for (const tenant of [A, B]) {
    for (const filename of ['rsd-ledger.json', 'rsd-mock.json', 'rsd-settings.json']) {
      const file = resolveTenantFile(tenant, filename).file;
      await rm(file, { force: true });
    }
    await rm(path.dirname(resolveTenantFile(tenant, 'rsd-settings.json').file), { recursive: true, force: true });
  }
  await rm(dir, { recursive: true, force: true });
});

describe('RSD ledger and mock scoping', () => {
  it('separates the same GTIN+serial per company and resets only the caller mock state', async () => {
    await acceptMockUnit(UNIT, A);
    await acceptMockUnit(UNIT, B);

    const saleA = await reportSale({
      ...UNIT, toGln: 'direct', prescriptionId: 'RX-A', prescriptionDate: '2026-11-28', invoiceNo: 'INV-A',
    }, A);
    const saleB = await reportSale({
      ...UNIT, toGln: 'direct', prescriptionId: 'RX-B', prescriptionDate: '2026-11-28', invoiceNo: 'INV-B',
    }, B);

    expect(saleA.record.companyId).toBe(A.companyId);
    expect(saleB.record.companyId).toBe(B.companyId);
    expect(saleA.record.id).not.toBe(saleB.record.id);
    expect((await listRecords({}, A)).records.map((row) => row.id)).toEqual([saleA.record.id]);
    expect((await listRecords({}, B)).records.map((row) => row.id)).toEqual([saleB.record.id]);
    expect((await unitStatus(UNIT.gtin, UNIT.serialNo, A)).sale?.id).toBe(saleA.record.id);
    expect((await unitStatus(UNIT.gtin, UNIT.serialNo, B)).sale?.id).toBe(saleB.record.id);

    await resetMock(A);
    expect((await getStatus(A)).mockInventoryUnits).toBe(0);
    expect((await getStatus(B)).mockInventoryUnits).toBe(1);
  });
});

describe('RSD settings scoping', () => {
  it('writes only the caller settings file and never mutates process.env', async () => {
    await updateRsdSettings({
      mode: 'mock',
      environment: 'test',
      gln: '6286479000016',
      username: 'tenant-a-user',
      password: 'tenant-a-password',
      saleUrl: 'http://rsd-a/sale',
      cancelUrl: 'http://rsd-a/cancel',
    }, A);

    const viewA = await getRsdSettingsView(A);
    expect(viewA.username).toBe('tenant-a-user');
    expect(viewA.source).toBe('stored');

    const viewB = await getRsdSettingsView(B);
    expect(viewB.username).toBe('seed-user');
    expect(viewB.source).toBe('env');
    expect(process.env.RSD_TEST_USERNAME).toBe('seed-user');
    expect(process.env.RSD_TEST_PASSWORD).toBe('seed-password');

    const fileB = resolveTenantFile(B, 'rsd-settings.json', 'RSD_SETTINGS_FILE').file;
    await expect(access(fileB)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
