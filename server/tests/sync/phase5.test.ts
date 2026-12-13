// POS Sync Phase 5: branch pull application (atomic with cursor) + user-facing status builders.
import { describe, expect, it, vi } from 'vitest';
import { runSyncTick } from '../../src/sync/worker.js';
import { buildSyncBranches, buildSyncStatus } from '../../src/routes/sync.js';
import { recordMasterDataChanges } from '../../src/sync/changelog.js';

function pullDb(existing: { id: number; legacyId: string; barcode: string } | null) {
  const updates: Array<Record<string, unknown>> = [];
  const raws: string[] = [];
  const upserts: Array<Record<string, unknown>> = [];
  const db = {
    syncOutbox: { findMany: vi.fn(async () => []), update: vi.fn() },
    syncLog: { create: vi.fn(async () => ({})) },
    syncError: { create: vi.fn(async () => ({})) },
    syncPullCursor: {
      findFirst: vi.fn(async () => ({ cursorSeq: 40 })),
      upsert: vi.fn(async (args: Record<string, unknown>) => { upserts.push(args); return {}; }),
    },
    item: {
      findFirst: vi.fn(async ({ where }: { where: { OR?: Array<Record<string, unknown>> } }) => {
        if (!existing) return null;
        const hit = (where.OR ?? []).some((p) =>
          p.legacyId === existing.legacyId || p.barcode === existing.barcode || p.itemCode === existing.legacyId);
        return hit ? { id: existing.id, legacyId: existing.legacyId, itemCode: null, barcode: existing.barcode } : null;
      }),
      update: vi.fn(async (args: Record<string, unknown>) => { updates.push(args); return {}; }),
      create: vi.fn(async () => ({ id: 77 })),
      findMany: vi.fn(async () => []),
      aggregate: vi.fn(async () => ({ _max: { id: null } })),
    },
    $executeRaw: vi.fn(async (strings: TemplateStringsArray) => { raws.push(strings[0]); return 1; }),
    $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(db)),
  };
  return { db, updates, raws, upserts };
}

const PAYLOAD = {
  id: 'itm-42', barcode: '6281', itemNo: 42, nameAr: 'بانادول', nameEn: 'Panadol',
  unit: 'BOX', category: 'Pain', basePrice: 12, vatRate: 15, barcodes: ['6281', '6281001', '6281001'],
};

describe('runSyncTick pull step', () => {
  it('applies an Item upsert, replaces alias barcodes, and advances the cursor atomically', async () => {
    const { db, updates, raws, upserts } = pullDb({ id: 42, legacyId: 'itm-42', barcode: '6281' });
    const transport = {
      push: vi.fn(async () => ({ acks: [], rejected: [] })),
      pull: vi.fn(async (cursor: number) => {
        expect(cursor).toBe(40);
        return { changes: [{ seq: 41, entityType: 'Item', entityId: 'itm-42', operation: 'upsert', payloadJson: JSON.stringify(PAYLOAD), changedAt: '2026-12-13T10:00:00Z' }], cursor: 41 };
      }),
    };
    const summary = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: transport as never });
    expect(summary.pulled).toBe(1);
    expect(Number(updates[0].where.id)).toBe(42);
    expect(updates[0].data).toMatchObject({ barcode: '6281', nameEn: 'Panadol', basePrice: 12 });
    expect(raws.some((s) => s.includes('DELETE'))).toBe(true);
    expect(raws.filter((s) => s.includes('INSERT')).length).toBe(1); // deduped alias
    expect(upserts[0]).toMatchObject({ update: { cursorSeq: 41n } });
  });

  it('advances the cursor past unknown entity types without applying them', async () => {
    const { db, updates, upserts } = pullDb(null);
    const transport = {
      push: vi.fn(async () => ({ acks: [], rejected: [] })),
      pull: vi.fn(async () => ({ changes: [{ seq: 55, entityType: 'Supplier', entityId: 's1', operation: 'upsert', payloadJson: '{}', changedAt: '2026-12-13T10:00:00Z' }], cursor: 55 })),
    };
    const summary = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: transport as never });
    expect(summary.pulled).toBe(1);
    expect(updates).toEqual([]);
    expect(upserts[0]).toMatchObject({ update: { cursorSeq: 55n } });
  });

  it('replays the same range after a pull failure (cursor not advanced)', async () => {
    const { db, upserts } = pullDb({ id: 42, legacyId: 'itm-42', barcode: '6281' });
    const transport = {
      push: vi.fn(async () => ({ acks: [], rejected: [] })),
      pull: vi.fn(async () => { throw new Error('central down'); }),
    };
    const summary = await runSyncTick(db as never, { branchId: 'cc-br-002', transport: transport as never });
    expect(summary.pulled).toBe(0);
    expect(upserts).toEqual([]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('delete marks the local item inactive', async () => {
    const { db, updates } = pullDb({ id: 42, legacyId: 'itm-42', barcode: '6281' });
    const transport = {
      push: vi.fn(async () => ({ acks: [], rejected: [] })),
      pull: vi.fn(async () => ({ changes: [{ seq: 60, entityType: 'Item', entityId: 'itm-42', operation: 'delete', payloadJson: JSON.stringify(PAYLOAD), changedAt: '2026-12-13T10:00:00Z' }], cursor: 60 })),
    };
    await runSyncTick(db as never, { branchId: 'cc-br-002', transport: transport as never });
    expect(updates[0].data).toEqual({ isActive: false });
  });
});

describe('recordMasterDataChanges', () => {
  it('writes one batch row per change with serialized payload', async () => {
    let captured: Record<string, unknown> | undefined;
    const db = { masterDataChangeLog: { createMany: vi.fn(async (args: Record<string, unknown>) => { captured = args; return {}; }) } };
    await recordMasterDataChanges(db as never, {
      companyId: 'cc-co-001', changedBy: 'admin',
      changes: [{ entityType: 'Item', entityId: 'itm-1', operation: 'upsert', payload: { id: 'itm-1' } }],
    });
    expect(captured).toMatchObject({ data: [{ companyId: 'cc-co-001', entityType: 'Item', entityId: 'itm-1', operation: 'upsert', payloadJson: '{"id":"itm-1"}', changedBy: 'admin' }] });
  });
});

describe('buildSyncStatus / buildSyncBranches', () => {
  it('counts outbox states and surfaces the last log + unresolved error', async () => {
    const db = {
      syncOutbox: { groupBy: vi.fn(async () => [
        { status: 'pending', _count: { _all: 3 } }, { status: 'acked', _count: { _all: 12 } }, { status: 'dead', _count: { _all: 1 } },
      ]) },
      syncLog: { findFirst: vi.fn(async () => ({ createdAt: new Date('2026-12-13T11:00:00Z'), result: 'acked=2' })) },
      syncError: { findFirst: vi.fn(async () => ({ error: 'timeout'.repeat(60) })) },
    };
    const status = await buildSyncStatus(db as never, { branchId: 'cc-br-002', enabled: true, centralConfigured: true });
    expect(status).toMatchObject({ branchId: 'cc-br-002', pending: 3, acked: 12, dead: 1, failed: 0, lastSyncAt: '2026-12-13T11:00:00.000Z', lastResult: 'acked=2' });
    expect(status.lastError!.length).toBeLessThanOrEqual(300);
  });

  it('joins branch directory with inbox counts and last ack per branch', async () => {
    const db = {
      branch: { findMany: vi.fn(async () => [{ id: 'cc-br-001', code: 'BR1', nameEn: 'Main', nameAr: 'الرئيسي' }, { id: 'cc-br-002', code: 'BR2', nameEn: 'North', nameAr: 'الشمال' }]) },
      syncInbox: { groupBy: vi.fn(async () => [{ branchId: 'cc-br-002', _count: { _all: 5 } }]) },
      syncReceipt: { groupBy: vi.fn(async () => [{ branchId: 'cc-br-002', _max: { ackAt: new Date('2026-12-13T11:00:00Z') } }]) },
    };
    const rows = await buildSyncBranches(db as never, 'cc-co-001');
    expect(rows).toEqual([
      { branchId: 'cc-br-001', code: 'BR1', nameEn: 'Main', nameAr: 'الرئيسي', messagesReceived: 0, lastAckAt: null },
      { branchId: 'cc-br-002', code: 'BR2', nameEn: 'North', nameAr: 'الشمال', messagesReceived: 5, lastAckAt: '2026-12-13T11:00:00.000Z' },
    ]);
  });
});
