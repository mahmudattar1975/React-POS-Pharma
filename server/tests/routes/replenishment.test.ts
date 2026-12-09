// Phase 0 replenishment: the shortage route over HTTP with an in-memory Prisma double.
// What these pin: the branch scope comes from the verified tenant (a cashier cannot read another
// branch by editing the query string), the response contains no cost/vendor fields, an unknown or
// inactive branch is a 404, and the rebuild endpoint is administrator-only.
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
  db: {
    branch: { findFirst: vi.fn() },
    replenishmentPolicy: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    replenishmentRequest: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    replenishmentRequestLine: { findMany: vi.fn(), update: vi.fn() },
    item: { findFirst: vi.fn(), findMany: vi.fn() },
    vendor: { findMany: vi.fn() },
    purchaseOrder: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    purchaseOrderLine: { groupBy: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    purchaseOrderSource: { groupBy: vi.fn(), create: vi.fn(), findMany: vi.fn() },
    stockTransfer: { create: vi.fn() },
    stockTransferLine: { groupBy: vi.fn() },
    purchaseLineMirror: { findMany: vi.fn() },
    batch: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  },
}));

vi.mock('../../src/db/prisma.js', () => ({ prisma: db }));

const BRANCH = {
  id: 'cc-br-001',
  code: 'RIY',
  nameEn: 'Riyadh',
  nameAr: 'الرياض',
  isHq: true,
};

const POLICY = {
  scopeType: 'company',
  scopeId: null,
  coverDays: 30,
  safetyMode: 'days',
  safetyDays: 3,
  serviceLevel: 0.95,
  branchLeadTimeDays: 2,
  salesWindowDays: 30,
  maxCoverDays: 45,
  nearExpiryDays: 90,
  minOrderQty: 0,
  orderMultipleOverride: null,
  autoSuggest: true,
};

const SOURCE_ROWS = [
  {
    itemId: 42,
    legacyId: 'itm-42',
    itemCode: 'ITM-042',
    barcode: '6281000000017',
    nameAr: 'بانادول',
    nameEn: 'Panadol',
    unit: 'كرتون',
    packSize: 25,
    reorderLevel: 0,
    maximumStock: null,
    qtySold: 300,
    qtyReturned: 0,
    netQty: 300,
    stockQty: 45,
    expiringQty: 7,
  },
  {
    itemId: 43,
    legacyId: 'itm-43',
    itemCode: 'ITM-043',
    barcode: '6281000000024',
    nameAr: 'صنف راكد',
    nameEn: 'Slow mover',
    unit: 'علبة',
    packSize: 1,
    reorderLevel: 0,
    maximumStock: null,
    qtySold: 0,
    qtyReturned: 0,
    netQty: 0,
    stockQty: 100,
    expiringQty: 0,
  },
];

let server: Server;
let base = '';

beforeAll(async () => {
  const { replenishmentRouter } = await import('../../src/routes/replenishment.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header('x-test-role');
    (req as any).tenant = {
      companyId: req.header('x-test-company') ?? 'cc-co-001',
      branchId: req.header('x-test-branch') ?? 'cc-br-001',
    };
    if (role === 'admin' || role === 'cashier') {
      (req as any).auth = { cashierId: 1, username: role, fullName: role, roles: [role], isAdmin: role === 'admin', claims: {} };
    }
    next();
  });
  app.use('/api/replenishment', replenishmentRouter);

  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  db.branch.findFirst.mockReset();
  db.replenishmentPolicy.findMany.mockReset();
  db.replenishmentPolicy.findFirst.mockReset();
  db.replenishmentPolicy.create.mockReset();
  db.replenishmentPolicy.update.mockReset();
  db.replenishmentRequest.findFirst.mockReset();
  db.replenishmentRequest.findMany.mockReset();
  db.replenishmentRequest.create.mockReset();
  db.replenishmentRequest.update.mockReset();
  db.replenishmentRequestLine.findMany.mockReset();
  db.replenishmentRequestLine.update.mockReset();
  db.item.findFirst.mockReset();
  db.item.findMany.mockReset();
  db.vendor.findMany.mockReset();
  db.purchaseOrder.findMany.mockReset();
  db.purchaseOrder.findFirst.mockReset();
  db.purchaseOrder.create.mockReset();
  db.purchaseOrder.update.mockReset();
  db.purchaseOrderLine.groupBy.mockReset();
  db.purchaseOrderSource.groupBy.mockReset();
  db.purchaseOrderSource.create.mockReset();
  db.purchaseLineMirror.findMany.mockReset();
  db.batch.findMany.mockReset();
  db.batch.findFirst.mockReset();
  db.batch.create.mockReset();
  db.batch.update.mockReset();
  db.purchaseOrderLine.findMany.mockReset();
  db.purchaseOrderLine.update.mockReset();
  db.purchaseOrderSource.findMany.mockReset();
  db.stockTransfer.create.mockReset();
  db.stockTransferLine.groupBy.mockReset();
  db.$queryRaw.mockReset();
  db.$executeRaw.mockReset();
  db.$transaction.mockReset();

  db.branch.findFirst.mockResolvedValue(BRANCH);
  db.replenishmentPolicy.findMany.mockResolvedValue([POLICY]);
  db.replenishmentPolicy.findFirst.mockResolvedValue(null);
  db.replenishmentPolicy.create.mockImplementation(async ({ data }: any) => ({
    id: 'pol-1',
    updatedAt: new Date('2026-12-09T10:00:00.000Z'),
    ...data,
  }));
  db.replenishmentPolicy.update.mockImplementation(async ({ data }: any) => ({
    id: 'pol-1',
    scopeType: 'company',
    scopeId: null,
    updatedAt: new Date('2026-12-09T10:00:00.000Z'),
    updatedBy: 'admin',
    ...data,
  }));
  // One $queryRaw serves three callers: shortage rows, create-snapshots, and the request-number
  // sequence inside the create transaction. Dispatch on the SQL text the way the real driver sees it.
  db.$queryRaw.mockImplementation(async (sql: any) => {
    const text = String(sql?.text ?? sql?.strings?.join(' ') ?? '');
    if (text.includes('NEXT VALUE FOR')) return [{ value: 7 }];
    if (text.includes('[sellableQty]')) return [{ itemId: 42, sellableQty: 40 }];
    return SOURCE_ROWS;
  });
  db.$executeRaw.mockResolvedValue(1);
  db.$transaction.mockImplementation(async (arg: any) => (Array.isArray(arg) ? [2, 5] : arg(db)));

  db.replenishmentRequest.findFirst.mockResolvedValue(null);
  db.replenishmentRequest.findMany.mockResolvedValue([]);
  db.replenishmentRequestLine.findMany.mockResolvedValue([]);
  db.replenishmentRequestLine.update.mockResolvedValue({});
  db.item.findFirst.mockResolvedValue(null);
  db.item.findMany.mockResolvedValue([]);
  db.vendor.findMany.mockResolvedValue([]);
  db.purchaseOrder.findMany.mockResolvedValue([]);
  db.purchaseOrder.findFirst.mockResolvedValue(null);
  db.purchaseOrderLine.groupBy.mockResolvedValue([]);
  db.purchaseOrderSource.groupBy.mockResolvedValue([]);
  db.purchaseOrderSource.create.mockResolvedValue({});
  db.purchaseLineMirror.findMany.mockResolvedValue([]);
  db.batch.findMany.mockResolvedValue([]);
  db.batch.findFirst.mockResolvedValue(null);
  db.batch.create.mockResolvedValue({});
  db.batch.update.mockResolvedValue({});
  db.purchaseOrderLine.findMany.mockResolvedValue([]);
  db.purchaseOrderLine.update.mockResolvedValue({});
  db.purchaseOrderSource.findMany.mockResolvedValue([]);
  db.stockTransfer.create.mockResolvedValue({});
  db.stockTransferLine.groupBy.mockResolvedValue([]);
  db.replenishmentRequest.create.mockImplementation(async ({ data }: any) => ({
    ...data,
    submittedAt: new Date('2026-12-09T10:00:00.000Z'),
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    lines: data.lines.create.map((line: any, i: number) => ({ ...line, lineNo: i + 1 })),
  }));
  db.replenishmentRequest.update.mockImplementation(async ({ data }: any) => ({
    id: 'rr-1',
    requestNo: 'BR-REQ-000007',
    companyId: 'cc-co-001',
    branchId: 'cc-br-001',
    status: data.status,
    priority: 'normal',
    neededBy: null,
    notes: null,
    requestedBy: 'cashier',
    submittedAt: new Date('2026-12-09T10:00:00.000Z'),
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    lines: [],
  }));
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  vi.doUnmock('../../src/db/prisma.js');
});

async function get(path: string, role: 'admin' | 'cashier' = 'cashier', branch = 'cc-br-001') {
  const res = await fetch(`${base}${path}`, {
    headers: { 'x-test-role': role, 'x-test-branch': branch },
  });
  return { status: res.status, text: await res.text() };
}

async function post(path: string, role: 'admin' | 'cashier', body: unknown) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'x-test-role': role, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

async function put(path: string, role: 'admin' | 'cashier', body: unknown) {
  const res = await fetch(`${base}${path}`, {
    method: 'PUT',
    headers: { 'x-test-role': role, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

describe('GET /api/replenishment/shortage', () => {
  it('returns the shortage DTO for the cashier’s own branch', async () => {
    const { status, text } = await get('/api/replenishment/shortage?limit=10');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.branch).toEqual(BRANCH);
    expect(body.window.days).toBe(30);
    expect(body.totals).toEqual({ items: 1, units: 300, outOfStock: 0, inSupply: 0 });
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      itemId: 'itm-42',
      suggestedQty: 300,
      packCount: 12,
      severity: 'soon',
    });

    // The tenant branch — never a query-string value — is what reaches SQL.
    const sqlCall = db.$queryRaw.mock.calls[0];
    expect(sqlCall).toBeTruthy();
    const args = db.branch.findFirst.mock.calls[0][0];
    expect(args.where).toEqual({ id: 'cc-br-001', companyId: 'cc-co-001', isActive: true });
  });

  it('never ships cost or vendor fields to a branch user', async () => {
    const { text } = await get('/api/replenishment/shortage');
    const body = JSON.parse(text);
    const keys = Object.keys(body.items[0]);
    expect(keys).not.toContain('costPrice');
    expect(keys).not.toContain('purchasePrice');
    expect(keys).not.toContain('vendorId');
    expect(keys).not.toContain('vendorName');
    expect(text).not.toContain('costPrice');
    expect(text).not.toContain('purchasePrice');
  });

  it('refuses a cashier who asks for another branch', async () => {
    const { status, text } = await get('/api/replenishment/shortage?branchId=cc-br-002', 'cashier');
    expect(status).toBe(403);
    expect(JSON.parse(text).error).toMatch(/administrator/i);
    expect(db.branch.findFirst).not.toHaveBeenCalled();
  });

  it('lets an administrator read a named branch', async () => {
    const { status } = await get('/api/replenishment/shortage?branchId=cc-br-002', 'admin', 'cc-br-001');
    expect(status).toBe(200);
    expect(db.branch.findFirst.mock.calls[0][0].where.id).toBe('cc-br-002');
  });

  it('returns 404 when the branch is unknown or inactive', async () => {
    db.branch.findFirst.mockResolvedValue(null);
    const { status } = await get('/api/replenishment/shortage', 'admin');
    expect(status).toBe(404);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('validates bad input instead of guessing', async () => {
    expect((await get('/api/replenishment/shortage?limit=abc')).status).toBe(400);
    expect((await get('/api/replenishment/shortage?asOf=not-a-date')).status).toBe(400);
  });
});

describe('POST /api/replenishment/rebuild-daily-sales', () => {
  it('is administrator-only', async () => {
    const { status } = await post('/api/replenishment/rebuild-daily-sales', 'cashier', { days: 3 });
    expect(status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('rebuilds the requested window for an admin', async () => {
    const { status, body } = await post('/api/replenishment/rebuild-daily-sales', 'admin', {
      branchId: 'cc-br-002',
      days: 7,
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ branchId: 'cc-br-002', days: 7, deleted: 2, inserted: 5 });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid day count', async () => {
    const { status } = await post('/api/replenishment/rebuild-daily-sales', 'admin', { days: 0 });
    expect(status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

// Phase 1: branch replenishment requests. Snapshots in SOURCE_ROWS: item 42 (Panadol) sells
// 300/30d with 38 sellable -> suggestion 300 base (12 packs of 25); item 43 never sold (manual).
function storedRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: 'rr-1',
    requestNo: 'BR-REQ-000007',
    companyId: 'cc-co-001',
    branchId: 'cc-br-001',
    status: 'submitted',
    priority: 'normal',
    neededBy: null,
    notes: null,
    requestedBy: 'cashier',
    submittedAt: new Date('2026-12-09T10:00:00.000Z'),
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    lines: [
      {
        id: 'line-1',
        lineNo: 1,
        itemId: 42,
        browserItemId: 'itm-42',
        itemNameEn: 'Panadol',
        itemNameAr: 'بانادول',
        orderUnit: 'كرتون',
        packFactor: 25,
        requestedQty: 12,
        baseQty: 300,
        approvedQty: null,
        allocatedQty: null,
        fulfilledQty: null,
        stockSnapshot: 45,
        sellableSnapshot: 38,
        avgDailySales: 10,
        coverDays: 3.8,
        targetQty: 330,
        suggestedQty: 300,
        inboundSnapshot: 0,
        reorderLevel: 0,
        maxLevel: null,
        reasonCode: 'cover_lt_7',
        overrideReason: null,
        lineStatus: 'pending',
      },
    ],
    ...overrides,
  };
}

describe('POST /api/replenishment/requests', () => {
  const line = { itemId: 'itm-42', itemRowId: '42', requestedQty: 12 };

  it('creates a submitted request with server-side snapshots and pack conversion', async () => {
    const { status, body } = await post('/api/replenishment/requests', 'cashier', { lines: [line] });
    expect(status).toBe(201);
    expect(body.duplicate).toBe(false);
    expect(body.request).toMatchObject({
      requestNo: 'BR-REQ-000007',
      status: 'submitted',
      branchId: 'cc-br-001',
      lineCount: 1,
      totalBaseQty: 300,
    });
    expect(body.request.lines[0]).toMatchObject({
      itemId: 'itm-42',
      packFactor: 25,
      requestedQty: 12,
      baseQty: 300,
      stockSnapshot: 45,
      sellableSnapshot: 38,
      suggestedQty: 300,
      reasonCode: 'cover_lt_7',
    });
    // Branch/company come from the tenant, never from the payload.
    const createArgs = db.replenishmentRequest.create.mock.calls[0][0];
    expect(createArgs.data.branchId).toBe('cc-br-001');
    expect(createArgs.data.companyId).toBe('cc-co-001');
  });

  it('returns the original request on an idempotent retry', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest());
    const { status, body } = await post('/api/replenishment/requests', 'cashier', {
      idempotencyKey: 'idem-1',
      lines: [line],
    });
    expect(status).toBe(200);
    expect(body.duplicate).toBe(true);
    expect(body.request.requestNo).toBe('BR-REQ-000007');
    expect(db.replenishmentRequest.create).not.toHaveBeenCalled();
  });

  it('refuses an item already on an open request (409, naming it)', async () => {
    db.replenishmentRequestLine.findMany.mockResolvedValue([
      { itemId: 42, request: { requestNo: 'BR-REQ-000003' } },
    ]);
    const { status, body } = await post('/api/replenishment/requests', 'cashier', { lines: [line] });
    expect(status).toBe(409);
    expect(body.error).toContain('Panadol');
    expect(body.error).toContain('BR-REQ-000003');
    expect(db.replenishmentRequest.create).not.toHaveBeenCalled();
  });

  it('requires an override reason when the quantity deviates >20% from the suggestion', async () => {
    const { status, body } = await post('/api/replenishment/requests', 'cashier', {
      lines: [{ ...line, requestedQty: 3 }],
    });
    expect(status).toBe(400);
    expect(body.error).toMatch(/override reason/i);
    expect(db.replenishmentRequest.create).not.toHaveBeenCalled();
  });

  it('requires an override reason for manual (no-sales) lines, then accepts them', async () => {
    const manual = { itemId: 'itm-43', itemRowId: '43', requestedQty: 2 };
    const refused = await post('/api/replenishment/requests', 'cashier', { lines: [manual] });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/manual request/i);

    const accepted = await post('/api/replenishment/requests', 'cashier', {
      lines: [{ ...manual, overrideReason: 'طلب يدوي' }],
    });
    expect(accepted.status).toBe(201);
    expect(accepted.body.request.lines[0]).toMatchObject({ reasonCode: 'manual', baseQty: 2 });
  });

  it('validates the payload shape', async () => {
    expect((await post('/api/replenishment/requests', 'cashier', { lines: [] })).status).toBe(400);
    expect(
      (await post('/api/replenishment/requests', 'cashier', { priority: 'whenever', lines: [line] })).status,
    ).toBe(400);
    expect(
      (await post('/api/replenishment/requests', 'cashier', { lines: [{ itemId: 'itm-42', requestedQty: 0 }] })).status,
    ).toBe(400);
    expect(db.replenishmentRequest.create).not.toHaveBeenCalled();
  });
});

describe('GET /api/replenishment/requests', () => {
  it('lists the cashier’s own branch requests', async () => {
    db.replenishmentRequest.findMany.mockResolvedValue([storedRequest()]);
    const { status, text } = await get('/api/replenishment/requests');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.requests).toHaveLength(1);
    expect(body.requests[0].requestNo).toBe('BR-REQ-000007');
    expect(db.replenishmentRequest.findMany.mock.calls[0][0].where).toMatchObject({
      companyId: 'cc-co-001',
      branchId: 'cc-br-001',
    });
  });

  it('refuses a cashier asking for another branch’s requests', async () => {
    const { status } = await get('/api/replenishment/requests?branchId=cc-br-002', 'cashier');
    expect(status).toBe(403);
    expect(db.replenishmentRequest.findMany).not.toHaveBeenCalled();
  });

  it('rejects an unknown status filter', async () => {
    const { status } = await get('/api/replenishment/requests?status=bogus', 'admin');
    expect(status).toBe(400);
  });
});

describe('POST /api/replenishment/requests/:id/cancel', () => {
  it('cancels a submitted request from its own branch', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest());
    const { status, body } = await post('/api/replenishment/requests/rr-1/cancel', 'cashier', {});
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, alreadyCancelled: false });
    expect(body.request.status).toBe('cancelled');
  });

  it('refuses a cashier cancelling another branch’s request', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest({ branchId: 'cc-br-002' }));
    const { status } = await post('/api/replenishment/requests/rr-1/cancel', 'cashier', {});
    expect(status).toBe(403);
    expect(db.replenishmentRequest.update).not.toHaveBeenCalled();
  });

  it('is idempotent for an already-cancelled request', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest({ status: 'cancelled' }));
    const { status, body } = await post('/api/replenishment/requests/rr-1/cancel', 'cashier', {});
    expect(status).toBe(200);
    expect(body.alreadyCancelled).toBe(true);
    expect(db.replenishmentRequest.update).not.toHaveBeenCalled();
  });
});

// Phase 2 (HQ): inbox decisions, consolidation, purchase orders.
const ITEM_42_MASTER = {
  id: 42,
  legacyId: 'itm-42',
  itemCode: 'ITM-042',
  barcode: '6281000000017',
  nameAr: 'بانادول',
  nameEn: 'Panadol',
  unit: 'كرتون',
  packSize: 25,
  vendorId: 5,
  vendorNo: 'VN5',
  costPrice: 30,
  vatRate: 0.15,
  isActive: true,
};
const VENDOR_5 = { vendorId: 5, vendorNo: 'VN5', nameEn: 'United', nameAr: 'المتحدة' };

function storedPo(overrides: Record<string, unknown> = {}) {
  return {
    id: 'po-1',
    poNo: 'PO-000003',
    companyId: 'cc-co-001',
    branchId: 'cc-br-001',
    vendorId: '5',
    vendorNo: 'VN5',
    vendorNameEn: 'United',
    vendorNameAr: 'المتحدة',
    status: 'draft',
    orderDate: new Date('2026-12-09'),
    expectedDate: null,
    currency: 'SAR',
    subtotal: 570,
    vat: 85.5,
    total: 655.5,
    notes: null,
    createdBy: 'admin',
    approvedBy: null,
    rowVersion: 1,
    lines: [
      {
        lineNo: 1,
        itemId: 42,
        browserItemId: 'itm-42',
        itemNameEn: 'Panadol',
        itemNameAr: 'بانادول',
        orderUnit: 'كرتون',
        packFactor: 25,
        orderedQty: 19,
        baseQty: 475,
        unitCost: 30,
        receivedQty: 0,
        vatRate: 0.15,
        lineTotal: 570,
      },
    ],
    ...overrides,
  };
}

describe('HQ inbox decisions', () => {
  it('partially approves a line and marks the header partially_approved (admin only)', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest({ rowVersion: 1 }));
    db.replenishmentRequest.update.mockResolvedValue(storedRequest({ status: 'partially_approved', rowVersion: 2 }));
    const { status, body } = await post('/api/replenishment/requests/rr-1/approve', 'admin', {
      lines: [{ lineId: 'line-1', approvedQty: 10 }],
      note: 'partial',
    });
    expect(status).toBe(200);
    expect(body.request.status).toBe('partially_approved');
    expect(db.replenishmentRequestLine.update.mock.calls[0][0].data).toMatchObject({
      approvedQty: 10,
      lineStatus: 'partially_approved',
    });
    expect(db.replenishmentRequest.update.mock.calls[0][0].data.status).toBe('partially_approved');
  });

  it('fully approves when every line is approved in full', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest({ rowVersion: 1 }));
    db.replenishmentRequest.update.mockResolvedValue(storedRequest({ status: 'approved', rowVersion: 2 }));
    const { status } = await post('/api/replenishment/requests/rr-1/approve', 'admin', {
      lines: [{ lineId: 'line-1', approvedQty: 12 }],
    });
    expect(status).toBe(200);
    expect(db.replenishmentRequest.update.mock.calls[0][0].data.status).toBe('approved');
  });

  it('refuses approval above the requested quantity and stale rowVersion', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest({ rowVersion: 3 }));
    const tooMuch = await post('/api/replenishment/requests/rr-1/approve', 'admin', {
      lines: [{ lineId: 'line-1', approvedQty: 13 }],
    });
    expect(tooMuch.status).toBe(400);
    const stale = await post('/api/replenishment/requests/rr-1/approve', 'admin', {
      lines: [{ lineId: 'line-1', approvedQty: 12 }],
      rowVersion: 1,
    });
    expect(stale.status).toBe(409);
    expect(db.replenishmentRequestLine.update).not.toHaveBeenCalled();
  });

  it('is idempotent once decided', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest({ status: 'approved' }));
    const { status, body } = await post('/api/replenishment/requests/rr-1/approve', 'admin', {
      lines: [{ lineId: 'line-1', approvedQty: 12 }],
    });
    expect(status).toBe(200);
    expect(body.alreadyDecided).toBe(true);
    expect(db.replenishmentRequest.update).not.toHaveBeenCalled();
  });

  it('forbids cashiers from deciding', async () => {
    const { status } = await post('/api/replenishment/requests/rr-1/approve', 'cashier', {
      lines: [{ lineId: 'line-1', approvedQty: 12 }],
    });
    expect(status).toBe(403);
    expect(db.replenishmentRequest.findFirst).not.toHaveBeenCalled();
  });

  it('requires a note to reject, then rejects all lines', async () => {
    db.replenishmentRequest.findFirst.mockResolvedValue(storedRequest());
    db.replenishmentRequest.update.mockResolvedValue(storedRequest({ status: 'rejected', rowVersion: 2 }));
    expect((await post('/api/replenishment/requests/rr-1/reject', 'admin', {})).status).toBe(400);

    const { status, body } = await post('/api/replenishment/requests/rr-1/reject', 'admin', {
      note: 'covered by transfer',
    });
    expect(status).toBe(200);
    expect(body.request.status).toBe('rejected');
    expect(db.replenishmentRequestLine.update.mock.calls[0][0].data).toMatchObject({
      approvedQty: 0,
      lineStatus: 'rejected',
    });
  });

  it('lists HQ requests across branches for admins only', async () => {
    db.replenishmentRequest.findMany.mockResolvedValue([storedRequest({ branchId: 'cc-br-002' })]);
    const ok = await get('/api/replenishment/hq/requests?status=submitted', 'admin');
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.text).requests[0].branchId).toBe('cc-br-002');
    expect((await get('/api/replenishment/hq/requests', 'cashier')).status).toBe(403);
  });
});

describe('GET /api/replenishment/hq/consolidation', () => {
  function seedConsolidation() {
    db.branch.findFirst.mockResolvedValue(BRANCH); // RIY = HQ
    db.replenishmentRequestLine.findMany.mockResolvedValue([
      {
        itemId: 42,
        packFactor: 25,
        requestedQty: 12,
        approvedQty: 10,
        request: { branchId: 'cc-br-002' },
      },
    ]);
    db.item.findMany.mockResolvedValue([ITEM_42_MASTER]);
    db.vendor.findMany.mockResolvedValue([VENDOR_5]);
    db.purchaseOrderLine.groupBy.mockResolvedValue([
      { itemId: 42, _sum: { baseQty: 50, receivedQty: 0 } },
    ]);
  }

  it('pools branch demand + HQ need - HQ stock - inbound, rounded to packs', async () => {
    seedConsolidation();
    const { status, text } = await get('/api/replenishment/hq/consolidation', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    // branchDemand 10*25=250; HQ need 300 (RIY shortage); stock 40; inbound 50 -> net 460 -> 475 (19 packs)
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({
      itemRowId: '42',
      branchDemandQty: 250,
      branchBreakdown: [{ branchId: 'cc-br-002', qty: 250 }],
      hqNeedQty: 300,
      hqStockQty: 40,
      inboundQty: 50,
      netQty: 460,
      purchaseQty: 475,
      purchasePacks: 19,
      vendorNo: 'VN5',
      vendorNameEn: 'United',
      estTotal: 570,
    });
    expect(body.totals).toMatchObject({ items: 1, purchaseUnits: 475, vendors: 1 });
  });

  it('is administrator-only', async () => {
    expect((await get('/api/replenishment/hq/consolidation', 'cashier')).status).toBe(403);
  });

  it('prices from the latest purchase invoice for the preferred vendor, not the item master', async () => {
    seedConsolidation();
    // Master costPrice is 30; the vendor's latest invoice line says 40/pack — purchasing wins.
    db.purchaseLineMirror.findMany.mockResolvedValue([
      { itemId: 42, unitCostPrice: 40, purchaseInvoice: { vendorNo: 'VN5', date: new Date('2026-12-01') } },
    ]);
    const { status, text } = await get('/api/replenishment/hq/consolidation', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.rows[0]).toMatchObject({ unitCostEstimate: 40, costSource: 'purchase_invoice', estTotal: 760 });
  });

  it('falls back to the newest HQ batch cost (per base unit x pack) before the master', async () => {
    seedConsolidation();
    db.batch.findMany.mockResolvedValue([{ itemId: 42, costPrice: 1.2 }]);
    const { status, text } = await get('/api/replenishment/hq/consolidation', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    // 1.2 per base unit x 25 per pack = 30/pack — same number as the master here, different source.
    expect(body.rows[0]).toMatchObject({ unitCostEstimate: 30, costSource: 'batch' });
  });
});

describe('HQ purchase orders', () => {
  function seedPoCreate() {
    db.branch.findFirst.mockResolvedValue(BRANCH);
    db.item.findMany.mockResolvedValue([ITEM_42_MASTER]);
    db.vendor.findMany.mockResolvedValue([VENDOR_5]);
    db.replenishmentRequestLine.findMany.mockResolvedValue([
      {
        id: 'line-1',
        itemId: 42,
        packFactor: 25,
        approvedQty: 10,
        request: { priority: 'normal', submittedAt: new Date('2026-12-09T09:00:00.000Z') },
      },
    ]);
    db.purchaseOrderSource.groupBy.mockResolvedValue([]);
    db.purchaseOrder.create.mockImplementation(async ({ data }: any) => ({
      ...data,
      id: 'po-1',
      lines: data.lines.create.map((line: any, i: number) => ({ ...line, id: `pol-${i + 1}`, lineNo: i + 1 })),
    }));
  }

  it('creates a draft PO grouped by vendor with sources linked to approved lines', async () => {
    seedPoCreate();
    const { status, body } = await post('/api/replenishment/hq/orders', 'admin', {
      lines: [{ itemId: 'itm-42', itemRowId: '42', orderedQty: 19 }],
    });
    expect(status).toBe(201);
    expect(body.orders).toHaveLength(1);
    expect(body.orders[0]).toMatchObject({
      poNo: 'PO-000007',
      status: 'draft',
      vendorNameEn: 'United',
      subtotal: 570,
      vat: 85.5,
      total: 655.5,
    });
    expect(body.orders[0].lines[0]).toMatchObject({ orderedQty: 19, baseQty: 475, unitCost: 30, lineTotal: 570 });
    // Approved base is 250 (10 packs); the PO buys 475, so only 250 sources to the branch line.
    expect(db.purchaseOrderSource.create.mock.calls[0][0].data).toMatchObject({
      requestLineId: 'line-1',
      qtyBase: 250,
    });
  });

  it('snapshots the purchase-invoice cost onto the PO line when one exists', async () => {
    seedPoCreate();
    db.purchaseLineMirror.findMany.mockResolvedValue([
      { itemId: 42, unitCostPrice: 40, purchaseInvoice: { vendorNo: 'VN5', date: new Date('2026-12-01') } },
    ]);
    const { status, body } = await post('/api/replenishment/hq/orders', 'admin', {
      lines: [{ itemId: 'itm-42', itemRowId: '42', orderedQty: 19 }],
    });
    expect(status).toBe(201);
    expect(body.orders[0].lines[0]).toMatchObject({ unitCost: 40, lineTotal: 760 });
    expect(body.orders[0]).toMatchObject({ subtotal: 760, vat: 114, total: 874 });
  });

  it('refuses items without a preferred vendor', async () => {
    db.branch.findFirst.mockResolvedValue(BRANCH);
    db.item.findMany.mockResolvedValue([{ ...ITEM_42_MASTER, vendorId: null, vendorNo: null }]);
    db.vendor.findMany.mockResolvedValue([]);
    const { status, body } = await post('/api/replenishment/hq/orders', 'admin', {
      lines: [{ itemId: 'itm-42', itemRowId: '42', orderedQty: 1 }],
    });
    expect(status).toBe(400);
    expect(body.error).toMatch(/no preferred vendor/i);
    expect(db.purchaseOrder.create).not.toHaveBeenCalled();
  });

  it('lists orders for admins and sends a draft idempotently', async () => {
    db.purchaseOrder.findMany.mockResolvedValue([storedPo()]);
    expect((await get('/api/replenishment/hq/orders', 'cashier')).status).toBe(403);
    const list = await get('/api/replenishment/hq/orders', 'admin');
    expect(list.status).toBe(200);
    expect(JSON.parse(list.text).orders[0].poNo).toBe('PO-000003');

    db.purchaseOrder.findFirst.mockResolvedValue(storedPo());
    db.purchaseOrder.update.mockImplementation(async ({ data }: any) => storedPo({ status: data.status }));
    const sent = await post('/api/replenishment/hq/orders/po-1/send', 'admin', {});
    expect(sent.status).toBe(200);
    expect(sent.body.order.status).toBe('sent');

    db.purchaseOrder.findFirst.mockResolvedValue(storedPo({ status: 'sent' }));
    const again = await post('/api/replenishment/hq/orders/po-1/send', 'admin', {});
    expect(again.status).toBe(200);
    expect(again.body.alreadySent).toBe(true);
  });
});

// Phase 3: allocation preview/confirm, PO receiving, branch receipt.
const DEMAND_LINE = {
  id: 'line-1',
  itemId: 42,
  browserItemId: 'itm-42',
  itemNameEn: 'Panadol',
  itemNameAr: 'بانادول',
  orderUnit: 'كرتون',
  packFactor: 25,
  approvedQty: 10,
  coverDays: 3.8,
  lineStatus: 'approved',
  request: {
    id: 'rr-1',
    requestNo: 'BR-REQ-000007',
    branchId: 'cc-br-002',
    priority: 'critical',
    status: 'approved',
    submittedAt: new Date('2026-12-09T09:00:00.000Z'),
  },
};

const FEFO_BATCHES = [
  { itemId: 42, batchNo: 'B-EARLY', expiryDate: new Date('2027-01-01'), qtyOnHand: 8, costPrice: 1.2 },
  { itemId: 42, batchNo: 'B-LATE', expiryDate: new Date('2028-01-01'), qtyOnHand: 100, costPrice: 1.2 },
];

describe('allocation preview', () => {
  function seedPreview() {
    db.branch.findFirst.mockResolvedValue(BRANCH);
    db.replenishmentRequestLine.findMany.mockResolvedValue([DEMAND_LINE]);
    db.stockTransferLine.groupBy.mockImplementation(async (args: any) =>
      (args.by ?? []).includes('batchNo')
        ? []
        : [{ sourceRequestLineId: 'line-1', _sum: { qty: 50 } }],
    );
    db.batch.findMany.mockResolvedValue(FEFO_BATCHES);
    db.purchaseOrderSource.findMany.mockResolvedValue([
      {
        requestLineId: 'line-1',
        qtyBase: 40,
        poLine: { po: { poNo: 'PO-000001', status: 'sent', expectedDate: new Date('2026-12-20') } },
      },
    ]);
  }

  it('shows FEFO availability, sourced inbound, and the backorder remainder', async () => {
    seedPreview();
    const { status, text } = await get('/api/replenishment/hq/allocation/preview', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    // approved 250 - transferred 50 = 200 remaining; pool 108 now; inbound sourced 40; backorder 52.
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({
      requestNo: 'BR-REQ-000007',
      branchId: 'cc-br-002',
      remainingBaseQty: 200,
      suggestedAllocQty: 108,
      incomingSourcedQty: 40,
      incomingPo: { poNo: 'PO-000001', status: 'sent', expectedDate: '2026-12-20' },
      backorderQty: 52,
    });
    expect(body.rows[0].fefoBatches[0]).toMatchObject({ batchNo: 'B-EARLY', availableQty: 8 });
    expect(body.totals).toMatchObject({ lines: 1, allocatableUnits: 108, backorderUnits: 52 });
  });

  it('is administrator-only', async () => {
    expect((await get('/api/replenishment/hq/allocation/preview', 'cashier')).status).toBe(403);
  });

  it('splits a short pool proportionally across normal-priority lines', async () => {
    seedPreview();
    const normalLine = (id: string, packs: number, minutes: number) => ({
      ...DEMAND_LINE,
      id,
      approvedQty: packs,
      lineStatus: 'approved',
      request: {
        ...DEMAND_LINE.request,
        id: `rr-${id}`,
        requestNo: `BR-REQ-${id}`,
        priority: 'normal',
        submittedAt: new Date(Date.UTC(2026, 11, 9, 9, minutes)),
      },
    });
    db.replenishmentRequestLine.findMany.mockResolvedValue([
      normalLine('line-1', 4, 0), // remaining 100
      normalLine('line-2', 12, 30), // remaining 300
    ]);
    db.stockTransferLine.groupBy.mockImplementation(async (args: any) =>
      (args.by ?? []).includes('batchNo') ? [] : [],
    );
    db.batch.findMany.mockResolvedValue([
      { itemId: 42, batchNo: 'ONLY', expiryDate: new Date('2028-01-01'), qtyOnHand: 100, costPrice: 1.2 },
    ]);
    db.purchaseOrderSource.findMany.mockResolvedValue([]);

    const { status, text } = await get('/api/replenishment/hq/allocation/preview', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    const suggested = new Map(body.rows.map((r: any) => [r.requestLineId, r.suggestedAllocQty]));
    expect(suggested.get('line-1')).toBe(25);
    expect(suggested.get('line-2')).toBe(75);
  });
});

describe('allocation confirm', () => {
  function seedConfirm() {
    db.branch.findFirst.mockResolvedValue(BRANCH);
    db.replenishmentRequestLine.findMany.mockResolvedValue([DEMAND_LINE]);
    db.stockTransferLine.groupBy.mockResolvedValue([]);
    db.batch.findMany.mockResolvedValue(FEFO_BATCHES);
    db.stockTransfer.create.mockImplementation(async ({ data }: any) => ({ ...data, id: data.id }));
    db.replenishmentRequest.update.mockImplementation(async ({ data }: any) =>
      storedRequest({ status: data.status }),
    );
  }

  it('creates a pending FEFO transfer linked to the request line', async () => {
    seedConfirm();
    const { status, body } = await post('/api/replenishment/hq/allocation/confirm', 'admin', {
      decisions: [{ requestLineId: 'line-1', qtyBase: 100 }],
    });
    expect(status).toBe(201);
    expect(body.transfers).toHaveLength(1);
    expect(body.transfers[0]).toMatchObject({
      transferNo: 'RIY-TRF-000007',
      toBranchId: 'cc-br-002',
      sourceRequestId: 'rr-1',
      lineCount: 2,
      totalQty: 100,
    });
    const createArgs = db.stockTransfer.create.mock.calls[0][0];
    expect(createArgs.data).toMatchObject({ status: 'pending', fromBranchId: 'cc-br-001', sourceRequestId: 'rr-1' });
    // FEFO: the early batch is drained first (8), then the late batch supplies the rest (92).
    expect(createArgs.data.lines.create[0]).toMatchObject({ batchNo: 'B-EARLY', qty: 8, sourceRequestLineId: 'line-1' });
    expect(createArgs.data.lines.create[1]).toMatchObject({ batchNo: 'B-LATE', qty: 92 });
  });

  it('refuses more than the remaining need or than HQ stock can supply', async () => {
    seedConfirm();
    const tooMuch = await post('/api/replenishment/hq/allocation/confirm', 'admin', {
      decisions: [{ requestLineId: 'line-1', qtyBase: 300 }],
    });
    expect(tooMuch.status).toBe(400);
    const tooLittleStock = await post('/api/replenishment/hq/allocation/confirm', 'admin', {
      decisions: [{ requestLineId: 'line-1', qtyBase: 250 }],
    });
    expect(tooLittleStock.status).toBe(409);
    expect(db.stockTransfer.create).not.toHaveBeenCalled();
  });

  it('is administrator-only', async () => {
    const { status } = await post('/api/replenishment/hq/allocation/confirm', 'cashier', {
      decisions: [{ requestLineId: 'line-1', qtyBase: 10 }],
    });
    expect(status).toBe(403);
    expect(db.stockTransfer.create).not.toHaveBeenCalled();
  });
});

describe('PO receiving & branch receipt', () => {
  it('receives a sent PO into HQ batches at the PO line actual cost', async () => {
    const poLine = { ...storedPo().lines[0], id: 'pol-1', receivedQty: 0 };
    db.purchaseOrder.findFirst.mockResolvedValue(storedPo({ status: 'sent', lines: [poLine] }));
    db.batch.findFirst.mockResolvedValue(null);
    db.purchaseOrderLine.findMany.mockResolvedValue([{ ...poLine, receivedQty: 475 }]);
    db.purchaseOrder.update.mockImplementation(async ({ data }: any) =>
      storedPo({ status: data.status, lines: [{ ...poLine, receivedQty: 475 }] }),
    );
    const { status, body } = await post('/api/replenishment/hq/orders/po-1/receive', 'admin', {
      lines: [{ poLineId: 'pol-1', receivedPacks: 19, batchNo: 'PO-B1', expiryDate: '2028-06-01' }],
    });
    expect(status).toBe(200);
    expect(body.order.status).toBe('received');
    // 19 packs x 25 = 475 base units; cost per base unit = 30/pack / 25 = 1.2.
    expect(db.batch.create.mock.calls[0][0].data).toMatchObject({
      branchId: 'cc-br-001',
      batchNo: 'PO-B1',
      qtyOnHand: 475,
      costPrice: 1.2,
    });
  });

  it('refuses receiving a draft PO', async () => {
    db.purchaseOrder.findFirst.mockResolvedValue(storedPo({ status: 'draft' }));
    const { status } = await post('/api/replenishment/hq/orders/po-1/receive', 'admin', {
      lines: [{ poLineId: 'pol-1', receivedPacks: 1, batchNo: 'X', expiryDate: '2028-01-01' }],
    });
    expect(status).toBe(409);
    expect(db.batch.create).not.toHaveBeenCalled();
  });

  it('branch can confirm receipt only once approved transfers fully cover approved quantities', async () => {
    const allocatedRequest = storedRequest({
      status: 'allocated',
      branchId: 'cc-br-001',
      lines: [{ ...storedRequest().lines[0], approvedQty: 12 }],
    });
    db.replenishmentRequest.findFirst.mockResolvedValue(allocatedRequest);
    db.replenishmentRequest.update.mockImplementation(async ({ data }: any) =>
      storedRequest({ status: data.status }),
    );
    db.stockTransferLine.groupBy.mockResolvedValue([{ sourceRequestLineId: 'line-1', _sum: { qty: 100 } }]);
    const short = await post('/api/replenishment/requests/rr-1/receive', 'cashier', {});
    expect(short.status).toBe(409);

    db.stockTransferLine.groupBy.mockResolvedValue([{ sourceRequestLineId: 'line-1', _sum: { qty: 300 } }]);
    const { status, body } = await post('/api/replenishment/requests/rr-1/receive', 'cashier', {});
    expect(status).toBe(200);
    expect(body.request.status).toBe('received');
    expect(db.replenishmentRequestLine.update.mock.calls[0][0].data).toMatchObject({
      fulfilledQty: 12,
      lineStatus: 'fulfilled',
    });
  });
});

// Phase 4: policies, reports, notifications.
describe('policies API', () => {
  it('creates a branch policy (admin only) and stamps the actor', async () => {
    const { status, body } = await put('/api/replenishment/policies', 'admin', {
      scopeType: 'branch',
      scopeId: 'cc-br-002',
      coverDays: 14,
      safetyDays: 2,
    });
    expect(status).toBe(200);
    expect(body.policy).toMatchObject({ scopeType: 'branch', scopeId: 'cc-br-002', coverDays: 14, updatedBy: 'admin' });
    expect((await put('/api/replenishment/policies', 'cashier', { scopeType: 'company', coverDays: 7 })).status).toBe(403);
  });

  it('updates an existing scope instead of duplicating it', async () => {
    db.replenishmentPolicy.findFirst.mockResolvedValue({ id: 'pol-9' });
    const { status } = await put('/api/replenishment/policies', 'admin', {
      scopeType: 'company',
      coverDays: 45,
    });
    expect(status).toBe(200);
    expect(db.replenishmentPolicy.update.mock.calls[0][0].where).toEqual({ id: 'pol-9' });
    expect(db.replenishmentPolicy.create).not.toHaveBeenCalled();
  });

  it('validates ranges and scope shape', async () => {
    expect((await put('/api/replenishment/policies', 'admin', { scopeType: 'company', coverDays: 0 })).status).toBe(400);
    expect((await put('/api/replenishment/policies', 'admin', { scopeType: 'branch', coverDays: 7 })).status).toBe(400);
    expect(
      (await put('/api/replenishment/policies', 'admin', { scopeType: 'company', coverDays: 30, maxCoverDays: 10 })).status,
    ).toBe(400);
    expect(db.replenishmentPolicy.create).not.toHaveBeenCalled();
  });

  it('resolves the effective policy for a branch', async () => {
    const { status, text } = await get('/api/replenishment/policies/effective?branchId=cc-br-002', 'admin');
    expect(status).toBe(200);
    expect(JSON.parse(text).policy.coverDays).toBe(30);
  });
});

describe('reports API', () => {
  it('computes fill rate per branch from decided lines and approved transfers', async () => {
    db.replenishmentRequestLine.findMany.mockResolvedValue([
      { id: 'line-1', requestedQty: 12, approvedQty: 10, packFactor: 25, request: { branchId: 'cc-br-002' } },
      { id: 'line-2', requestedQty: 4, approvedQty: 4, packFactor: 10, request: { branchId: 'cc-br-002' } },
    ]);
    db.stockTransferLine.groupBy.mockResolvedValue([
      { sourceRequestLineId: 'line-1', _sum: { qty: 200 } },
      { sourceRequestLineId: 'line-2', _sum: { qty: 40 } },
    ]);
    const { status, text } = await get('/api/replenishment/reports/fill-rate', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    // requested 300+40=340; approved 250+40=290; fulfilled 240. approval 290/340=.8529, fill 240/290=.8276
    expect(body.rows[0]).toMatchObject({
      branchId: 'cc-br-002',
      requestedBaseQty: 340,
      approvedBaseQty: 290,
      fulfilledBaseQty: 240,
      approvalRate: 0.8529,
      fillRate: 0.8276,
    });
    expect((await get('/api/replenishment/reports/fill-rate', 'cashier')).status).toBe(403);
  });

  it('computes cycle-time stats over received requests', async () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 9) + h * 3_600_000);
    db.replenishmentRequest.findMany.mockResolvedValue([
      { submittedAt: at(0), reviewedAt: at(2), updatedAt: at(50) },
      { submittedAt: at(0), reviewedAt: at(4), updatedAt: at(100) },
    ]);
    const { status, text } = await get('/api/replenishment/reports/cycle-time', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.receivedRequests).toBe(2);
    expect(body.submitToReview).toMatchObject({ count: 2, avgHours: 3 });
    expect(body.submitToReceive).toMatchObject({ count: 2, avgHours: 75, p95Hours: 100 });
  });

  it('computes vendor OTIF and average lateness', async () => {
    db.purchaseOrder.findMany.mockResolvedValue([
      { vendorId: '5', vendorNo: 'VN5', vendorNameEn: 'United', expectedDate: new Date('2026-12-01'), updatedAt: new Date('2026-11-30') },
      { vendorId: '5', vendorNo: 'VN5', vendorNameEn: 'United', expectedDate: new Date('2026-12-01'), updatedAt: new Date('2026-12-04') },
      { vendorId: '7', vendorNo: 'VN7', vendorNameEn: 'Other', expectedDate: null, updatedAt: new Date('2026-12-02') },
    ]);
    const { status, text } = await get('/api/replenishment/reports/vendor-otif', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    const united = body.rows.find((r: any) => r.vendorId === '5');
    expect(united).toMatchObject({ datedReceived: 2, onTime: 1, otifRate: 0.5, avgDaysLate: 3 });
    expect(body.totals).toMatchObject({ datedReceived: 2, onTime: 1, otifRate: 0.5 });
  });

  it('computes suggestion accuracy (accepted as suggested vs edited)', async () => {
    db.replenishmentRequestLine.findMany.mockResolvedValue([
      { id: 'l1', requestedQty: 12, packFactor: 25, suggestedQty: 300, overrideReason: null, request: { branchId: 'cc-br-002' } },
      { id: 'l2', requestedQty: 10, packFactor: 25, suggestedQty: 300, overrideReason: 'حاجة أقل', request: { branchId: 'cc-br-002' } },
    ]);
    const { status, text } = await get('/api/replenishment/reports/suggestion-accuracy', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.rows[0]).toMatchObject({ branchId: 'cc-br-002', lines: 2, accepted: 1, edited: 1, accuracyRate: 0.5 });
  });
});

describe('notifications API', () => {
  it('flags SLA breaches and overdue POs for admins', async () => {
    const twoDaysAgo = new Date(Date.now() - 48 * 3_600_000);
    db.replenishmentRequest.findMany.mockImplementation(async (args: any) => {
      const status = args?.where?.status;
      if (status === 'submitted') {
        return [
          { requestNo: 'BR-REQ-1', branchId: 'cc-br-002', priority: 'critical', submittedAt: twoDaysAgo },
          { requestNo: 'BR-REQ-2', branchId: 'cc-br-002', priority: 'normal', submittedAt: new Date() },
        ];
      }
      return [];
    });
    db.purchaseOrder.findMany.mockResolvedValue([
      { poNo: 'PO-1', branchId: 'cc-br-001', expectedDate: new Date(Date.now() - 24 * 3_600_000) },
    ]);
    const { status, text } = await get('/api/replenishment/notifications', 'admin');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.items.map((i: any) => i.type)).toEqual(['sla_breach', 'po_overdue']);
    expect(body.items[0]).toMatchObject({ requestNo: 'BR-REQ-1', severity: 'critical' });
  });

  it('scopes branch notifications to their own branch decisions', async () => {
    db.replenishmentRequest.findMany.mockImplementation(async (args: any) => {
      const where = args?.where ?? {};
      const decided = where.status && typeof where.status === 'object';
      return decided
        ? [{ requestNo: 'BR-REQ-9', branchId: 'cc-br-001', status: 'approved', reviewedAt: new Date() }]
        : [];
    });
    db.$queryRaw.mockResolvedValue(SOURCE_ROWS);
    const { status, text } = await get('/api/replenishment/notifications', 'cashier', 'cc-br-001');
    expect(status).toBe(200);
    const body = JSON.parse(text);
    expect(body.items.some((i: any) => i.type === 'request_decided' && i.requestNo === 'BR-REQ-9')).toBe(true);
  });
});
