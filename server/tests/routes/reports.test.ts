// Phase 5.3 (Governance §14): the central branch report is a tenant-scoped read. These tests pin the
// two things that can go wrong in a multi-branch report: an admin must be able to see everything (or
// one branch), and a cashier must never be able to read another branch's figures by changing the
// query string. The routers run over HTTP with in-memory Prisma doubles; no live database is used.
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
  db: {
    sale: { groupBy: vi.fn() },
    returnRecord: { groupBy: vi.fn() },
    purchaseInvoiceMirror: { groupBy: vi.fn() },
    receivingBackupEvent: { groupBy: vi.fn() },
    branch: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

vi.mock('../../src/db/prisma.js', () => ({ prisma: db }));

const BRANCHES = [
  { id: 'cc-br-001', code: 'RIY', nameEn: 'Riyadh', nameAr: 'الرياض', isActive: true },
  { id: 'cc-br-002', code: 'JED', nameEn: 'Jeddah', nameAr: 'جدة', isActive: true },
];

const SALES = [
  { branchId: 'cc-br-001', _count: { _all: 3 }, _sum: { totalInclVat: 300, totalVatAmount: 30, totalDiscount: 5 } },
  { branchId: 'cc-br-002', _count: { _all: 2 }, _sum: { totalInclVat: 150, totalVatAmount: 15, totalDiscount: 0 } },
];
const RETURNS = [
  { branchId: 'cc-br-001', _count: { _all: 1 }, _sum: { totalRefund: 40 } },
  { branchId: 'cc-br-002', _count: { _all: 2 }, _sum: { totalRefund: 60 } },
];
const PURCHASES = [
  { branchId: 'cc-br-001', isReturn: false, _count: { _all: 2 }, _sum: { totalInclVat: 200, totalVatAmount: 20, netExclVat: 180 } },
  { branchId: 'cc-br-001', isReturn: true, _count: { _all: 1 }, _sum: { totalInclVat: 20, totalVatAmount: 2, netExclVat: 18 } },
  { branchId: 'cc-br-002', isReturn: false, _count: { _all: 1 }, _sum: { totalInclVat: 100, totalVatAmount: 10, netExclVat: 90 } },
];
const RECEIVING = [
  { branchId: 'cc-br-001', kind: 'receive', _count: { _all: 2 }, _sum: { qty: 20 } },
  // A reversal is not receiving volume and must be excluded from the report.
  { branchId: 'cc-br-001', kind: 'reverse', _count: { _all: 1 }, _sum: { qty: 3 } },
  { branchId: 'cc-br-002', kind: 'receive', _count: { _all: 1 }, _sum: { qty: 10 } },
];
const INVENTORY = [
  { branchId: 'cc-br-001', qtyOnHand: 7, stockValue: 70 },
  { branchId: 'cc-br-002', qtyOnHand: 3, stockValue: 30 },
];

let server: Server;
let base = '';

beforeAll(async () => {
  const { reportsRouter } = await import('../../src/routes/reports.js');
  const app = express();
  // Stands in for requireAuth + requireTenant. The role and tenant come from headers only in this
  // test harness; the route itself must read req.auth/req.tenant, never the query string.
  app.use((req, _res, next) => {
    const role = req.header('x-test-role');
    (req as any).tenant = {
      companyId: req.header('x-test-company') ?? 'cc-co-001',
      branchId: req.header('x-test-branch') ?? 'cc-br-001',
    };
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
  app.use('/api/reports', reportsRouter);

  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  for (const fn of [
    db.sale.groupBy,
    db.returnRecord.groupBy,
    db.purchaseInvoiceMirror.groupBy,
    db.receivingBackupEvent.groupBy,
    db.branch.findMany,
    db.$queryRaw,
  ]) {
    fn.mockReset();
  }
  db.sale.groupBy.mockResolvedValue(SALES);
  db.returnRecord.groupBy.mockResolvedValue(RETURNS);
  db.purchaseInvoiceMirror.groupBy.mockResolvedValue(PURCHASES);
  db.receivingBackupEvent.groupBy.mockResolvedValue(RECEIVING);
  db.branch.findMany.mockResolvedValue(BRANCHES);
  db.$queryRaw.mockResolvedValue(INVENTORY);
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  vi.doUnmock('../../src/db/prisma.js');
});

async function get(path: string, role?: 'admin' | 'cashier', branch?: string) {
  const headers: Record<string, string> = {};
  if (role) headers['x-test-role'] = role;
  if (branch) headers['x-test-branch'] = branch;
  const res = await fetch(`${base}${path}`, { headers });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

const RANGE = 'from=2026-01-01&to=2026-01-31';

describe('GET /api/reports/branch-summary', () => {
  it('reports every branch for an admin and totals them from SQL aggregates', async () => {
    const { status, body } = await get(`/api/reports/branch-summary?${RANGE}`, 'admin');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      from: '2026-01-01',
      to: '2026-01-31',
      companyId: 'cc-co-001',
      branchId: null,
      allBranches: true,
    });
    expect(body.branches.map((b: any) => b.code)).toEqual(['JED', 'RIY']);

    const jed = body.branches[0];
    expect(jed.sales).toEqual({ documents: 2, gross: 150, vat: 15, discount: 0 });
    expect(jed.returns).toEqual({ documents: 2, refund: 60 });
    expect(jed.purchases).toEqual({ documents: 1, net: 90, vat: 10, gross: 100 });
    expect(jed.purchaseReturns).toEqual({ documents: 0, net: 0, vat: 0, gross: 0 });
    expect(jed.receiving).toEqual({ events: 1, qty: 10 });
    expect(jed.inventory).toEqual({ qtyOnHand: 3, stockValue: 30 });

    expect(body.totals.sales).toEqual({ documents: 5, gross: 450, vat: 45, discount: 5 });
    expect(body.totals.returns).toEqual({ documents: 3, refund: 100 });
    expect(body.totals.purchases).toEqual({ documents: 3, net: 270, vat: 30, gross: 300 });
    expect(body.totals.purchaseReturns).toEqual({ documents: 1, net: 18, vat: 2, gross: 20 });
    expect(body.totals.receiving).toEqual({ events: 3, qty: 30 });
    expect(body.totals.inventory).toEqual({ qtyOnHand: 10, stockValue: 100 });

    // The aggregation must happen in SQL over the requested window and tenant scope.
    const saleArgs = db.sale.groupBy.mock.calls[0][0];
    expect(saleArgs.where.companyId).toBe('cc-co-001');
    expect(saleArgs.where.branchId).toBeUndefined();
    expect(saleArgs.where.date.gte).toBeInstanceOf(Date);
    expect(saleArgs.where.date.lt).toBeInstanceOf(Date);
    expect(db.purchaseInvoiceMirror.groupBy.mock.calls[0][0].by).toEqual(['branchId', 'isReturn']);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('pins a cashier to their own branch even when no branch is requested', async () => {
    const { status, body } = await get(`/api/reports/branch-summary?${RANGE}`, 'cashier');
    expect(status).toBe(200);
    expect(body.allBranches).toBe(false);
    expect(body.branchId).toBe('cc-br-001');
    expect(body.branches.map((b: any) => b.branchId)).toEqual(['cc-br-001']);
    expect(body.totals.sales).toEqual({ documents: 3, gross: 300, vat: 30, discount: 5 });

    expect(db.sale.groupBy.mock.calls[0][0].where.branchId).toEqual({ in: ['cc-br-001'] });
  });

  it('refuses a cashier asking for another branch', async () => {
    const { status, body } = await get(`/api/reports/branch-summary?${RANGE}&branchId=cc-br-002`, 'cashier');
    expect(status).toBe(403);
    expect(body.error).toMatch(/administrator/i);
    expect(db.sale.groupBy).not.toHaveBeenCalled();
  });

  it('lets an admin query one branch', async () => {
    const { status, body } = await get(`/api/reports/branch-summary?${RANGE}&branchId=cc-br-002`, 'admin');
    expect(status).toBe(200);
    expect(body.allBranches).toBe(false);
    expect(body.branchId).toBe('cc-br-002');
    expect(body.branches.map((b: any) => b.code)).toEqual(['JED']);
    expect(body.totals.returns).toEqual({ documents: 2, refund: 60 });
  });

  it('falls back to the terminal branch when no role claims admin', async () => {
    const { status, body } = await get(`/api/reports/branch-summary?${RANGE}`);
    expect(status).toBe(200);
    expect(body.branchId).toBe('cc-br-001');
    expect(body.branches).toHaveLength(1);
  });

  it.each([
    ['missing dates', '/api/reports/branch-summary', /must be an ISO date|valid ISO date/i],
    ['unparseable date', '/api/reports/branch-summary?from=not-a-date&to=2026-01-31', /valid ISO date/i],
    ['reversed range', '/api/reports/branch-summary?from=2026-02-01&to=2026-01-01', /on or after/i],
    ['range over 366 days', '/api/reports/branch-summary?from=2026-01-01&to=2027-02-04', /at most 366/i],
  ])('rejects an invalid date range: %s', async (_label, path, message) => {
    const { status, body } = await get(path, 'admin');
    expect(status).toBe(400);
    expect(body.error).toMatch(message);
  });

  it('accepts the inclusive boundary of a 366-day window', async () => {
    // 2024 is a leap year: Jan 1 .. Dec 31 inclusive is exactly 366 days.
    const { status } = await get('/api/reports/branch-summary?from=2024-01-01&to=2024-12-31', 'admin');
    expect(status).toBe(200);
  });
});
