// SEC-07 Wasfaty ledger: the idempotency key is companyId + saleId. Two companies can dispense the
// same sale id without sharing a dispense or claim, and an untagged shared override file is not
// silently adopted by a tenant.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDispense, getDispense, listClaims, listDispenses } from '../../src/wasfaty/service';
import type { WasfatyManualDispenseInput } from '../../src/wasfaty/types';
import { resolveTenantFile } from '../../src/store/tenantFile';
import type { TenantContext } from '../../src/tenant';

const A: TenantContext = { companyId: `wasfaty-a-${process.pid}`, branchId: 'br-a' };
const B: TenantContext = { companyId: `wasfaty-b-${process.pid}`, branchId: 'br-b' };

const KEYS = ['WASFATY_PROVIDER', 'WASFATY_ENV', 'WASFATY_DATA_FILE', 'WASFATY_CONTRACT_FILE'] as const;
const saved: Record<string, string | undefined> = {};
for (const key of KEYS) saved[key] = process.env[key];

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'wasfaty-tenant-'));
  process.env.WASFATY_PROVIDER = 'mock';
  process.env.WASFATY_ENV = 'sandbox';
  delete process.env.WASFATY_DATA_FILE;
  delete process.env.WASFATY_CONTRACT_FILE;
});

afterEach(async () => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  for (const tenant of [A, B]) {
    const file = resolveTenantFile(tenant, 'wasfaty.json', 'WASFATY_DATA_FILE').file;
    await rm(file, { force: true });
    await rm(path.dirname(file), { recursive: true, force: true });
  }
  await rm(dir, { recursive: true, force: true });
});

function dispenseInput(saleId: string, invoiceNo: string): WasfatyManualDispenseInput {
  return {
    saleId,
    invoiceNo,
    session: {
      patientNationalId: '1234567890',
      prescriptionNo: 'RX-SHARED-001',
      prescriberName: 'Dr. Test',
      prescriptionDate: '2026-11-28',
    },
    lines: [{
      lineId: 'line-1',
      nupcoCode: '6281007320014',
      itemId: 'item-1',
      itemNameEn: 'Paracetamol 500mg',
      qty: 1,
      nupcoUnitPrice: 10,
      patientShare: 0,
      claimAmount: 10,
    }],
    invoiceTotalInclVat: 10,
    claimTotal: 10,
    currency: 'SAR',
  };
}

describe('Wasfaty tenant scoping', () => {
  it('scopes the same saleId by company and keeps retries idempotent inside one company', async () => {
    const a = await createDispense(dispenseInput('SALE-SHARED', 'INV-A'), A);
    const b = await createDispense(dispenseInput('SALE-SHARED', 'INV-B'), B);

    expect(a.dispense.id).not.toBe(b.dispense.id);
    expect(a.claim.id).not.toBe(b.claim.id);
    expect((await listDispenses({}, A)).dispenses.map((row) => row.id)).toEqual([a.dispense.id]);
    expect((await listDispenses({}, B)).dispenses.map((row) => row.id)).toEqual([b.dispense.id]);
    expect((await listClaims({}, A)).claims.map((row) => row.id)).toEqual([a.claim.id]);
    expect((await listClaims({}, B)).claims.map((row) => row.id)).toEqual([b.claim.id]);
    await expect(getDispense(b.dispense.id, A)).rejects.toThrow();

    const retry = await createDispense(dispenseInput('SALE-SHARED', 'INV-A-RETRY'), A);
    expect(retry.dispense.id).toBe(a.dispense.id);
    expect(retry.claim.id).toBe(a.claim.id);
  });

  it('does not adopt untagged records from a shared explicit override file', async () => {
    const shared = path.join(dir, 'wasfaty-shared.json');
    await writeFile(shared, JSON.stringify({
      dispenses: [{ id: 'WDSP-000001', saleId: 'SALE-SHARED', createdAt: '2026-11-28T00:00:00.000Z' }],
      claims: [],
      counters: { dispense: 1, claim: 0 },
    }), 'utf8');
    process.env.WASFATY_DATA_FILE = shared;

    expect((await listDispenses({}, A)).total).toBe(0);
    expect((await listDispenses({}, B)).total).toBe(0);
  });
});
