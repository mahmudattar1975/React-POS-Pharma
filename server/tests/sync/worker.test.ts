// POS Sync Phase 3: outbox enqueue shape/hash and worker tick settle semantics with fakes.
import { describe, expect, it, vi } from 'vitest';
import { enqueueSyncMessage, hashPayload } from '../../src/sync/outbox.js';
import { retryDelayMs, runSyncTick, type OutboxRowLike } from '../../src/sync/worker.js';

describe('enqueueSyncMessage', () => {
  it('hashes the exact stored payload and generates a GUID message id', async () => {
    let captured: Record<string, unknown> | undefined;
    const tx = {
      syncOutbox: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          captured = data;
          return data;
        }),
      },
    };
    const id = await enqueueSyncMessage(tx as never, {
      companyId: 'cc-co-001',
      branchId: 'cc-br-002',
      entityType: 'Sale',
      entityId: 'sale-1',
      payload: { id: 'sale-1', total: 10 },
    });
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(captured).toMatchObject({
      messageId: id,
      branchId: 'cc-br-002',
      entityType: 'Sale',
      entityId: 'sale-1',
    });
    expect(captured!.payloadHash).toBe(hashPayload(String(captured!.payloadJson)));
  });
});

describe('retryDelayMs', () => {
  it('follows the backoff schedule and caps at 5 minutes (deterministic at jitter 0)', () => {
    expect(retryDelayMs(1, () => 0)).toBe(5_000);
    expect(retryDelayMs(2, () => 0)).toBe(15_000);
    expect(retryDelayMs(3, () => 0)).toBe(45_000);
    expect(retryDelayMs(4, () => 0)).toBe(120_000);
    expect(retryDelayMs(9, () => 0)).toBe(300_000);
    expect(retryDelayMs(1, () => 1)).toBe(6_000);
  });
});

function fakeDb(initialRows: Array<Record<string, unknown>>) {
  const rows = initialRows.map((r) => ({ status: 'pending', attempts: 0, nextRetryAt: null, lastError: null, ...r }));
  const logs: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];
  const db = {
    syncOutbox: {
      findMany: vi.fn(async () => rows),
      update: vi.fn(async ({ where, data }: { where: { messageId: string }; data: Record<string, unknown> }) => {
        const row = rows.find((r) => r.messageId === where.messageId)!;
        Object.assign(row, data);
        return row;
      }),
    },
    syncLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        logs.push(data);
        return data;
      }),
    },
    syncError: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        errors.push(data);
        return data;
      }),
    },
  };
  return { db, rows, logs, errors };
}

function row(messageId: string, sequenceNo: number, attempts = 0) {
  return {
    messageId,
    sequenceNo,
    entityType: 'Sale',
    entityId: `sale-${sequenceNo}`,
    payloadJson: JSON.stringify({ id: `sale-${sequenceNo}` }),
    payloadHash: 'h'.repeat(64),
    attempts,
  } as unknown as OutboxRowLike;
}

describe('runSyncTick', () => {
  it('acks acknowledged messages and leaves the rest for retry', async () => {
    const { db, rows } = fakeDb([row('m1', 1) as never, row('m2', 2) as never]);
    const transport = {
      push: vi.fn(async () => ({
        acks: [{ messageId: 'm1', result: 'applied' }],
        rejected: [{ messageId: 'm2', error: 'bad entity' }],
      })),
    };
    const summary = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: transport as never });
    expect(summary).toMatchObject({ claimed: 2, acked: 1, failed: 1, dead: 0 });
    expect(rows[0]).toMatchObject({ status: 'acked' });
    expect(rows[1]).toMatchObject({ status: 'failed', attempts: 1 });
    expect((rows[1].nextRetryAt as Date).getTime()).toBeGreaterThan(Date.now());
    // FIFO order preserved in the push payload.
    expect(transport.push.mock.calls[0][0].map((m: { sequenceNo: number }) => m.sequenceNo)).toEqual([1, 2]);
  });

  it('backs off the whole batch on transport failure', async () => {
    const { db, rows } = fakeDb([row('m1', 1) as never]);
    const transport = {
      push: vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    };
    const summary = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: transport as never });
    expect(summary).toMatchObject({ claimed: 1, failed: 1 });
    expect(rows[0]).toMatchObject({ status: 'failed', attempts: 1, lastError: 'ECONNREFUSED' });
  });

  it('marks dead + writes SyncErrors at max attempts', async () => {
    const { db, rows, errors } = fakeDb([row('m1', 1, 9) as never]);
    const transport = { push: vi.fn(async () => ({ acks: [], rejected: [{ messageId: 'm1', error: 'poison' }] })) };
    const summary = await runSyncTick(db as never, {
      branchId: 'cc-br-002',
      transport: transport as never,
      maxAttempts: 10,
    });
    expect(summary).toMatchObject({ claimed: 1, dead: 1 });
    expect(rows[0]).toMatchObject({ status: 'dead', attempts: 10 });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ messageId: 'm1', branchId: 'cc-br-002', error: 'poison' });
  });

  it('does nothing (and logs nothing) when the outbox is empty', async () => {
    const { db, logs } = fakeDb([]);
    const transport = { push: vi.fn(async () => ({ acks: [], rejected: [] })) };
    const summary = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: transport as never });
    expect(summary).toMatchObject({ claimed: 0, acked: 0 });
    expect(transport.push).not.toHaveBeenCalled();
    expect(logs).toHaveLength(0);
  });
});
