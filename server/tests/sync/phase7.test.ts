// POS Sync Phase 7: resilience — offline recovery, restart replay, concurrent ticks,
// dead-lettering, and end-to-end stock-match through the Phase 6 ledger.
import { describe, expect, it, vi } from 'vitest';
import { runSyncTick, type OutboxRowLike } from '../../src/sync/worker.js';
import { buildReconciliation, recordInventoryMovement } from '../../src/inventory/ledger.js';

type Row = Record<string, any>;

function outboxDb(initial: Row[]) {
  const rows = initial.map((r) => ({ status: 'pending', attempts: 0, nextRetryAt: null, lastError: null, ...r }));
  const errors: Row[] = [];
  const db = {
    syncOutbox: {
      findMany: vi.fn(async () => rows.filter((r) => r.status === 'pending' || r.status === 'failed' || r.status === 'sending')),
      update: vi.fn(async ({ where, data }: { where: { messageId: string }; data: Row }) => {
        Object.assign(rows.find((r) => r.messageId === where.messageId)!, data);
        return {};
      }),
    },
    syncLog: { create: vi.fn(async () => ({})) },
    syncError: { create: vi.fn(async ({ data }: { data: Row }) => { errors.push(data); return {}; }) },
  };
  return { db, rows, errors };
}

function row(messageId: string, sequenceNo: number) {
  return {
    messageId, sequenceNo, entityType: 'Sale', entityId: `sale-${sequenceNo}`,
    payloadJson: JSON.stringify({ id: `sale-${sequenceNo}` }), payloadHash: 'h'.repeat(64), attempts: 0,
  } as unknown as OutboxRowLike;
}

/** Central stand-in with Phase 4 inbox semantics: dedupe by messageId, apply each entity once. */
function fakeCentral() {
  const seen = new Set<string>();
  const applied: string[] = [];
  return {
    applied,
    push: vi.fn(async (messages: Array<{ messageId: string; entityId: string }>) => ({
      acks: messages.map((m) => {
        if (seen.has(m.messageId)) return { messageId: m.messageId, result: 'duplicate' };
        seen.add(m.messageId);
        applied.push(m.entityId);
        return { messageId: m.messageId, result: 'applied' };
      }),
      rejected: [],
    })),
  };
}

describe('offline → recovery', () => {
  it('keeps rows pending-ish with backoff while the central is unreachable, then acks on recovery', async () => {
    const { db, rows } = outboxDb([row('m1', 1) as never, row('m2', 2) as never]);
    const offline = { push: vi.fn(async () => { throw new Error('ECONNREFUSED'); }) };
    const t0 = new Date('2026-12-13T10:00:00Z');
    const s1 = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: offline as never, now: t0 });
    expect(s1).toMatchObject({ claimed: 2, acked: 0, failed: 2, dead: 0 });
    expect(rows[0].attempts).toBe(1);
    expect(new Date(rows[0].nextRetryAt).getTime()).toBeGreaterThan(t0.getTime());

    const central = fakeCentral();
    const s2 = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: central as never, now: new Date(t0.getTime() + 60_000) });
    expect(s2).toMatchObject({ acked: 2, failed: 0 });
    expect(central.applied).toEqual(['sale-1', 'sale-2']);
    expect(rows.every((r) => r.status === 'acked')).toBe(true);
  });
});

describe('restart replay (response lost after central apply)', () => {
  it('re-pushes the same messageIds and the central dedupes — applied exactly once', async () => {
    const { db, rows } = outboxDb([row('m1', 1) as never]);
    const central = fakeCentral();
    const crashing = {
      push: vi.fn(async (messages: never[]) => {
        await central.push(messages as never);
        throw new Error('response lost');
      }),
    };
    const s1 = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: crashing as never });
    expect(s1.failed).toBe(1);
    expect(central.applied).toEqual(['sale-1']);

    // Process restarted: fresh tick, same database state, healthy transport (the real central).
    const s2 = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: central as never });
    expect(s2.acked).toBe(1);
    expect(central.applied).toEqual(['sale-1']); // still once — duplicate acked, not re-applied
    expect(rows[0].status).toBe('acked');
  });
});

describe('concurrent ticks', () => {
  it('two ticks racing the same claim settle against a deduping central with single application', async () => {
    const { db, rows } = outboxDb([row('m1', 1) as never, row('m2', 2) as never]);
    const central = fakeCentral();
    const [a, b] = await Promise.all([
      runSyncTick(db as never, { branchId: 'cc-br-002', transport: central as never }),
      runSyncTick(db as never, { branchId: 'cc-br-002', transport: central as never }),
    ]);
    expect(a.acked + b.acked).toBeGreaterThanOrEqual(2);
    expect([...central.applied].sort()).toEqual(['sale-1', 'sale-2']);
    expect(rows.every((r) => r.status === 'acked')).toBe(true);
  });
});

describe('dead-lettering', () => {
  it('marks rows dead with a SyncErrors record after max attempts and stops claiming them', async () => {
    const { db, rows, errors } = outboxDb([row('m1', 1) as never]);
    const down = { push: vi.fn(async () => { throw new Error('central down'); }) };
    await runSyncTick(db as never, { branchId: 'cc-br-002', transport: down as never, maxAttempts: 2 });
    const s2 = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: down as never, maxAttempts: 2 });
    expect(s2.dead).toBe(1);
    expect(rows[0].status).toBe('dead');
    expect(errors.length).toBe(1);
    expect(errors[0]).toMatchObject({ messageId: 'm1', branchId: 'cc-br-002' });
    const s3 = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: down as never, maxAttempts: 2 });
    expect(s3.claimed).toBe(0);
  });
});

describe('stock match through the ledger', () => {
  it('sale/return movement chain reconciles balanced, and tampering is detected', async () => {
    const movements: Row[] = [];
    const batch = { id: 'b1', batchNo: 'B1', itemId: 42, qtyOnHand: 20 };
    const db = {
      inventoryMovement: {
        create: vi.fn(async ({ data }: { data: Row }) => { movements.push({ seq: movements.length + 1, occurredAt: new Date(), ...data }); return {}; }),
        findMany: vi.fn(async () => [...movements].reverse().filter((m) => m.balanceAfter !== null)),
        count: vi.fn(async () => movements.length),
      },
      batch: { findMany: vi.fn(async () => [batch]) },
    };
    const move = (qty: number, type: 'sale' | 'return', ref: string) =>
      recordInventoryMovement(db as never, {
        companyId: 'cc-co-001', branchId: 'cc-br-002', itemRowId: 42, batchId: 'b1', batchNo: 'B1',
        movementType: type, qty, balanceAfter: batch.qtyOnHand + qty, referenceType: type === 'sale' ? 'Sale' : 'Return', referenceId: ref,
      }).then(() => { batch.qtyOnHand += qty; });

    await move(-3, 'sale', 's1');
    await move(-2, 'sale', 's2');
    await move(1, 'return', 'r1');

    const ok = await buildReconciliation(db as never, { companyId: 'cc-co-001', branchId: 'cc-br-002' });
    expect(ok.balanced).toBe(true);
    expect(ok.checked).toBe(1);
    expect(ok.movementCount).toBe(3);

    batch.qtyOnHand -= 2; // shelf drift / unrecorded shrink
    const drift = await buildReconciliation(db as never, { companyId: 'cc-co-001', branchId: 'cc-br-002' });
    expect(drift.balanced).toBe(false);
    expect(drift.mismatches).toEqual([{ batchId: 'b1', batchNo: 'B1', itemId: 42, ledgerBalance: 16, qtyOnHand: 14, delta: -2 }]);
  });
});
