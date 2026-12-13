// POS Sync Phase 6: append-only inventory movement ledger writer + branch reconciliation.
//
// Movement rows are written inside the SAME transaction as the stock mutation they describe, so
// the ledger can never diverge from batches.qtyOnHand by a crash between the two writes. Local
// movements (sale/return against this deployment's own batches) carry balanceAfter; central
// mirror movements (consolidated from a branch push) carry balanceAfter=null because HQ does
// not hold that branch's physical stock — they exist for audit/traceability, not balance checks.
import { itemIdToDecimal } from '../items/ids.js';

export type InventoryMovementType = 'sale' | 'return' | 'sync_sale' | 'sync_return';

export interface InventoryMovementInput {
  companyId: string;
  branchId: string;
  /** Numeric dbo.items row number. */
  itemRowId: number;
  batchId: string | null;
  batchNo: string;
  movementType: InventoryMovementType;
  /** Signed: negative = stock out (sale), positive = stock in (return). */
  qty: number;
  /** qtyOnHand of the batch right after this movement, when booked against a local batch. */
  balanceAfter: number | null;
  referenceType: string;
  referenceId: string;
  sourceMessageId?: string | null;
}

interface LedgerWriter {
  inventoryMovement: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export async function recordInventoryMovement(db: LedgerWriter, input: InventoryMovementInput): Promise<void> {
  await db.inventoryMovement.create({
    data: {
      companyId: input.companyId,
      branchId: input.branchId,
      itemId: itemIdToDecimal(input.itemRowId),
      batchId: input.batchId,
      batchNo: input.batchNo,
      movementType: input.movementType,
      qty: input.qty,
      balanceAfter: input.balanceAfter,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      sourceMessageId: input.sourceMessageId ?? null,
    },
  });
}

export interface ReconciliationMismatch {
  batchId: string;
  batchNo: string;
  itemId: number;
  ledgerBalance: number;
  qtyOnHand: number;
  delta: number;
}

export interface ReconciliationReport {
  branchId: string;
  companyId: string;
  /** Batches with a local ledger balance that were checked against qtyOnHand. */
  checked: number;
  /** Total ledger rows for the branch (local + mirror). */
  movementCount: number;
  lastMovementAt: string | null;
  mismatches: ReconciliationMismatch[];
  balanced: boolean;
}

interface ReconcileDb {
  inventoryMovement: {
    findMany(args: unknown): Promise<Array<{
      batchId: string | null;
      batchNo: string;
      itemId: unknown;
      qty: number;
      balanceAfter: number | null;
      occurredAt: Date;
    }>>;
    count(args: unknown): Promise<number>;
  };
  batch: {
    findMany(args: unknown): Promise<Array<{ id: string; batchNo: string; itemId: unknown; qtyOnHand: number }>>;
  };
}

/**
 * Compare, per batch, the latest local ledger balance (balanceAfter of the newest movement with
 * a non-null balance) against the live batches.qtyOnHand. Batches never touched by the ledger
 * are out of scope (the ledger is forward-only from Phase 6; receiving/transfer paths keep their
 * own ledgers). Mirror rows (balanceAfter=null) never participate in the balance check.
 */
export async function buildReconciliation(
  db: ReconcileDb,
  args: { companyId: string; branchId: string },
): Promise<ReconciliationReport> {
  const where = { companyId: args.companyId, branchId: args.branchId };
  const [movements, movementCount] = await Promise.all([
    db.inventoryMovement.findMany({
      where: { ...where, balanceAfter: { not: null }, batchId: { not: null } },
      orderBy: { seq: 'desc' },
      select: { batchId: true, batchNo: true, itemId: true, qty: true, balanceAfter: true, occurredAt: true },
    }),
    db.inventoryMovement.count({ where }),
  ]);

  const latestByBatch = new Map<string, (typeof movements)[number]>();
  for (const movement of movements) {
    if (movement.batchId && !latestByBatch.has(movement.batchId)) latestByBatch.set(movement.batchId, movement);
  }

  const batchIds = [...latestByBatch.keys()];
  const batches = batchIds.length
    ? await db.batch.findMany({
        where: { id: { in: batchIds } },
        select: { id: true, batchNo: true, itemId: true, qtyOnHand: true },
      })
    : [];
  const batchById = new Map(batches.map((b) => [b.id, b]));

  const mismatches: ReconciliationMismatch[] = [];
  for (const [batchId, movement] of latestByBatch) {
    const batch = batchById.get(batchId);
    if (!batch) {
      mismatches.push({
        batchId,
        batchNo: movement.batchNo,
        itemId: Number(movement.itemId),
        ledgerBalance: movement.balanceAfter ?? 0,
        qtyOnHand: 0,
        delta: -(movement.balanceAfter ?? 0),
      });
      continue;
    }
    if (batch.qtyOnHand !== movement.balanceAfter) {
      mismatches.push({
        batchId,
        batchNo: batch.batchNo,
        itemId: Number(batch.itemId),
        ledgerBalance: movement.balanceAfter ?? 0,
        qtyOnHand: batch.qtyOnHand,
        delta: batch.qtyOnHand - (movement.balanceAfter ?? 0),
      });
    }
  }

  return {
    branchId: args.branchId,
    companyId: args.companyId,
    checked: latestByBatch.size,
    movementCount,
    lastMovementAt: movements[0]?.occurredAt?.toISOString() ?? null,
    mismatches,
    balanced: mismatches.length === 0,
  };
}
