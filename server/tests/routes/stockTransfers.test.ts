// Phase 5.4 (Governance §14): inter-branch stock transfers.
// The route is exercised over HTTP against an in-memory, query-aware Prisma double. The important
// guarantees pinned here are the ledger ones: the source branch comes from the tenant, only an admin
// can decide, approval is idempotent, insufficient stock rolls the whole movement back, and a cashier
// can never cancel/see another branch's transfer.
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

interface Header {
  id: string;
  transferNo: string;
  companyId: string;
  fromBranchId: string;
  toBranchId: string;
  status: string;
  notes: string | null;
  requestedBy: string | null;
  requestedAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
}

const { db, state } = vi.hoisted(() => {
  const state = {
    destinationMissingId: '',
    existingTransfer: null as any,
    header: null as any,
    lines: [] as any[],
    sourceBatch: null as any,
    destBatch: null as any,
    listRows: [] as any[],
  };

  function sqlText(query: any): string {
    if (query && typeof query === 'object' && typeof query.sql === 'string') return query.sql;
    return Array.isArray(query) ? query.join('?') : String(query ?? '');
  }
  const has = (query: any, needle: string) => sqlText(query).includes(needle);

  const db: any = {
    item: {
      findFirst: vi.fn(async ({ where }: any) => {
        const values = (where.OR ?? []).map((part: any) => part.legacyId ?? part.itemCode ?? part.barcode);
        if (values.includes('missing-item')) return null;
        return { id: 10, legacyId: 'itm-1', itemCode: 'ITM-001', barcode: '6281007320999' };
      }),
    },
    branch: {
      findFirst: vi.fn(async ({ where, select }: any) => {
        // assertBranchAcceptsWrites: { select: { isActive: true } }
        if (select?.isActive === true && select?.id !== true) return { isActive: true };
        // Source code lookup: { select: { code: true } }
        if (select?.code === true && select?.id !== true) return { code: 'RIY' };
        // Destination lookup: { select: { id, code, isActive } }
        if (where?.id === state.destinationMissingId) return null;
        return { id: where.id, code: where.id === 'cc-br-002' ? 'JED' : 'RIY', isActive: true };
      }),
    },
    $queryRaw: vi.fn(async (query: any) => {
      if (has(query, 'NEXT VALUE FOR')) return [{ value: 7 }];
      if (has(query, '[stock_transfers] WITH')) return state.header ? [state.header] : [];
      if (has(query, 'FROM [stock_transfers] t')) return state.listRows;
      if (has(query, 'FROM [stock_transfers]')) return state.existingTransfer ? [state.existingTransfer] : [];
      if (has(query, 'FROM [stock_transfer_lines]')) return state.lines;
      // Both batch lookups lock (`WITH (UPDLOCK, ROWLOCK)`); only the source one selects the
      // commercial columns it hands to the destination copy.
      if (has(query, 'FROM [batches] WITH') && has(query, '[purchasePrice]')) {
        return state.sourceBatch ? [state.sourceBatch] : [];
      }
      if (has(query, 'FROM [batches] WITH')) return state.destBatch ? [state.destBatch] : [];
      if (has(query, 'FROM [batches]')) return state.destBatch ? [state.destBatch] : [];
      return [];
    }),
    $executeRaw: vi.fn(async () => 1),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: any) => Promise<unknown>) => fn(db));

  return { db, state };
});

vi.mock('../../src/db/prisma.js', () => ({ prisma: db }));

const TENANT = { companyId: 'cc-co-001', branchId: 'cc-br-001' };

function header(overrides: Partial<Header> = {}): Header {
  return {
    id: 'trf-1',
    transferNo: 'RIY-TRF-000001',
    companyId: TENANT.companyId,
    fromBranchId: TENANT.branchId,
    toBranchId: 'cc-br-002',
    status: 'pending',
    notes: null,
    requestedBy: 'cashier',
    requestedAt: new Date('2026-12-01T10:00:00.000Z'),
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    ...overrides,
  };
}

function line(overrides: Record<string, unknown> = {}) {
  return {
    lineNo: 1,
    itemRowId: 10,
    itemId: 'itm-1',
    itemNameEn: 'Panadol',
    itemNameAr: 'بنادول',
    batchNo: 'B1',
    qty: 5,
    ...overrides,
  };
}

function sourceBatch(overrides: Record<string, unknown> = {}) {
  return {
    id: 'batch-src',
    qtyOnHand: 20,
    expiryDate: new Date('2027-01-01T00:00:00.000Z'),
    purchasePrice: 10,
    purchaseDiscountPercent: 0,
    costPrice: 9,
    gtin: null,
    salePriceOverride: null,
    ...overrides,
  };
}

function sqlText(query: any): string {
  if (query && typeof query === 'object' && typeof query.sql === 'string') return query.sql;
  return '';
}

function executeCalls(needle: string) {
  return db.$executeRaw.mock.calls.filter(([query]: [any]) => sqlText(query).includes(needle));
}

let server: Server;
let base = '';
let auditDir = '';
const previousAuditFile = process.env.SECURITY_AUDIT_FILE;

beforeAll(async () => {
  auditDir = await mkdtemp(join(tmpdir(), 'stock-transfer-audit-'));
  process.env.SECURITY_AUDIT_FILE = join(auditDir, 'audit.jsonl');

  const { stockTransfersRouter } = await import('../../src/routes/stockTransfers.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header('x-test-role');
    (req as any).tenant = {
      companyId: req.header('x-test-company') ?? TENANT.companyId,
      branchId: req.header('x-test-branch') ?? TENANT.branchId,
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
  app.use('/api/stock-transfers', stockTransfersRouter);

  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  state.destinationMissingId = '';
  state.existingTransfer = null;
  state.header = null;
  state.lines = [];
  state.sourceBatch = null;
  state.destBatch = null;
  state.listRows = [];
  db.$queryRaw.mockClear();
  db.$executeRaw.mockClear();
  db.$transaction.mockClear();
  db.item.findFirst.mockClear();
  db.branch.findFirst.mockClear();
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  vi.doUnmock('../../src/db/prisma.js');
  if (previousAuditFile === undefined) delete process.env.SECURITY_AUDIT_FILE;
  else process.env.SECURITY_AUDIT_FILE = previousAuditFile;
  await rm(auditDir, { recursive: true, force: true });
});

async function call(path: string, options: { method?: string; role?: 'admin' | 'cashier'; body?: unknown; branch?: string } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.role) headers['x-test-role'] = options.role;
  if (options.branch) headers['x-test-branch'] = options.branch;
  const res = await fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

const VALID_REQUEST = {
  id: 'trf-1',
  toBranchId: 'cc-br-002',
  notes: 'Low stock at Jeddah',
  lines: [{ itemId: 'itm-1', itemNameEn: 'Panadol', itemNameAr: 'بنادول', batchNo: 'B1', qty: 5 }],
};

describe('POST /api/stock-transfers (request)', () => {
  it('creates a pending request from the tenant source branch with a numbered document', async () => {
    const { status, body } = await call('/api/stock-transfers', { method: 'POST', role: 'cashier', body: VALID_REQUEST });
    expect(status).toBe(201);
    expect(body.duplicate).toBe(false);
    expect(body.transfer).toMatchObject({
      id: 'trf-1',
      transferNo: 'RIY-TRF-000007',
      companyId: TENANT.companyId,
      fromBranchId: TENANT.branchId,
      toBranchId: 'cc-br-002',
      status: 'pending',
      requestedBy: 'cashier',
    });
    const inserts = executeCalls('INSERT INTO [stock_transfers]');
    expect(inserts).toHaveLength(1);
    expect(inserts[0][0].values).toContain('RIY-TRF-000007');
    expect(executeCalls('INSERT INTO [stock_transfer_lines]')).toHaveLength(1);
  });

  it('treats a replay of the same id as a successful no-op', async () => {
    state.existingTransfer = header();
    const { status, body } = await call('/api/stock-transfers', { method: 'POST', role: 'cashier', body: VALID_REQUEST });
    expect(status).toBe(200);
    expect(body.duplicate).toBe(true);
    expect(executeCalls('INSERT INTO [stock_transfers]')).toHaveLength(0);
  });

  it('refuses to reuse an id for a different branch pair', async () => {
    state.existingTransfer = header({ toBranchId: 'cc-br-003' });
    const { status, body } = await call('/api/stock-transfers', { method: 'POST', role: 'cashier', body: VALID_REQUEST });
    expect(status).toBe(409);
    expect(body.error).toMatch(/different branch pair/i);
  });

  it('rejects a transfer to the same branch', async () => {
    const body = { ...VALID_REQUEST, toBranchId: TENANT.branchId };
    const { status } = await call('/api/stock-transfers', { method: 'POST', role: 'cashier', body });
    expect(status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('rejects duplicate item/batch lines', async () => {
    const body = {
      ...VALID_REQUEST,
      lines: [VALID_REQUEST.lines[0], { ...VALID_REQUEST.lines[0], qty: 2 }],
    };
    const { status, body: response } = await call('/api/stock-transfers', { method: 'POST', role: 'cashier', body });
    expect(status).toBe(400);
    expect(response.error).toMatch(/repeats/i);
  });

  it.each([
    ['zero quantity', [{ itemId: 'itm-1', itemNameEn: 'Panadol', itemNameAr: '', batchNo: 'B1', qty: 0 }]],
    ['missing batch number', [{ itemId: 'itm-1', itemNameEn: 'Panadol', itemNameAr: '', batchNo: '', qty: 1 }]],
  ])('rejects an invalid line: %s', async (_label, lines) => {
    const { status } = await call('/api/stock-transfers', { method: 'POST', role: 'cashier', body: { ...VALID_REQUEST, lines } });
    expect(status).toBe(400);
  });

  it('rejects an unknown item master row', async () => {
    const body = { ...VALID_REQUEST, lines: [{ ...VALID_REQUEST.lines[0], itemId: 'missing-item' }] };
    const { status, body: response } = await call('/api/stock-transfers', { method: 'POST', role: 'cashier', body });
    expect(status).toBe(400);
    expect(response.error).toMatch(/does not exist/i);
  });

  it('rejects an unknown destination branch', async () => {
    state.destinationMissingId = 'cc-br-999';
    const { status, body } = await call('/api/stock-transfers', {
      method: 'POST',
      role: 'cashier',
      body: { ...VALID_REQUEST, toBranchId: 'cc-br-999' },
    });
    expect(status).toBe(400);
    expect(body.error).toMatch(/not found/i);
  });
});

describe('POST /api/stock-transfers/:id/approve', () => {
  it('moves stock out of the source batch and creates the destination batch', async () => {
    state.header = header();
    state.lines = [line()];
    state.sourceBatch = sourceBatch();
    state.destBatch = null;

    const { status, body } = await call('/api/stock-transfers/trf-1/approve', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(200);
    expect(body.alreadyApproved).toBe(false);
    expect(body.transfer).toMatchObject({ id: 'trf-1', status: 'approved', decidedBy: 'admin' });

    expect(executeCalls('[qtyOnHand] = [qtyOnHand] -')).toHaveLength(1);
    expect(executeCalls('[qtyOnHand] = [qtyOnHand] +')).toHaveLength(0);
    expect(executeCalls('INSERT INTO [batches]')).toHaveLength(1);
    expect(executeCalls('UPDATE [stock_transfers]')).toHaveLength(1);
    // Destination inherits the source expiry/cost (the ledger moves the same goods, not a new lot).
    const insert = executeCalls('INSERT INTO [batches]')[0][0];
    expect(insert.values).toContain('batch-src'.replace('batch-src', 'cc-br-002'));
    expect(insert.values).toContain('B1');
  });

  it('tops up an existing destination batch instead of creating a duplicate', async () => {
    state.header = header();
    state.lines = [line()];
    state.sourceBatch = sourceBatch();
    state.destBatch = { id: 'batch-dst' };

    const { status } = await call('/api/stock-transfers/trf-1/approve', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(200);
    expect(executeCalls('[qtyOnHand] = [qtyOnHand] +')).toHaveLength(1);
    expect(executeCalls('INSERT INTO [batches]')).toHaveLength(0);
  });

  it('rolls back without moving anything when the source batch has too little stock', async () => {
    state.header = header();
    state.lines = [line({ qty: 25 })];
    state.sourceBatch = sourceBatch({ qtyOnHand: 10 });

    const { status, body } = await call('/api/stock-transfers/trf-1/approve', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(409);
    expect(body.error).toMatch(/insufficient stock/i);
    expect(executeCalls('[qtyOnHand] = [qtyOnHand] -')).toHaveLength(0);
    expect(executeCalls('UPDATE [stock_transfers]')).toHaveLength(0);
  });

  it('is idempotent: re-approving an approved transfer moves no stock again', async () => {
    state.header = header({ status: 'approved' });

    const { status, body } = await call('/api/stock-transfers/trf-1/approve', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(200);
    expect(body.alreadyApproved).toBe(true);
    expect(executeCalls('[qtyOnHand] = [qtyOnHand] -')).toHaveLength(0);
  });

  it('refuses to approve a rejected/cancelled transfer', async () => {
    state.header = header({ status: 'rejected' });
    const { status, body } = await call('/api/stock-transfers/trf-1/approve', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(409);
    expect(body.error).toMatch(/only a pending transfer/i);
  });

  it('is admin-only', async () => {
    state.header = header();
    state.lines = [line()];
    state.sourceBatch = sourceBatch();
    const { status } = await call('/api/stock-transfers/trf-1/approve', { method: 'POST', role: 'cashier', body: {} });
    expect(status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('returns 404 for a foreign or unknown transfer', async () => {
    state.header = null;
    const { status } = await call('/api/stock-transfers/trf-x/approve', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(404);
  });

  it('records the approval in the append-only audit file', async () => {
    state.header = header();
    state.lines = [line()];
    state.sourceBatch = sourceBatch();
    await call('/api/stock-transfers/trf-1/approve', { method: 'POST', role: 'admin', body: { decisionNote: 'ok' } });
    const records = (await readFile(process.env.SECURITY_AUDIT_FILE!, 'utf8')).trim().split('\n').map((row) => JSON.parse(row));
    expect(records.some((row) => row.action === 'stock_transfer.approve' && row.outcome === 'success')).toBe(true);
  });
});

describe('POST /api/stock-transfers/:id/reject', () => {
  it('rejects a pending transfer', async () => {
    state.header = header();
    const { status, body } = await call('/api/stock-transfers/trf-1/reject', {
      method: 'POST',
      role: 'admin',
      body: { decisionNote: 'Not needed' },
    });
    expect(status).toBe(200);
    expect(body.transfer).toMatchObject({ status: 'rejected', decisionNote: 'Not needed' });
    expect(executeCalls('UPDATE [stock_transfers]')).toHaveLength(1);
  });

  it('is idempotent for an already-rejected transfer', async () => {
    state.header = header({ status: 'rejected' });
    const { status, body } = await call('/api/stock-transfers/trf-1/reject', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(200);
    expect(body.alreadyRejected).toBe(true);
    expect(executeCalls('UPDATE [stock_transfers]')).toHaveLength(0);
  });

  it('cannot reject an approved transfer', async () => {
    state.header = header({ status: 'approved' });
    const { status } = await call('/api/stock-transfers/trf-1/reject', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(409);
  });
});

describe('POST /api/stock-transfers/:id/cancel', () => {
  it('lets the requesting branch withdraw its pending transfer', async () => {
    state.header = header();
    const { status, body } = await call('/api/stock-transfers/trf-1/cancel', { method: 'POST', role: 'cashier', body: {} });
    expect(status).toBe(200);
    expect(body.transfer.status).toBe('cancelled');
  });

  it('refuses a cashier cancelling another source branch', async () => {
    state.header = header({ fromBranchId: 'cc-br-002' });
    const { status, body } = await call('/api/stock-transfers/trf-1/cancel', { method: 'POST', role: 'cashier', body: {} });
    expect(status).toBe(403);
    expect(body.error).toMatch(/requesting branch/i);
  });

  it('lets an admin cancel any pending transfer', async () => {
    state.header = header({ fromBranchId: 'cc-br-002' });
    const { status } = await call('/api/stock-transfers/trf-1/cancel', { method: 'POST', role: 'admin', body: {} });
    expect(status).toBe(200);
  });
});

describe('GET /api/stock-transfers (list)', () => {
  it('scopes a cashier to transfers on either side of their branch', async () => {
    state.listRows = [{ ...header(), lineCount: 1, totalQty: 5 }];
    const { status, body } = await call('/api/stock-transfers', { role: 'cashier' });
    expect(status).toBe(200);
    expect(body.transfers).toHaveLength(1);
    const query = db.$queryRaw.mock.calls.at(-1)![0];
    expect(sqlText(query)).toMatch(/fromBranchId/);
    expect(sqlText(query)).toMatch(/toBranchId/);
    expect(query.values).toContain(TENANT.branchId);
  });

  it('does not add a branch predicate for an admin', async () => {
    state.listRows = [];
    const { status } = await call('/api/stock-transfers', { role: 'admin' });
    expect(status).toBe(200);
    const query = db.$queryRaw.mock.calls.at(-1)![0];
    expect(query.values).not.toContain(TENANT.branchId);
  });

  it('validates the status filter', async () => {
    const { status, body } = await call('/api/stock-transfers?status=lost', { role: 'admin' });
    expect(status).toBe(400);
    expect(body.error).toMatch(/not a supported value/i);
  });
});
