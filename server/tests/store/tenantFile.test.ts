// SEC-07 file-store helpers: paths, tags and the one-time default-company migration. Files are
// created under unique local names and removed afterwards; no deployment data is touched.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_COMPANY_ID } from '../../src/companies';
import {
  assertTenantObject,
  plainJsonIO,
  readTenantArray,
  resolveTenantFile,
  tagTenantRecord,
  TenantStoreError,
  tenantBranchMatches,
  TENANT_SCHEMA_VERSION,
} from '../../src/store/tenantFile';

const A = { companyId: DEFAULT_COMPANY_ID, branchId: 'cc-br-001' };
const B = { companyId: `tenant-file-b-${process.pid}`, branchId: 'cc-br-001' };

let dir: string;
const names: string[] = [];
const savedOverride = process.env.WASFATY_DATA_FILE;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'tenant-file-'));
});

afterEach(async () => {
  if (savedOverride === undefined) delete process.env.WASFATY_DATA_FILE;
  else process.env.WASFATY_DATA_FILE = savedOverride;
  for (const name of names) {
    const { file, legacy } = resolveTenantFile(A, name);
    await rm(file, { force: true });
    await rm(path.dirname(file), { recursive: true, force: true });
    await rm(legacy, { force: true });
  }
  names.length = 0;
  await rm(dir, { recursive: true, force: true });
});

function uniqueName(label: string): string {
  const name = `tenant-${label}-${process.pid}.json`;
  names.push(name);
  return name;
}

describe('tenant file resolution', () => {
  it('puts each company in its own directory and honours an explicit override', () => {
    const name = uniqueName('paths');
    expect(resolveTenantFile(A, name).file).toContain(path.join('data', A.companyId, name));
    expect(resolveTenantFile(B, name).file).toContain(path.join('data', B.companyId, name));

    const override = path.join(dir, 'shared.json');
    process.env.WASFATY_DATA_FILE = override;
    expect(resolveTenantFile(A, name, 'WASFATY_DATA_FILE').file).toBe(path.resolve(override));
    expect(resolveTenantFile(B, name, 'WASFATY_DATA_FILE').file).toBe(path.resolve(override));
  });

  it('tags records with the verified company/branch and schema version', () => {
    const tagged = tagTenantRecord({ id: 'row-1' }, A);
    expect(tagged).toMatchObject({
      id: 'row-1', companyId: A.companyId, branchId: A.branchId, schemaVersion: TENANT_SCHEMA_VERSION,
    });
    expect(() => assertTenantObject(tagged, B)).toThrow(TenantStoreError);
    expect(() => assertTenantObject(tagged, { companyId: A.companyId, branchId: 'cc-br-099' })).not.toThrow();
  });

  it('allows the legacy default branch to adopt a device file once, but never another company', () => {
    expect(tenantBranchMatches('cc-br-001', { companyId: DEFAULT_COMPANY_ID, branchId: 'br-ph001' })).toBe(true);
    expect(tenantBranchMatches('cc-br-002', { companyId: DEFAULT_COMPANY_ID, branchId: 'br-ph001' })).toBe(false);
    expect(tenantBranchMatches('cc-br-001', { companyId: B.companyId, branchId: 'br-b' })).toBe(false);
  });
});

describe('legacy migration', () => {
  it('tags an untagged default-company array once and keeps other companies out', async () => {
    const name = uniqueName('migrate');
    const io = plainJsonIO<Array<{ id: string; companyId?: string }>>();
    const { file, legacy } = resolveTenantFile(A, name);
    await writeFile(legacy, JSON.stringify([{ id: 'legacy-row' }], null, 2), 'utf8');

    const rows = await readTenantArray(A, name, { io });
    expect(rows).toEqual([{
      id: 'legacy-row',
      companyId: A.companyId,
      branchId: 'cc-br-001',
      schemaVersion: TENANT_SCHEMA_VERSION,
    }]);
    expect(await readTenantArray(B, name, { io })).toEqual([]);
    expect(JSON.parse(await readFile(file, 'utf8'))).toHaveLength(1);
  });

  it('fails closed when a legacy file already claims another company', async () => {
    const name = uniqueName('mixed');
    const io = plainJsonIO<Array<{ id: string; companyId?: string }>>();
    const { legacy } = resolveTenantFile(A, name);
    await writeFile(legacy, JSON.stringify([{ id: 'other', companyId: B.companyId }], null, 2), 'utf8');

    await expect(readTenantArray(A, name, { io })).rejects.toMatchObject({
      code: 'legacy_tenant_mismatch',
    });
  });
});
