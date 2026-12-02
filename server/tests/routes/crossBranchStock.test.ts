// SEC-06 regressions: cross-branch stock stays useful at the till without giving every cashier
// exact commercial quantities. The routers are exercised over HTTP with in-memory doubles; no live
// database, ERP call or destructive staging action is involved.
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const SEED = {
  batches: [
    { branchId: 'cc-br-002', qty: 4 },
    { branchId: 'cc-br-003', qty: 25 },
  ],
  branches: [
    { id: 'cc-br-002', code: 'JED', nameEn: 'Jeddah', nameAr: 'جدة' },
    { id: 'cc-br-003', code: 'DAM', nameEn: 'Dammam', nameAr: 'الدمام' },
  ],
  erp: [
    // getOtherBranchStock() sorts by quantity descending; mirror that contract in the double.
    { storeNo: 3, storeNameEn: 'Exp Store', storeNameAr: 'مستودع الاكسبير', qtyOnHand: 25 },
    { storeNo: 2, storeNameEn: 'Main Store', storeNameAr: 'المستودع الرئيسي', qtyOnHand: 4 },
  ],
};

const prismaMock = {
  // resolveItemId translates the offline string id to SQL's numeric row number before querying the
  // mirror. The double only needs the row shape used by that boundary lookup.
  item: {
    findFirst: vi.fn(async ({ where }: { where: any }) => {
      const matches = (where.OR ?? []).some((part: any) =>
        part.legacyId === 'itm-1' || part.itemCode === 'ITM-001' || part.barcode === 'itm-1');
      return matches
        ? { id: 1, legacyId: 'itm-1', itemCode: 'ITM-001', barcode: '6281007320999' }
        : null;
    }),
  },
  batch: {
    groupBy: vi.fn(async (args: any) => {
      // SEC-07: assert the same-company filter at the query boundary, not just in the response.
      expect(args.by).toEqual(['branchId']);
      expect(args.where.companyId).toBe('cc-co-001');
      expect(args.where.branchId).toEqual({ not: 'cc-br-001' });
      return SEED.batches.map((b) => ({ branchId: b.branchId, _sum: { qtyOnHand: b.qty } }));
    }),
  },
  branch: {
    findMany: vi.fn(async (args: any) => {
      expect(args.where).toEqual({ companyId: 'cc-co-001' });
      return SEED.branches;
    }),
  },
};

const erpStockMock = vi.fn(async () => SEED.erp.map((row) => ({ ...row })));

let server: Server;
let base = '';

beforeAll(async () => {
  vi.doMock('../../src/db/prisma.js', () => ({ prisma: prismaMock }));
  vi.doMock('../../src/branch.js', () => ({ terminalBranch: { id: 'cc-br-001', configured: true } }));
  vi.doMock('../../src/config.js', () => ({ config: { erp: { storeNo: 1 } } }));
  vi.doMock('../../src/erp/erpAuth.js', () => ({ getErpSession: vi.fn(async () => ({ userId: 1, fapplType: 1, fapplSub: 1 })) }));
  vi.doMock('../../src/erp/items.js', () => ({
    getItemAndBatchesByBarcode: vi.fn(),
    getOtherBranchStock: erpStockMock,
    getSellableBatches: vi.fn(),
    searchItems: vi.fn(),
  }));

  const { stockRouter } = await import('../../src/routes/stock.js');
  const { erpRouter } = await import('../../src/routes/erp.js');
  const app = express();
  app.use(express.json());
  // Stands in for requireAuth: SEC-06 is about what an authenticated role may see, and the exact
  // authorisation decision must come from req.auth, never from query/body/header values.
  app.use((req, _res, next) => {
    const role = req.header('x-test-role');
    if (role === 'admin' || role === 'cashier') {
      (req as any).auth = {
        cashierId: role === 'admin' ? 1 : 2,
        username: role,
        fullName: role,
        roles: [role],
        isAdmin: role === 'admin',
        claims: {},
      };
    }
    next();
  });
  app.use('/api/stock', stockRouter);
  app.use('/api/erp', erpRouter);

  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  vi.doUnmock('../../src/db/prisma.js');
  vi.doUnmock('../../src/branch.js');
  vi.doUnmock('../../src/config.js');
  vi.doUnmock('../../src/erp/erpAuth.js');
  vi.doUnmock('../../src/erp/items.js');
});

async function get(path: string, role?: 'admin' | 'cashier') {
  const res = await fetch(`${base}${path}`, {
    headers: role ? { 'x-test-role': role } : {},
  });
  return { status: res.status, body: await res.json().catch(() => ({})) as any[] };
}

describe('SEC-06 cross-branch stock disclosure', () => {
  it('hides exact quantities from cashiers on the PharmaDB route', async () => {
    const { status, body } = await get('/api/stock/other-branches?itemId=itm-1&isAdmin=true', 'cashier');
    expect(status).toBe(200);
    expect(body).toEqual([
      { branchId: 'cc-br-003', code: 'DAM', nameEn: 'Dammam', nameAr: 'الدمام', availability: 'in_stock' },
      { branchId: 'cc-br-002', code: 'JED', nameEn: 'Jeddah', nameAr: 'جدة', availability: 'low_stock' },
    ]);
    for (const row of body) expect(row).not.toHaveProperty('qtyOnHand');
  });

  it('keeps exact quantities for admins on the PharmaDB route', async () => {
    const { status, body } = await get('/api/stock/other-branches?itemId=itm-1', 'admin');
    expect(status).toBe(200);
    expect(body).toEqual([
      { branchId: 'cc-br-003', code: 'DAM', nameEn: 'Dammam', nameAr: 'الدمام', availability: 'in_stock', qtyOnHand: 25 },
      { branchId: 'cc-br-002', code: 'JED', nameEn: 'Jeddah', nameAr: 'جدة', availability: 'low_stock', qtyOnHand: 4 },
    ]);
  });

  it('hides exact quantities from cashiers on the ERP route', async () => {
    const { status, body } = await get('/api/erp/items/101682/other-branches', 'cashier');
    expect(status).toBe(200);
    expect(body).toEqual([
      { storeNo: 3, storeNameEn: 'Exp Store', storeNameAr: 'مستودع الاكسبير', availability: 'in_stock' },
      { storeNo: 2, storeNameEn: 'Main Store', storeNameAr: 'المستودع الرئيسي', availability: 'low_stock' },
    ]);
    for (const row of body) expect(row).not.toHaveProperty('qtyOnHand');
  });

  it('keeps exact quantities for admins on the ERP route', async () => {
    const { status, body } = await get('/api/erp/items/101682/other-branches', 'admin');
    expect(status).toBe(200);
    expect(body[0]).toMatchObject({ storeNo: 3, availability: 'in_stock', qtyOnHand: 25 });
    expect(body[1]).toMatchObject({ storeNo: 2, availability: 'low_stock', qtyOnHand: 4 });
  });

  it('fails closed to the coarse view when no authenticated principal is present', async () => {
    const local = await get('/api/stock/other-branches?itemId=itm-1');
    const erp = await get('/api/erp/items/101682/other-branches');
    expect(local.status).toBe(200);
    expect(erp.status).toBe(200);
    for (const row of [...local.body, ...erp.body]) expect(row).not.toHaveProperty('qtyOnHand');
  });
});
