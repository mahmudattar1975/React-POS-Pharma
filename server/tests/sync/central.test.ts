// POS Sync Phase 4: central push/pull endpoint semantics over HTTP with a Prisma double.
import express from 'express';
import { createHash } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPayload } from '../../src/sync/outbox.js';

const SECRET = 'correct-secret';
const SECRET_HASH = createHash('sha256').update(SECRET, 'utf8').digest('hex');
const CLIENT = { clientId: 'br002-machine', secretHash: SECRET_HASH, branchId: 'cc-br-002', companyId: 'cc-co-001' };

const { db } = vi.hoisted(() => ({
  db: {
    syncClient: { findFirst: vi.fn(), update: vi.fn() },
    syncInbox: { findFirst: vi.fn(), create: vi.fn() },
    syncReceipt: { create: vi.fn() },
    sale: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    saleLine: { updateMany: vi.fn(), findFirst: vi.fn() },
    inventoryMovement: { create: vi.fn() },
    returnRecord: { findFirst: vi.fn(), create: vi.fn() },
    item: { findFirst: vi.fn() },
    masterDataChangeLog: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('../../src/db/prisma.js', () => ({ prisma: db }));

const SALE_PAYLOAD = {
  id: 'sale-ext-1',
  invoiceNo: 'EXT-1',
  branchId: 'cc-br-002',
  companyId: 'cc-co-001',
  invoiceType: 'simplified',
  date: '2026-12-13T10:00:00.000Z',
  subtotalExclVat: 50,
  totalDiscount: 0,
  totalVatAmount: 0,
  totalInclVat: 50,
  zatcaStatus: 'phase1_fallback',
  status: 'completed',
  cashierName: 'amal',
  lines: [{
    id: 'line-ext-1', itemId: 'itm-42', itemRowId: 99, itemNameAr: 'بانادول', itemNameEn: 'Panadol',
    batchId: 'b1', batchNo: 'B1', expiryDate: '2028-01-01', qty: 1, unitPrice: 50, vatRate: 0,
    discountAmount: 0, netExclVat: 50, vatAmount: 0, totalInclVat: 50, returnedQty: 0,
    unitCostPrice: 10, totalCost: 10, gtin: null,
    incentiveType: 'amount', incentiveRate: 3, incentiveAmount: 1.5,
  }],
  payments: [{ method: 'cash', amount: 50, cardNetwork: null, insuranceCompany: null, insuranceApprovalCode: null }],
};

function message(overrides: Record<string, unknown> = {}) {
  const payloadJson = JSON.stringify(SALE_PAYLOAD);
  return {
    messageId: '11111111-1111-4111-8111-111111111111',
    sequenceNo: 1,
    entityType: 'Sale',
    entityId: 'sale-ext-1',
    payloadJson,
    payloadHash: hashPayload(payloadJson),
    ...overrides,
  };
}

let server: Server;
let base = '';

beforeAll(async () => {
  const { syncRouter } = await import('../../src/routes/sync.js');
  const app = express();
  app.use(express.json());
  app.use('/api/sync', syncRouter);
  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  for (const fn of Object.values(db).flatMap((m) => Object.values(m as Record<string, unknown>))) {
    if (typeof fn === 'function' && 'mockReset' in (fn as { mockReset?: unknown })) (fn as { mockReset(): void }).mockReset();
  }
  db.$transaction.mockReset();
  db.$transaction.mockImplementation(async (cb: (tx: typeof db) => unknown) => cb(db));
  db.syncClient.findFirst.mockResolvedValue(CLIENT);
  db.syncClient.update.mockResolvedValue({});
  db.syncInbox.findFirst.mockResolvedValue(null);
  db.syncInbox.create.mockResolvedValue({});
  db.syncReceipt.create.mockResolvedValue({});
  db.sale.findFirst.mockResolvedValue(null);
  db.sale.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...data }));
  db.sale.update.mockResolvedValue({});
  db.saleLine.updateMany.mockResolvedValue({ count: 1 });
  db.saleLine.findFirst.mockResolvedValue({ itemId: 42, batchNo: 'B1' });
  db.inventoryMovement.create.mockResolvedValue({});
  db.returnRecord.findFirst.mockResolvedValue(null);
  db.returnRecord.create.mockResolvedValue({});
  db.item.findFirst.mockImplementation(async ({ where }: { where: { OR?: Array<Record<string, unknown>> } }) => {
    const hit = (where.OR ?? []).some((p) => p.legacyId === 'itm-42' || p.itemCode === 'itm-42' || p.barcode === 'itm-42');
    return hit ? { id: 42, legacyId: 'itm-42', itemCode: 'ITM-042', barcode: '6281' } : null;
  });
  db.masterDataChangeLog.findMany.mockResolvedValue([]);
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  vi.doUnmock('../../src/db/prisma.js');
});

async function push(messages: unknown[], secret: string = SECRET) {
  const res = await fetch(`${base}/api/sync/push`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sync-client-id': 'br002-machine', 'x-sync-secret': secret },
    body: JSON.stringify({ messages }),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

describe('POST /api/sync/push', () => {
  it('applies a sale once with provenance and writes inbox + receipt', async () => {
    const { status, body } = await push([message()]);
    expect(status).toBe(200);
    expect(body.acks).toEqual([{ messageId: '11111111-1111-4111-8111-111111111111', result: 'applied' }]);
    expect(body.rejected).toEqual([]);
    const saleData = db.sale.create.mock.calls[0][0].data;
    expect(saleData).toMatchObject({
      id: 'sale-ext-1',
      branchId: 'cc-br-002',
      originBranchId: 'cc-br-002',
      sourceMessageId: '11111111-1111-4111-8111-111111111111',
    });
    expect(Number(saleData.lines.create[0].itemId)).toBe(42);
    // Incentive snapshot from the branch payload is preserved on the consolidated line.
    expect(saleData.lines.create[0]).toMatchObject({ incentiveType: 'amount', incentiveAmount: 1.5 });
    expect(Number(saleData.lines.create[0].incentiveRate)).toBe(3);
    expect(db.syncInbox.create).toHaveBeenCalledTimes(1);
    expect(db.syncReceipt.create).toHaveBeenCalledTimes(1);
    expect(db.syncReceipt.create.mock.calls[0][0].data).toMatchObject({ branchId: 'cc-br-002', result: 'applied' });
  });

  it('acks duplicates by messageId without re-applying', async () => {
    db.syncInbox.findFirst.mockResolvedValue({ payloadHash: hashPayload(JSON.stringify(SALE_PAYLOAD)) });
    const { status, body } = await push([message()]);
    expect(status).toBe(200);
    expect(body.acks[0].result).toBe('duplicate');
    expect(db.sale.create).not.toHaveBeenCalled();
  });

  it('rejects hash mismatch and unknown items per-message', async () => {
    const badHash = message({ messageId: '22222222-2222-4222-8222-222222222222', payloadHash: 'deadbeef' });
    const unknownItemPayload = JSON.stringify({ ...SALE_PAYLOAD, id: 'sale-ext-2', lines: [{ ...SALE_PAYLOAD.lines[0], itemId: 'nope-1' }] });
    const unknownItem = message({
      messageId: '33333333-3333-4333-8333-333333333333',
      sequenceNo: 2,
      entityId: 'sale-ext-2',
      payloadJson: unknownItemPayload,
      payloadHash: hashPayload(unknownItemPayload),
    });
    const { status, body } = await push([badHash, unknownItem]);
    expect(status).toBe(200);
    expect(body.acks).toEqual([]);
    expect(body.rejected.map((r: { messageId: string }) => r.messageId)).toEqual([
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ]);
    expect(body.rejected[0].error).toMatch(/hash/i);
    expect(db.sale.create).not.toHaveBeenCalled();
  });

  it('rejects bad credentials with 401 before any processing', async () => {
    const { status } = await push([message()], 'wrong-secret');
    expect(status).toBe(401);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('GET /api/sync/pull', () => {
  it('returns changes after the cursor with the advanced cursor', async () => {
    db.masterDataChangeLog.findMany.mockResolvedValue([
      { seq: 41, entityType: 'Item', entityId: 'itm-9', operation: 'upsert', payloadJson: '{"id":"itm-9"}', changedAt: new Date('2026-12-13T10:00:00Z') },
    ]);
    const res = await fetch(`${base}/api/sync/pull?cursor=40`, {
      headers: { 'x-sync-client-id': 'br002-machine', 'x-sync-secret': SECRET },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.cursor).toBe(41);
    expect(body.changes[0]).toMatchObject({ seq: 41, entityId: 'itm-9', operation: 'upsert' });
    const where = db.masterDataChangeLog.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ companyId: 'cc-co-001' });
    expect(where.seq.gt).toBe(40);
  });
});
