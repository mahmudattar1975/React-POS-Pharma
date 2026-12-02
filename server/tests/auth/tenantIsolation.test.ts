// SEC-07 regressions: a verified tenant claim controls authorization, and a local branch config
// cannot redirect it. Exercises the real requireAuth + requireTenant chain over HTTP with an
// in-memory Prisma double; no live database and no destructive staging action.
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const SECRET = 'sec07-test-secret-that-is-long-enough-for-hs256-validation';
const ISSUER = 'dotnet-pos-test';
const AUDIENCE = 'pharmacy-app-test';
const AUDIT_FILE = join(tmpdir(), `pharmacy-sec07-audit-${process.pid}.jsonl`);

// vi.doMock factories are hoisted, so the spies must be created with vi.hoisted as well.
const { groupBy, branchFindMany } = vi.hoisted(() => ({
  groupBy: vi.fn(async () => [
    { branchId: 'cc-br-002', _sum: { qtyOnHand: 4 } },
  ]),
  branchFindMany: vi.fn(async () => [
    { id: 'cc-br-002', code: 'JED', nameEn: 'Jeddah', nameAr: 'جدة' },
  ]),
}));

let server: Server;
let base = '';

async function token(claims: Record<string, unknown>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    cashierId: 7,
    username: 'cashier',
    fullName: 'Test Cashier',
    ...claims,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now - 60)
    .setExpirationTime(now + 600)
    .sign(new TextEncoder().encode(SECRET));
}

async function get(path: string, bearer?: string) {
  const res = await fetch(`${base}${path}`, {
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
  });
  return { status: res.status, body: await res.json().catch(() => ({})) as any };
}

beforeAll(async () => {
  process.env.SECURITY_AUDIT_FILE = AUDIT_FILE;
  vi.doMock('../../src/db/prisma.js', () => ({
    prisma: {
      // resolveItemId runs before the tenant-scoped stock query; return the numeric row for itm-1.
      item: {
        findFirst: vi.fn(async () => ({
          id: 1, legacyId: 'itm-1', itemCode: 'ITM-001', barcode: '6281007320999',
        })),
      },
      batch: { groupBy },
      branch: { findMany: branchFindMany },
    },
  }));
  // Two terminals share this process in the test: the token decides the allowed branch, not the file.
  vi.doMock('../../src/branch.js', () => ({ terminalBranch: { id: 'cc-br-001', configured: true } }));

  const { loadAuthConfig } = await import('../../src/auth/config.js');
  const { requireAuth } = await import('../../src/auth/middleware.js');
  const { requireTenant } = await import('../../src/auth/tenant.js');
  const { stockRouter } = await import('../../src/routes/stock.js');
  const authConfig = await loadAuthConfig({
    AUTH_JWT_ALGORITHM: 'HS256',
    AUTH_JWT_SECRET: SECRET,
    AUTH_JWT_ISSUER: ISSUER,
    AUTH_JWT_AUDIENCE: AUDIENCE,
    AUTH_JWT_COMPANY_ID_CLAIM: 'companyId',
    AUTH_JWT_BRANCH_ID_CLAIM: 'branchId',
    AUTH_TENANT_COMPANY_ID: 'cc-co-001',
    AUTH_REQUIRE_TENANT_CLAIMS: 'true',
  });

  const app = express();
  app.use(express.json());
  app.use('/api', requireAuth(authConfig));
  app.use('/api', requireTenant(authConfig));
  app.use('/api/stock', stockRouter);
  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  vi.doUnmock('../../src/db/prisma.js');
  vi.doUnmock('../../src/branch.js');
  delete process.env.SECURITY_AUDIT_FILE;
});

describe('SEC-07 tenant/company isolation', () => {
  it('allows the matching company and branch and scopes the stock query to that company', async () => {
    groupBy.mockClear();
    branchFindMany.mockClear();
    const res = await get('/api/stock/other-branches?itemId=itm-1',
      await token({ companyId: 'cc-co-001', branchId: 'cc-br-001' }));
    expect(res.status).toBe(200);
    expect(branchFindMany.mock.calls[0][0].where).toEqual({ companyId: 'cc-co-001' });
    expect(groupBy.mock.calls[0][0].where).toMatchObject({
      companyId: 'cc-co-001',
      branchId: { not: 'cc-br-001' },
    });
  });

  it('denies a token for another company before any query runs', async () => {
    groupBy.mockClear();
    const res = await get('/api/stock/other-branches?itemId=itm-1',
      await token({ companyId: 'co-2', branchId: 'cc-br-001' }));
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'tenant_mismatch' });
    expect(groupBy).not.toHaveBeenCalled();
  });

  it('denies a token for another branch even though branch.json still says cc-br-001', async () => {
    groupBy.mockClear();
    const res = await get('/api/stock/other-branches?itemId=itm-1',
      await token({ companyId: 'cc-co-001', branchId: 'cc-br-002' }));
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'branch_mismatch' });
    expect(groupBy).not.toHaveBeenCalled();
  });

  it('audits denied cross-tenant attempts with both claimed and expected scope', async () => {
    await get('/api/stock/other-branches?itemId=itm-1',
      await token({ companyId: 'co-2', branchId: 'cc-br-001' }));
    const lines = (await readFile(AUDIT_FILE, 'utf8')).trim().split('\n').filter(Boolean);
    const last = JSON.parse(lines[lines.length - 1]);
    expect(last).toMatchObject({
      action: 'tenant_scope_denied',
      outcome: 'denied',
      detail: { reason: 'company_mismatch', claimedCompanyId: 'co-2', expectedCompanyId: 'cc-co-001' },
    });
  });
});
