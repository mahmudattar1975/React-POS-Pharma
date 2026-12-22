// POS Sync Phase 3: local background worker (branch side).
//
// Ships pending SyncOutbox rows to the central API in FIFO sequence order, marks ACKed rows,
// and retries failures with exponential backoff (5s → 15s → 45s → 2m → 5m cap, jittered).
// After MAX_ATTEMPTS the row goes 'dead' and a SyncErrors record is written for operators.
// Stateless across restarts: every tick re-claims from the database, so a crashed/redeployed
// server resumes exactly where it left off (requirement 10). Disabled unless SYNC_ENABLED=true
// with SYNC_CENTRAL_URL + machine credentials configured — a branch server without sync config
// behaves exactly as it did before Phase 3.
import type { PrismaClient } from '@prisma/client';
import { terminalBranch } from '../branch.js';
import { ensureItemId, itemIdToDecimal, resolveItemId } from '../items/ids.js';

export const MAX_SYNC_ATTEMPTS = 10;
const DEFAULT_BATCH_SIZE = 200;
const BACKOFF_STEPS_MS = [5_000, 15_000, 45_000, 120_000, 300_000];

/** Exponential-ish retry delay with up to +20% jitter (deterministic when random() = 0). */
export function retryDelayMs(attempts: number, random: () => number = Math.random): number {
  const step = BACKOFF_STEPS_MS[Math.min(Math.max(0, attempts - 1), BACKOFF_STEPS_MS.length - 1)];
  return Math.round(step * (1 + Math.max(0, Math.min(1, random())) * 0.2));
}

export interface PushMessage {
  messageId: string;
  sequenceNo: number;
  entityType: string;
  entityId: string;
  payloadJson: string;
  payloadHash: string;
}

export interface PushResponse {
  acks: Array<{ messageId: string; result: string }>;
  rejected: Array<{ messageId: string; error: string }>;
}

export interface SyncTransport {
  push(messages: PushMessage[]): Promise<PushResponse>;
  /** Master-data delta pull (Phase 5). Optional so push-only fakes/transports keep working. */
  pull?(cursor: number, limit: number): Promise<PullResponse>;
}

export interface PullChange {
  seq: number;
  entityType: string;
  entityId: string;
  operation: string;
  payloadJson: string;
  changedAt: string;
}

export interface PullResponse {
  changes: PullChange[];
  cursor: number;
}

export interface SyncTickSummary {
  claimed: number;
  acked: number;
  failed: number;
  dead: number;
  pulled: number;
}

interface OutboxRow {
  messageId: string;
  sequenceNo: number;
  entityType: string;
  entityId: string;
  payloadJson: string;
  payloadHash: string;
  attempts: number;
}

export type OutboxRowLike = OutboxRow;

interface SyncWorkerDb {
  syncOutbox: {
    findMany(args: unknown): Promise<OutboxRow[]>;
    update(args: unknown): Promise<unknown>;
  };
  syncLog: { create(args: unknown): Promise<unknown> };
  syncError: { create(args: unknown): Promise<unknown> };
}

async function markFailed(
  db: SyncWorkerDb,
  row: OutboxRow,
  branchId: string,
  error: string,
  now: Date,
  maxAttempts: number,
): Promise<'failed' | 'dead'> {
  const attempts = row.attempts + 1;
  if (attempts >= maxAttempts) {
    await db.syncOutbox.update({
      where: { messageId: row.messageId },
      data: { status: 'dead', attempts, lastError: error.slice(0, 1000) },
    });
    await db.syncError.create({
      data: {
        messageId: row.messageId,
        branchId,
        error: error.slice(0, 2000),
        payloadJson: row.payloadJson,
      },
    });
    return 'dead';
  }
  await db.syncOutbox.update({
    where: { messageId: row.messageId },
    data: {
      status: 'failed',
      attempts,
      lastError: error.slice(0, 1000),
      nextRetryAt: new Date(now.getTime() + retryDelayMs(attempts)),
    },
  });
  return 'failed';
}

interface PullDb {
  syncPullCursor: {
    findFirst(args: unknown): Promise<{ cursorSeq: bigint | number } | null>;
    upsert(args: unknown): Promise<unknown>;
  };
  item: {
    findFirst(args: unknown): Promise<{ id: unknown } | null>;
    update(args: unknown): Promise<unknown>;
    create(args: unknown): Promise<{ id: unknown }>;
    findMany(args: unknown): Promise<Array<{ itemCode: string | null }>>;
    aggregate(args: unknown): Promise<{ _max: { id: unknown } }>;
  };
  $executeRaw(template: TemplateStringsArray, ...values: unknown[]): Promise<number>;
  $transaction<T>(fn: (tx: PullDb) => Promise<T>): Promise<T>;
}

function itemPayloadData(payload: Record<string, unknown>) {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    barcode: String(payload.barcode ?? ''),
    itemNo: payload.itemNo === null || payload.itemNo === undefined ? null : itemIdToDecimal(Number(payload.itemNo)),
    itemCode: (payload.itemCode as string | null) ?? null,
    gtin: (payload.gtin as string | null) ?? null,
    nameAr: String(payload.nameAr ?? ''),
    nameEn: String(payload.nameEn ?? ''),
    unit: String(payload.unit ?? ''),
    unitId: num(payload.unitId),
    category: String(payload.category ?? ''),
    categoryId: num(payload.categoryId),
    brandId: num(payload.brandId),
    basePrice: Number(payload.basePrice ?? 0),
    costPrice: payload.costPrice === null || payload.costPrice === undefined ? null : Number(payload.costPrice),
    vatRate: Number(payload.vatRate ?? 0),
    controlledStatus: (payload.controlledStatus as string | null) ?? null,
    requiresBatchTracking: Boolean(payload.requiresBatchTracking),
    // Producer payload mirrors toSharedCatalogItem: hasExpiry carries requiresExpiryDate's value.
    requiresExpiryDate: payload.hasExpiry === undefined ? true : Boolean(payload.hasExpiry),
    requiresSerialNumber: Boolean(payload.requiresSerialNumber),
    requiresPrescription: Boolean(payload.requiresPrescription),
    isControlledDrug: Boolean(payload.isControlledDrug),
    isNarcotic: Boolean(payload.isNarcotic),
    isTaxable: payload.isTaxable === undefined ? true : Boolean(payload.isTaxable),
    isTemperatureSensitive: Boolean(payload.isTemperatureSensitive),
    reorderLevel: Number(payload.reorderLevel ?? 0),
    sfdaRegistrationNo: (payload.registrationNo as string | null) ?? null,
    vendorNo: (payload.vendorNo as string | null) ?? null,
    manufacturerNo: (payload.manufacturerNo as string | null) ?? null,
    // Pack ladder rides the payload as a nested {cartonSize, boxSize, stripSize} (or null
    // for no ladder); flatten it onto the three dbo.items columns. Older payloads without
    // the field map to NULLs, matching their pre-ladder rows.
    packCartonSize: packNum(payload, 'cartonSize'),
    packBoxSize: packNum(payload, 'boxSize'),
    packStripSize: packNum(payload, 'stripSize'),
  };
}

function packNum(payload: Record<string, unknown>, key: string): number | null {
  const pack = payload.pack;
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return null;
  const value = (pack as Record<string, unknown>)[key];
  return value === null || value === undefined ? null : Number(value);
}

async function applyItemChange(tx: PullDb, change: PullChange): Promise<void> {
  const payload = JSON.parse(change.payloadJson) as Record<string, unknown>;
  const browserId = String(payload.id ?? change.entityId);
  const existingId = await resolveItemId(tx as never, browserId);
  const numericId =
    existingId ??
    (payload.barcode ? await resolveItemId(tx as never, String(payload.barcode)) : undefined);

  if (change.operation === 'delete') {
    if (numericId !== undefined) {
      await tx.item.update({ where: { id: itemIdToDecimal(numericId) }, data: { isActive: false } });
    }
    return;
  }

  const data = itemPayloadData(payload);
  let itemRowId: number;
  if (numericId !== undefined) {
    await tx.item.update({ where: { id: itemIdToDecimal(numericId) }, data });
    itemRowId = numericId;
  } else {
    itemRowId = await ensureItemId(tx as never, browserId, () => ({
      ...data,
      // ensureItemId's factory supplies the row number + legacy id itself; keep the payload's.
      legacyId: browserId,
    }));
    await tx.item.update({ where: { id: itemIdToDecimal(itemRowId) }, data });
  }

  // Alias barcodes ride along in the payload (barcodes[] minus the primary code).
  const aliases = (Array.isArray(payload.barcodes) ? payload.barcodes : [])
    .map((b) => String(b).trim())
    .filter((b) => b && b !== data.barcode);
  await tx.$executeRaw`DELETE FROM [dbo].[ItemBarcodes] WHERE [ItemId] = ${itemIdToDecimal(itemRowId)}`;
  for (const code of [...new Set(aliases)]) {
    await tx.$executeRaw`INSERT INTO [dbo].[ItemBarcodes] ([ItemId], [Barcode], [CreatedBy]) VALUES (${itemIdToDecimal(itemRowId)}, ${code}, ${'system'})`;
  }
}

/**
 * Pull one master-data batch and apply it atomically with the cursor advance. Unknown entity
 * types are skipped (cursor still advances — they are for future consumers, not this build).
 * Returns the number of changes consumed.
 */
async function pullAndApply(db: SyncWorkerDb & PullDb, branchId: string, transport: SyncTransport): Promise<number> {
  if (!transport.pull) return 0;
  const cursorRow = await db.syncPullCursor.findFirst({
    where: { branchId, consumer: 'MasterData' },
    select: { cursorSeq: true },
  });
  const cursor = Number(cursorRow?.cursorSeq ?? 0);
  const pulled = await transport.pull(cursor, 200);
  if (!pulled.changes.length) return 0;

  await db.$transaction(async (tx) => {
    for (const change of pulled.changes) {
      if (change.entityType === 'Item') await applyItemChange(tx, change);
    }
    await tx.syncPullCursor.upsert({
      where: { branchId_consumer: { branchId, consumer: 'MasterData' } },
      create: { branchId, consumer: 'MasterData', cursorSeq: BigInt(pulled.cursor) },
      update: { cursorSeq: BigInt(pulled.cursor) },
    });
  });
  return pulled.changes.length;
}

/**
 * One claim → push → settle cycle for a single branch. Transport is injected so the same code
 * path runs against the real central HTTP endpoint in production and fakes in tests.
 */
export async function runSyncTick(
  db: SyncWorkerDb,
  opts: {
    branchId: string;
    transport: SyncTransport;
    batchSize?: number;
    maxAttempts?: number;
    now?: Date;
  },
): Promise<SyncTickSummary> {
  const now = opts.now ?? new Date();
  const maxAttempts = opts.maxAttempts ?? MAX_SYNC_ATTEMPTS;
  const summary: SyncTickSummary = { claimed: 0, acked: 0, failed: 0, dead: 0, pulled: 0 };

  const rows = await db.syncOutbox.findMany({
    where: {
      branchId: opts.branchId,
      status: { in: ['pending', 'failed'] },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: { sequenceNo: 'asc' },
    take: opts.batchSize ?? DEFAULT_BATCH_SIZE,
  });
  summary.claimed = rows.length;

  let response: PushResponse | null = null;
  let transportError: string | null = null;
  if (rows.length > 0) {
    try {
      response = await opts.transport.push(
        rows.map((r) => ({
          messageId: r.messageId,
          sequenceNo: r.sequenceNo,
          entityType: r.entityType,
          entityId: r.entityId,
          payloadJson: r.payloadJson,
          payloadHash: r.payloadHash,
        })),
      );
    } catch (err) {
      transportError = err instanceof Error ? err.message : String(err);
    }

    if (transportError !== null || response === null) {
      for (const row of rows) {
        const outcome = await markFailed(db, row, opts.branchId, transportError ?? 'transport failed', now, maxAttempts);
        if (outcome === 'dead') summary.dead++;
        else summary.failed++;
      }
    } else {
      const ackedIds = new Set(response.acks.map((a) => a.messageId));
      const rejectedById = new Map(response.rejected.map((r) => [r.messageId, r.error]));
      for (const row of rows) {
        if (ackedIds.has(row.messageId)) {
          await db.syncOutbox.update({
            where: { messageId: row.messageId },
            data: { status: 'acked', lastError: null },
          });
          summary.acked++;
        } else {
          const outcome = await markFailed(
            db,
            row,
            opts.branchId,
            rejectedById.get(row.messageId) ?? 'central did not acknowledge this message',
            now,
            maxAttempts,
          );
          if (outcome === 'dead') summary.dead++;
          else summary.failed++;
        }
      }
    }
  }

  // Pull step (Phase 5): apply master-data deltas, then advance the cursor — all in one local
  // transaction per batch, so a crash mid-batch replays the same range idempotently next tick.
  let pullError: string | null = null;
  if (opts.transport.pull) {
    try {
      summary.pulled = await pullAndApply(db as never, opts.branchId, opts.transport);
    } catch (err) {
      pullError = err instanceof Error ? err.message : String(err);
      console.error('[sync] pull failed:', pullError);
    }
  }

  // Audit trail: one log row per worked tick; logging failures must never break settling above.
  if (summary.claimed > 0 || summary.pulled > 0) {
    try {
      await db.syncLog.create({
        data: {
          branchId: opts.branchId,
          direction: 'push',
          messageCount: summary.claimed,
          result: `acked=${summary.acked} failed=${summary.failed} dead=${summary.dead} pulled=${summary.pulled}${transportError ? ` transport=${transportError.slice(0, 160)}` : ''}${pullError ? ` pull=${pullError.slice(0, 160)}` : ''}`.slice(0, 500),
        },
      });
    } catch {
      // best-effort audit only
    }
  }
  return summary;
}

/** HTTP transport to the central sync endpoint (Phase 4 implements the receiver). */
export function createHttpSyncTransport(args: {
  centralUrl: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}): SyncTransport {
  const doFetch = args.fetchImpl ?? fetch;
  return {
    async push(messages) {
      const res = await doFetch(`${args.centralUrl.replace(/\/$/, '')}/api/sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sync-Client-Id': args.clientId,
          'X-Sync-Secret': args.clientSecret,
        },
        body: JSON.stringify({ messages }),
      });
      const text = await res.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
      if (!res.ok) {
        throw new Error(`central push failed (${res.status}): ${JSON.stringify(parsed).slice(0, 300)}`);
      }
      const body = parsed as Partial<PushResponse>;
      return {
        acks: Array.isArray(body.acks) ? body.acks : [],
        rejected: Array.isArray(body.rejected) ? body.rejected : [],
      };
    },

    async pull(cursor, limit) {
      const res = await doFetch(
        `${args.centralUrl.replace(/\/$/, '')}/api/sync/pull?cursor=${cursor}&limit=${limit}`,
        {
          headers: {
            'X-Sync-Client-Id': args.clientId,
            'X-Sync-Secret': args.clientSecret,
          },
        },
      );
      const text = await res.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
      if (!res.ok) {
        throw new Error(`central pull failed (${res.status}): ${JSON.stringify(parsed).slice(0, 300)}`);
      }
      const body = parsed as Partial<PullResponse>;
      return {
        changes: Array.isArray(body.changes) ? body.changes : [],
        cursor: typeof body.cursor === 'number' ? body.cursor : cursor,
      };
    },
  };
}

/**
 * Scheduler: SYNC_ENABLED=true + SYNC_CENTRAL_URL + SYNC_CLIENT_ID/SECRET required, otherwise
 * returns null (worker off — mirrors keep working exactly as before Phase 3). Branch identity
 * comes from this deployment's branch.json (terminalBranch) or SYNC_BRANCH_ID override.
 */
export function startSyncWorker(db: PrismaClient): NodeJS.Timeout | null {
  if (process.env.SYNC_ENABLED !== 'true') return null;
  const centralUrl = process.env.SYNC_CENTRAL_URL?.trim();
  const clientId = process.env.SYNC_CLIENT_ID?.trim();
  const clientSecret = process.env.SYNC_CLIENT_SECRET?.trim();
  if (!centralUrl || !clientId || !clientSecret) {
    console.warn('[sync] SYNC_ENABLED=true but SYNC_CENTRAL_URL/SYNC_CLIENT_ID/SYNC_CLIENT_SECRET incomplete - worker disabled');
    return null;
  }
  const branchId = process.env.SYNC_BRANCH_ID?.trim() || terminalBranch.id;
  const transport = createHttpSyncTransport({ centralUrl, clientId, clientSecret });
  const minutes = Number(process.env.SYNC_INTERVAL_SECONDS ?? 30);
  const intervalMs = Math.max(1, Number.isFinite(minutes) ? minutes : 30) * 1000;

  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const summary = await runSyncTick(db as unknown as SyncWorkerDb, { branchId, transport });
      if (summary.claimed > 0) {
        console.log(
          `[sync] branch=${branchId} claimed=${summary.claimed} acked=${summary.acked} failed=${summary.failed} dead=${summary.dead}`,
        );
      }
    } catch (err) {
      console.error('[sync] tick failed:', err instanceof Error ? err.message : String(err));
    } finally {
      ticking = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  console.log(`[sync] worker enabled for branch ${branchId} -> ${centralUrl} every ${intervalMs / 1000}s`);
  return timer;
}
