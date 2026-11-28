// SEC-07 ZATCA JSON stores: CSID/ICV state is per company+branch, and the invoice archive is scoped
// by company+branch+invoiceNo so a failed retry cannot borrow another tenant's document UUID.
// All files are created under unique local company directories and removed afterwards.
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archiveInvoice, findArchivedInvoice, findFailedSubmissionByInvoiceNo, listArchivedInvoices, type ArchivedInvoiceRecord } from '../../src/store/invoiceArchive';
import { loadState, saveState, setEnvironment, type StoredCsid } from '../../src/store/secureStore';
import { resolveTenantFile } from '../../src/store/tenantFile';
import type { TenantContext } from '../../src/tenant';

const A: TenantContext = { companyId: `zatca-a-${process.pid}`, branchId: 'br-a' };
const B: TenantContext = { companyId: `zatca-b-${process.pid}`, branchId: 'br-b' };
const A2: TenantContext = { companyId: A.companyId, branchId: 'br-a2' };

const CSID: StoredCsid = {
  requestId: 'req-test',
  binarySecurityToken: 'TOKEN',
  secret: 'not-a-real-secret',
  certificatePem: 'CERT',
  privateKeyPem: 'KEY',
  issuedAt: '2026-11-28T00:00:00.000Z',
};

const savedKey = process.env.SECURE_STORE_KEY;
const savedStateFile = process.env.ZATCA_STATE_FILE;
const savedNodeEnv = process.env.NODE_ENV;

beforeEach(() => {
  delete process.env.SECURE_STORE_KEY;
  delete process.env.ZATCA_STATE_FILE;
  process.env.NODE_ENV = 'test';
});

afterEach(async () => {
  if (savedKey === undefined) delete process.env.SECURE_STORE_KEY;
  else process.env.SECURE_STORE_KEY = savedKey;
  if (savedStateFile === undefined) delete process.env.ZATCA_STATE_FILE;
  else process.env.ZATCA_STATE_FILE = savedStateFile;
  if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedNodeEnv;
  for (const tenant of [A, B, A2]) {
    const state = resolveTenantFile(tenant, 'zatca-state.json', 'ZATCA_STATE_FILE', true).file;
    const archive = resolveTenantFile(tenant, 'zatca-invoices.json').file;
    await rm(state, { force: true });
    await rm(archive, { force: true });
    await rm(path.dirname(state), { recursive: true, force: true });
  }
});

function archived(uuid: string, invoiceNo: string): ArchivedInvoiceRecord {
  return {
    uuid,
    icv: 1,
    invoiceNo,
    invoiceType: 'simplified',
    issueDate: '2026-11-28T00:00:00.000Z',
    status: 'failed',
    invoiceHashBase64: 'hash',
    qrBase64: 'qr',
    signedXml: '<Invoice/>',
    response: {},
    submittedAt: '2026-11-28T00:00:00.000Z',
    environment: 'sandbox',
  };
}

describe('ZATCA tenant state', () => {
  it('keeps each company/branch CSID and ICV independent when another tenant switches environment', async () => {
    await saveState({
      environment: 'sandbox', mode: 'live', production: CSID, icv: 7, lastInvoiceHash: 'b-hash',
    }, B);
    await saveState({
      environment: 'simulation', mode: 'mock', production: CSID, icv: 3, lastInvoiceHash: 'a-hash',
    }, A);

    await setEnvironment('production', A);

    const afterA = await loadState(A);
    expect(afterA.environment).toBe('production');
    expect(afterA.production).toBeUndefined();
    expect(afterA.icv).toBe(0);
    await expect(loadState(B)).resolves.toMatchObject({
      environment: 'sandbox', mode: 'live', icv: 7, lastInvoiceHash: 'b-hash',
    });
    expect((await loadState(B)).production).toEqual(CSID);
  });
});

describe('ZATCA invoice archive', () => {
  it('scopes failed retries by company+branch+invoiceNo and never reuses another tenant UUID', async () => {
    await archiveInvoice(archived('uuid-a', 'INV-SHARED'), A);
    await archiveInvoice(archived('uuid-b', 'INV-SHARED'), B);
    await archiveInvoice(archived('uuid-a2', 'INV-SHARED'), A2);

    expect((await findFailedSubmissionByInvoiceNo('INV-SHARED', A))?.uuid).toBe('uuid-a');
    expect((await findFailedSubmissionByInvoiceNo('INV-SHARED', B))?.uuid).toBe('uuid-b');
    expect((await findFailedSubmissionByInvoiceNo('INV-SHARED', A2))?.uuid).toBe('uuid-a2');
    expect((await listArchivedInvoices(10, A)).map((row) => row.uuid)).toEqual(['uuid-a2', 'uuid-a']);
    expect((await listArchivedInvoices(10, B)).map((row) => row.uuid)).toEqual(['uuid-b']);
    expect(await findArchivedInvoice('uuid-b', A)).toBeUndefined();
  });
});
