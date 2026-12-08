// SEC-07 residual ledger regressions: every dotnet_pos query used by /api/incentives must carry the
// verified tenant company/branch. These tests use an in-memory dotnetPos double; no database, no
// production access and no destructive action.
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  commissionFindMany,
  commissionFindFirst,
  commissionCreate,
  commissionUpdateMany,
  commissionDeleteMany,
  cashierFindFirst,
  posFindFirst,
  posCreate,
  posItemFindMany,
  posItemFindFirst,
  posItemUpdateMany,
  posItemCreate,
  saleFindFirst,
  returnFindFirst,
  appItemFindFirst,
} = vi.hoisted(() => ({
  commissionFindMany: vi.fn(async () => [] as any[]),
  commissionFindFirst: vi.fn(async () => null as any),
  commissionCreate: vi.fn(async (args: any) => ({ id: 11, ...args.data })),
  commissionUpdateMany: vi.fn(async () => ({ count: 1 })),
  commissionDeleteMany: vi.fn(async () => ({ count: 1 })),
  cashierFindFirst: vi.fn(async () => null as any),
  posFindFirst: vi.fn(async () => null as any),
  posCreate: vi.fn(async (args: any) => ({ id: 21, ...args.data })),
  posItemFindMany: vi.fn(async () => [] as any[]),
  posItemFindFirst: vi.fn(async () => null as any),
  posItemUpdateMany: vi.fn(async () => ({ count: 1 })),
  posItemCreate: vi.fn(async (args: any) => ({ id: 31, ...args.data })),
  saleFindFirst: vi.fn(async () => ({ id: 'sale-1', invoiceNo: 'INV-1' })),
  returnFindFirst: vi.fn(async () => null as any),
  appItemFindFirst: vi.fn(async () => ({ nameEn: 'Test item' })),
}));

let server: Server;
let base = '';

function resetMocks() {
  commissionFindMany.mockClear();
  commissionFindFirst.mockClear();
  commissionCreate.mockClear();
  commissionUpdateMany.mockClear();
  commissionDeleteMany.mockClear();
  cashierFindFirst.mockClear();
  posFindFirst.mockClear();
  posCreate.mockClear();
  posItemFindMany.mockClear();
  posItemFindFirst.mockClear();
  posItemUpdateMany.mockClear();
  posItemCreate.mockClear();
  saleFindFirst.mockClear();
  returnFindFirst.mockClear();
  appItemFindFirst.mockClear();

  commissionFindMany.mockResolvedValue([]);
  commissionFindFirst.mockResolvedValue(null);
  commissionUpdateMany.mockResolvedValue({ count: 1 });
  commissionDeleteMany.mockResolvedValue({ count: 1 });
  cashierFindFirst.mockResolvedValue(null);
  posFindFirst.mockResolvedValue(null);
  posItemFindMany.mockResolvedValue([]);
  posItemFindFirst.mockResolvedValue(null);
  posItemUpdateMany.mockResolvedValue({ count: 1 });
  saleFindFirst.mockResolvedValue({ id: 'sale-1', invoiceNo: 'INV-1' });
  returnFindFirst.mockResolvedValue(null);
  appItemFindFirst.mockResolvedValue({ nameEn: 'Test item' });
}

beforeAll(async () => {
  const dotnetPos = {
    commissionItem: {
      findMany: commissionFindMany,
      findFirst: commissionFindFirst,
      findUnique: vi.fn(async () => null),
      create: commissionCreate,
      update: vi.fn(async (args: any) => ({ id: args.where.id, ...args.data })),
      updateMany: commissionUpdateMany,
      delete: vi.fn(async (args: any) => ({ id: args.where.id })),
      deleteMany: commissionDeleteMany,
    },
    cashier: { findFirst: cashierFindFirst },
    pos: { findUnique: vi.fn(async () => null), findFirst: posFindFirst, create: posCreate },
    posItem: {
      findMany: posItemFindMany,
      findFirst: posItemFindFirst,
      update: vi.fn(async (args: any) => ({ id: args.where.id, ...args.data })),
      updateMany: posItemUpdateMany,
      create: posItemCreate,
    },
    $transaction: vi.fn(async (fn: any) => fn(dotnetPos)),
  };

  vi.doMock('../../src/db/dotnetPosPrisma.js', () => ({ dotnetPos }));
  vi.doMock('../../src/db/prisma.js', () => ({
    prisma: {
      sale: { findFirst: saleFindFirst },
      returnRecord: { findFirst: returnFindFirst },
      item: { findFirst: appItemFindFirst },
    },
  }));

  const { incentivesRouter } = await import('../../src/routes/incentives.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.tenant = { companyId: 'cc-co-001', branchId: 'cc-br-001' };
    req.auth = { isAdmin: true, roles: ['admin'] } as any;
    next();
  });
  app.use('/api/incentives', incentivesRouter);
  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  vi.doUnmock('../../src/db/dotnetPosPrisma.js');
  vi.doUnmock('../../src/db/prisma.js');
});

async function get(path: string) {
  const res = await fetch(`${base}${path}`);
  return { status: res.status, body: await res.json().catch(() => ({})) as any };
}

async function post(path: string, body: any) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) as any };
}

async function put(path: string, body: any) {
  const res = await fetch(`${base}${path}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) as any };
}

async function del(path: string) {
  const res = await fetch(`${base}${path}`, { method: 'DELETE' });
  return { status: res.status, body: await res.json().catch(() => ({})) as any };
}

beforeEach(resetMocks);

describe('dotnet_pos incentive ledger tenant isolation', () => {
  it('scopes the commission rule list to the verified company', async () => {
    const res = await get('/api/incentives/items');
    expect(res.status).toBe(200);
    expect(commissionFindMany.mock.calls[0][0].where).toMatchObject({ companyId: 'cc-co-001' });
  });

  // Phase 4.3: the legacy integer branchNo is retired. Rules are company-wide in dotnet_pos and the
  // browser contract must stop exposing a second branch source of truth.
  it('maps commission rules without the retired numeric branchNo', async () => {
    commissionFindMany.mockResolvedValueOnce([{
      id: 11,
      barcode: 'itm-1',
      itemName: 'Test item',
      commissionType: 1,
      commissionValue: 0.1,
      activeFrom: new Date('2026-01-01T00:00:00Z'),
      activeTo: new Date('2026-12-31T23:59:59Z'),
      isActive: true,
    }] as any);

    const res = await get('/api/incentives/items');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ itemId: 'itm-1', incentiveType: 'percent', rate: 0.1, active: true });
    expect(res.body[0]).not.toHaveProperty('branchNo');
  });

  it('scopes active commission rules to the verified company', async () => {
    const res = await get('/api/incentives/active');
    expect(res.status).toBe(200);
    expect(commissionFindMany.mock.calls[0][0].where).toMatchObject({
      companyId: 'cc-co-001',
      isActive: true,
    });
  });

  it('ignores a client-supplied companyId and creates a rule under the verified company', async () => {
    const res = await post('/api/incentives/items', {
      itemId: 'itm-1',
      incentiveType: 'percent',
      rate: 0.1,
      activeFrom: '2026-01-01',
      activeTo: '2026-12-31',
      companyId: 'co-2',
    });
    expect(res.status).toBe(201);
    expect(appItemFindFirst.mock.calls[0][0].where).toMatchObject({ barcode: 'itm-1' });
    expect(commissionFindFirst.mock.calls[0][0].where).toMatchObject({
      companyId: 'cc-co-001',
      barcode: 'itm-1',
    });
    expect(commissionCreate.mock.calls[0][0].data).toMatchObject({
      companyId: 'cc-co-001',
      barcode: 'itm-1',
      itemName: 'Test item',
    });
  });

  it('refuses to update or delete a rule belonging to another company', async () => {
    commissionUpdateMany.mockResolvedValueOnce({ count: 0 });
    commissionDeleteMany.mockResolvedValueOnce({ count: 0 });

    const updated = await put('/api/incentives/items/99', { rate: 0.5 });
    expect(updated.status).toBe(404);
    expect(commissionUpdateMany.mock.calls[0][0].where).toMatchObject({
      id: 99,
      companyId: 'cc-co-001',
    });

    const deleted = await del('/api/incentives/items/99');
    expect(deleted.status).toBe(404);
    expect(commissionDeleteMany.mock.calls[0][0].where).toMatchObject({
      id: 99,
      companyId: 'cc-co-001',
    });
  });

  it('cannot resolve a pos row from a client id outside the verified company/branch', async () => {
    const res = await post('/api/incentives/records', {
      invoiceNo: 'INV-1',
      invoiceDate: '2026-01-01T00:00:00.000Z',
      cashierName: 'cashier',
      saleId: 'sale-1',
      posSaleId: 77,
      lines: [{ itemId: 'itm-1', qty: 1, saleAmount: 10, incentiveAmount: 1 }],
    });
    expect(res.status).toBe(400);
    expect(posFindFirst.mock.calls[0][0].where).toMatchObject({
      id: 77,
      companyId: 'cc-co-001',
      branchId: 'cc-br-001',
    });
    expect(posCreate).not.toHaveBeenCalled();
  });

  it('stamps the verified company/branch when a fallback pos row is created', async () => {
    const res = await post('/api/incentives/records', {
      invoiceNo: 'INV-1',
      invoiceDate: '2026-01-01T00:00:00.000Z',
      cashierName: 'cashier',
      saleId: 'sale-1',
      lines: [{ itemId: 'itm-1', qty: 1, saleAmount: 10, incentiveAmount: 1 }],
    });
    expect(res.status).toBe(201);
    expect(posFindFirst.mock.calls[0][0].where).toMatchObject({
      invoiceNo: 'INV-1',
      companyId: 'cc-co-001',
      branchId: 'cc-br-001',
    });
    expect(posCreate.mock.calls[0][0].data).toMatchObject({
      companyId: 'cc-co-001',
      branchId: 'cc-br-001',
    });
  });

  it('cannot grant or claw back commission on another company/branch pos_item', async () => {
    posFindFirst.mockResolvedValueOnce({ id: 21, invoiceNo: 'INV-1' } as any);
    posItemFindFirst.mockResolvedValueOnce({ id: 31, posId: 21, barcode: 'itm-1' } as any);

    const res = await post('/api/incentives/records', {
      invoiceNo: 'INV-1',
      invoiceDate: '2026-01-01T00:00:00.000Z',
      cashierName: 'cashier',
      saleId: 'sale-1',
      companyId: 'co-2',
      lines: [{ itemId: 'itm-1', qty: 1, saleAmount: 10, incentiveAmount: -1 }],
    });
    expect(res.status).toBe(201);
    expect(posItemFindFirst.mock.calls[0][0].where).toMatchObject({
      posId: 21,
      barcode: 'itm-1',
      companyId: 'cc-co-001',
      branchId: 'cc-br-001',
    });
    expect(posItemUpdateMany.mock.calls[0][0].where).toMatchObject({
      id: 31,
      companyId: 'cc-co-001',
      branchId: 'cc-br-001',
    });
  });

  it('scopes the commission report and its rule recovery to the verified tenant', async () => {
    posItemFindMany.mockResolvedValueOnce([{
      id: 31,
      posId: 21,
      barcode: 'itm-1',
      itemName: 'Test item',
      qty: 1,
      lineTotal: 10,
      commissionAmount: 1,
      pos: { invoiceNo: 'INV-1', saleDate: new Date(), cashierName: 'cashier', createdOn: new Date() },
    }] as any);
    commissionFindMany.mockResolvedValueOnce([
      { id: 11, barcode: 'itm-1', commissionValue: 0.1, commissionType: 1 },
    ] as any);

    const res = await get('/api/incentives/report');
    expect(res.status).toBe(200);
    // Phase 4.3: the historical ledger amount is reported unchanged, and no branchNo is invented.
    expect(res.body[0]).toMatchObject({ incentiveAmount: 1, saleAmount: 10, itemId: 'itm-1' });
    expect(res.body[0]).not.toHaveProperty('branchNo');
    expect(posItemFindMany.mock.calls[0][0].where.pos).toMatchObject({
      companyId: 'cc-co-001',
      branchId: 'cc-br-001',
    });
    expect(commissionFindMany.mock.calls[0][0].where).toMatchObject({
      companyId: 'cc-co-001',
      barcode: { in: ['itm-1'] },
    });
  });
});
