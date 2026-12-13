// POS Sync Phase 5: master-data change log writer (HQ side) + shared shapes with the pull applier.
import type { Prisma, PrismaClient } from '@prisma/client';

export interface MasterDataChangeInput {
  entityType: string;
  entityId: string;
  operation: 'upsert' | 'delete';
  payload: unknown;
}

interface ChangeLogWriter {
  masterDataChangeLog: {
    createMany(args: { data: Prisma.MasterDataChangeLogCreateManyInput[] }): Promise<unknown>;
  };
}

/**
 * Append-only changelog rows consumed by branch pull-appliers. Best-effort by design at call
 * sites (the full-catalogue sync remains the safety net), but the write itself is one batch.
 */
export async function recordMasterDataChanges(
  db: ChangeLogWriter,
  args: { companyId: string; changedBy: string; changes: MasterDataChangeInput[] },
): Promise<void> {
  if (args.changes.length === 0) return;
  await db.masterDataChangeLog.createMany({
    data: args.changes.map((change) => ({
      companyId: args.companyId,
      entityType: change.entityType,
      entityId: change.entityId,
      operation: change.operation,
      payloadJson: JSON.stringify(change.payload),
      changedBy: args.changedBy,
    })),
  });
}

export type { PrismaClient };
