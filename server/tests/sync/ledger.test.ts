// POS Sync Phase 6: inventory ledger writer shape + branch reconciliation semantics.
import { describe, expect, it, vi } from 'vitest';
import { buildReconciliation, recordInventoryMovement } from '../../src/inventory/ledger.js';

describe('recordInventoryMovement', () => {
  it('writes a signed movement with the numeric item id and provenance', async () => {
    let captured: Record<string, unknown> | undefined;
    const db = { inventoryMovement: { create: vi.fn(async (args: { data: Record<string, unknown> }) => { captured = args.data; return {}; }) } };
    await recordInventoryMovement(db as never, {
      companyId: 'cc-co-001', branchId: 'cc-br-002', itemRowId: 42, batchId: 'batch-1', batchNo: 'B1',
      movementType: 'sale', qty: -3, balanceAfter: 7, referenceType: 'Sale', referenceId: 'sale-1', sourceMessageId: 'm-1',
    });
    expect(captured).toMatchObject({
      companyId: 'cc-co-001', branchId: 'cc-br-002', batchId: 'batch-1', batchNo: 'B1',
      movementType: 'sale', qty: -3, balanceAfter: 7, referenceType: 'Sale', referenceId: 'sale-1', sourceMessageId: 'm-1',
    });
    expect(Number(captured!.itemId)).toBe(42);
  });
});

function reconcileDb(args: {
  movements: Array<Record<string, unknown>>;
  batches: Array<Record<string, unknown>>;
  count: number;
}) {
  return {
    inventoryMovement: {
      findMany: vi.fn(async () => args.movements),
      count: vi.fn(async () => args.count),
    },
    batch: { findMany: vi.fn(async () => args.batches) },
  };
}

describe('buildReconciliation', () => {
  it('reports balanced when the latest ledger balance equals qtyOnHand', async () => {
    const db = reconcileDb({
      movements: [
        { batchId: 'b1', batchNo: 'B1', itemId: 42, qty: -2, balanceAfter: 8, occurredAt: new Date('2026-12-13T11:00:00Z') },
        { batchId: 'b1', batchNo: 'B1', itemId: 42, qty: -3, balanceAfter: 10, occurredAt: new Date('2026-12-13T10:00:00Z') },
      ],
      batches: [{ id: 'b1', batchNo: 'B1', itemId: 42, qtyOnHand: 8 }],
      count: 5,
    });
    const report = await buildReconciliation(db as never, { companyId: 'cc-co-001', branchId: 'cc-br-002' });
    expect(report).toMatchObject({ checked: 1, movementCount: 5, balanced: true, mismatches: [] });
    expect(report.lastMovementAt).toBe('2026-12-13T11:00:00.000Z');
  });

  it('flags drift and missing batches with signed deltas', async () => {
    const db = reconcileDb({
      movements: [
        { batchId: 'b1', batchNo: 'B1', itemId: 42, qty: -2, balanceAfter: 8, occurredAt: new Date('2026-12-13T11:00:00Z') },
        { batchId: 'gone', batchNo: 'B9', itemId: 7, qty: -1, balanceAfter: 4, occurredAt: new Date('2026-12-13T11:05:00Z') },
      ],
      batches: [{ id: 'b1', batchNo: 'B1', itemId: 42, qtyOnHand: 5 }],
      count: 2,
    });
    const report = await buildReconciliation(db as never, { companyId: 'cc-co-001', branchId: 'cc-br-002' });
    expect(report.balanced).toBe(false);
    expect(report.mismatches).toEqual([
      { batchId: 'b1', batchNo: 'B1', itemId: 42, ledgerBalance: 8, qtyOnHand: 5, delta: -3 },
      { batchId: 'gone', batchNo: 'B9', itemId: 7, ledgerBalance: 4, qtyOnHand: 0, delta: -4 },
    ]);
  });

  it('queries only local authoritative movements (mirror rows excluded by the where clause)', async () => {
    const db = reconcileDb({ movements: [], batches: [], count: 3 });
    const report = await buildReconciliation(db as never, { companyId: 'cc-co-001', branchId: 'cc-br-002' });
    expect(report).toMatchObject({ checked: 0, movementCount: 3, balanced: true, lastMovementAt: null });
    const where = db.inventoryMovement.findMany.mock.calls[0][0].where;
    expect(where.balanceAfter).toEqual({ not: null });
    expect(where.batchId).toEqual({ not: null });
  });
});
