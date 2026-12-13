// POS Sync Phase 4: central (HQ) sync API — machine-to-machine, mounted BEFORE the user-JWT
// gate in index.ts and authenticated by per-branch client credentials (SyncClients), never by
// user tokens. The branch identity ALWAYS comes from the credential record, never the body.
//
// POST /api/sync/push  — batch apply with transactional inbox dedupe + receipts (ACK contract
//                        frozen in Phase 3: {acks:[{messageId,result}], rejected:[{messageId,error}]})
// GET  /api/sync/pull  — master-data delta feed by cursor (MasterDataChangeLog)
import { createHash, timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { prisma } from '../db/prisma.js';
import { RequestError, badRequest } from '../validation/common.js';
import { resolveItemId, itemIdToDecimal } from '../items/ids.js';
import { hashPayload } from '../sync/outbox.js';
import { requireAdmin } from '../auth/middleware.js';
import { tenantOf } from '../tenant.js';
import { buildReconciliation, recordInventoryMovement } from '../inventory/ledger.js';

export const syncRouter = Router();

export interface SyncClientContext {
  clientId: string;
  branchId: string;
  companyId: string;
}

declare global {
  namespace Express {
    interface Request {
      syncClient?: SyncClientContext;
    }
  }
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

export async function requireSyncClient(req: Request, res: Response, next: NextFunction): Promise<void> {
  const clientId = req.header('x-sync-client-id')?.trim();
  const secret = req.header('x-sync-secret')?.trim();
  if (!clientId || !secret) {
    res.status(401).json({ error: 'sync credentials required' });
    return;
  }
  try {
    const client = await prisma.syncClient.findFirst({
      where: { clientId, isActive: true },
      select: { clientId: true, secretHash: true, branchId: true, companyId: true },
    });
    const presented = Buffer.from(hashSecret(secret), 'utf8');
    const stored = Buffer.from(client?.secretHash ?? '', 'utf8');
    const matches = client !== null && presented.length === stored.length && timingSafeEqual(presented, stored);
    if (!client || !matches) {
      res.status(401).json({ error: 'invalid sync credentials' });
      return;
    }
    req.syncClient = { clientId: client.clientId, branchId: client.branchId, companyId: client.companyId };
    // Fire-and-forget usage stamp; failures never affect the request outcome.
    void prisma.syncClient
      .update({ where: { clientId: client.clientId }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);
    next();
  } catch {
    res.status(502).json({ error: 'sync authentication unavailable' });
  }
}

interface PushMessageInput {
  messageId: string;
  sequenceNo: number;
  entityType: string;
  entityId: string;
  payloadJson: string;
  payloadHash: string;
}

function parsePushBody(body: unknown): PushMessageInput[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('JSON object body is required.');
  const messages = (body as Record<string, unknown>).messages;
  if (!Array.isArray(messages) || messages.length === 0) throw badRequest('`messages` must be a non-empty array.');
  if (messages.length > 500) throw badRequest('At most 500 messages per push.');
  return messages.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest(`messages[${index}] must be an object.`);
    const m = raw as Record<string, unknown>;
    const text = (v: unknown, field: string) => {
      if (typeof v !== 'string' || !v.trim()) throw badRequest(`messages[${index}].${field} is required.`);
      return v;
    };
    const sequenceNo = Number(m.sequenceNo);
    if (!Number.isSafeInteger(sequenceNo) || sequenceNo < 1) throw badRequest(`messages[${index}].sequenceNo must be a positive integer.`);
    return {
      messageId: text(m.messageId, 'messageId'),
      sequenceNo,
      entityType: text(m.entityType, 'entityType'),
      entityId: text(m.entityId, 'entityId'),
      payloadJson: text(m.payloadJson, 'payloadJson'),
      payloadHash: text(m.payloadHash, 'payloadHash'),
    };
  });
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function applySale(tx: Tx, client: SyncClientContext, messageId: string, payload: Record<string, unknown>): Promise<'applied' | 'duplicate'> {
  const saleId = String(payload.id ?? '');
  const existing = await tx.sale.findFirst({
    where: { id: saleId },
    select: { id: true, branchId: true, companyId: true, invoiceNo: true },
  });
  if (existing) {
    if (existing.branchId !== client.branchId || existing.companyId !== client.companyId) {
      throw new Error(`sale ${saleId} already exists for another branch`);
    }
    return 'duplicate';
  }

  const lines = (Array.isArray(payload.lines) ? payload.lines : []) as Array<Record<string, unknown>>;
  const resolvedLines: Array<{ line: Record<string, unknown>; itemRowId: number }> = [];
  for (const line of lines) {
    const browserId = String(line.itemId ?? '');
    const itemRowId = await resolveItemId(tx as never, browserId);
    if (itemRowId === undefined) throw new Error(`unknown item ${browserId} - master data must sync first`);
    resolvedLines.push({ line, itemRowId });
  }
  const payments = (Array.isArray(payload.payments) ? payload.payments : []) as Array<Record<string, unknown>>;
  const num = (v: unknown) => Number(v ?? 0);

  await tx.sale.create({
    data: {
      id: saleId,
      invoiceNo: String(payload.invoiceNo ?? ''),
      branchId: client.branchId,
      companyId: client.companyId,
      invoiceType: String(payload.invoiceType ?? 'simplified'),
      date: new Date(String(payload.date)),
      customerId: (payload.customerId as string | null) ?? null,
      customerNameAr: (payload.customerNameAr as string | null) ?? null,
      customerNameEn: (payload.customerNameEn as string | null) ?? null,
      subtotalExclVat: num(payload.subtotalExclVat),
      totalDiscount: num(payload.totalDiscount),
      totalVatAmount: num(payload.totalVatAmount),
      totalInclVat: num(payload.totalInclVat),
      totalIncentive: payload.totalIncentive === null || payload.totalIncentive === undefined ? null : num(payload.totalIncentive),
      zatcaQrBase64: '',
      zatcaStatus: String(payload.zatcaStatus ?? ''),
      status: String(payload.status ?? 'completed'),
      cashierName: String(payload.cashierName ?? ''),
      originBranchId: client.branchId,
      sourceMessageId: messageId,
      syncedAt: new Date(),
      lines: {
        create: resolvedLines.map(({ line, itemRowId }) => ({
          id: String(line.id ?? ''),
          itemId: itemIdToDecimal(itemRowId),
          itemNameAr: String(line.itemNameAr ?? ''),
          itemNameEn: String(line.itemNameEn ?? ''),
          batchId: String(line.batchId ?? ''),
          batchNo: String(line.batchNo ?? ''),
          expiryDate: line.expiryDate ? new Date(String(line.expiryDate)) : new Date(),
          qty: num(line.qty),
          unitPrice: num(line.unitPrice),
          vatRate: num(line.vatRate),
          discountAmount: num(line.discountAmount),
          netExclVat: num(line.netExclVat),
          vatAmount: num(line.vatAmount),
          totalInclVat: num(line.totalInclVat),
          returnedQty: num(line.returnedQty),
          unitCostPrice: num(line.unitCostPrice),
          incentiveType: (line.incentiveType as string | null) ?? null,
          incentiveRate: line.incentiveRate === null || line.incentiveRate === undefined ? null : num(line.incentiveRate),
          incentiveAmount: line.incentiveAmount === null || line.incentiveAmount === undefined ? null : num(line.incentiveAmount),
          totalCost: num(line.totalCost),
          gtin: (line.gtin as string | null) ?? null,
        })),
      },
      payments: {
        create: payments.map((p) => ({
          method: String(p.method ?? 'cash'),
          amount: num(p.amount),
          cardNetwork: (p.cardNetwork as string | null) ?? null,
          insuranceCompany: (p.insuranceCompany as string | null) ?? null,
          insuranceApprovalCode: (p.insuranceApprovalCode as string | null) ?? null,
          originBranchId: client.branchId,
          sourceMessageId: messageId,
          syncedAt: new Date(),
        })),
      },
    },
  });
  // POS Sync Phase 6: mirror ledger rows for the consolidated branch stock-out (audit trail;
  // balanceAfter stays null — HQ does not hold this branch's physical stock).
  for (const { line, itemRowId } of resolvedLines) {
    await recordInventoryMovement(tx, {
      companyId: client.companyId,
      branchId: client.branchId,
      itemRowId,
      batchId: String(line.batchId ?? '') || null,
      batchNo: String(line.batchNo ?? ''),
      movementType: 'sync_sale',
      qty: -num(line.qty),
      balanceAfter: null,
      referenceType: 'Sale',
      referenceId: saleId,
      sourceMessageId: messageId,
    });
  }
  return 'applied';
}

async function applyReturn(tx: Tx, client: SyncClientContext, messageId: string, payload: Record<string, unknown>): Promise<'applied' | 'duplicate'> {
  const returnId = String(payload.id ?? '');
  const existing = await tx.returnRecord.findFirst({
    where: { id: returnId },
    select: { id: true, branchId: true, companyId: true },
  });
  if (existing) {
    if (existing.branchId !== client.branchId || existing.companyId !== client.companyId) {
      throw new Error(`return ${returnId} already exists for another branch`);
    }
    return 'duplicate';
  }
  const originalInvoiceId = String(payload.originalInvoiceId ?? '');
  const original = await tx.sale.findFirst({
    where: { id: originalInvoiceId, branchId: client.branchId, companyId: client.companyId },
    select: { id: true },
  });
  if (!original) throw new Error(`original sale ${originalInvoiceId} not synced yet`);

  const lines = (Array.isArray(payload.lines) ? payload.lines : []) as Array<Record<string, unknown>>;
  await tx.returnRecord.create({
    data: {
      id: returnId,
      returnNo: String(payload.returnNo ?? ''),
      branchId: client.branchId,
      companyId: client.companyId,
      date: new Date(String(payload.date)),
      originalInvoiceId,
      originalInvoiceNo: String(payload.originalInvoiceNo ?? ''),
      totalRefund: Number(payload.totalRefund ?? 0),
      reason: String(payload.reason ?? ''),
      originBranchId: client.branchId,
      sourceMessageId: messageId,
      syncedAt: new Date(),
      lines: {
        create: lines.map((l) => ({
          saleLineId: String(l.saleLineId ?? ''),
          itemNameEn: String(l.itemNameEn ?? ''),
          qty: Number(l.qty ?? 0),
          refundAmount: Number(l.refundAmount ?? 0),
        })),
      },
    },
  });
  for (const line of lines) {
    await tx.saleLine.updateMany({
      where: { id: String(line.saleLineId ?? '') },
      data: { returnedQty: { increment: Number(line.qty ?? 0) } },
    });
  }
  const updatedStatus = String(payload.updatedInvoiceStatus ?? '');
  if (updatedStatus === 'returned' || updatedStatus === 'partially_returned') {
    await tx.sale.update({ where: { id: originalInvoiceId }, data: { status: updatedStatus } });
  }
  // POS Sync Phase 6: mirror ledger rows for the consolidated restock.
  for (const line of lines) {
    const saleLine = await tx.saleLine.findFirst({
      where: { id: String(line.saleLineId ?? '') },
      select: { itemId: true, batchNo: true },
    });
    if (!saleLine) continue;
    await recordInventoryMovement(tx, {
      companyId: client.companyId,
      branchId: client.branchId,
      itemRowId: Number(saleLine.itemId),
      batchId: null,
      batchNo: saleLine.batchNo,
      movementType: 'sync_return',
      qty: Number(line.qty ?? 0),
      balanceAfter: null,
      referenceType: 'Return',
      referenceId: returnId,
      sourceMessageId: messageId,
    });
  }
  return 'applied';
}

syncRouter.post('/push', requireSyncClient, async (req: Request, res: Response) => {
  const client = req.syncClient!;
  let messages: PushMessageInput[];
  try {
    messages = parsePushBody(req.body);
  } catch (err) {
    if (err instanceof RequestError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }

  const acks: Array<{ messageId: string; result: string }> = [];
  const rejected: Array<{ messageId: string; error: string }> = [];

  try {
    await prisma.$transaction(async (tx) => {
      for (const message of [...messages].sort((a, b) => a.sequenceNo - b.sequenceNo)) {
        try {
          if (hashPayload(message.payloadJson) !== message.payloadHash) {
            throw new Error('payload hash mismatch');
          }
          const existingByMessage = await tx.syncInbox.findFirst({
            where: { branchId: client.branchId, messageId: message.messageId },
            select: { payloadHash: true },
          });
          const existingByEntity = await tx.syncInbox.findFirst({
            where: { branchId: client.branchId, entityType: message.entityType, entityId: message.entityId },
            select: { payloadHash: true, messageId: true },
          });
          if (existingByMessage || existingByEntity) {
            const known = existingByMessage ?? existingByEntity!;
            if (known.payloadHash !== message.payloadHash) {
              throw new Error('entity already synced with different payload');
            }
            acks.push({ messageId: message.messageId, result: 'duplicate' });
            continue;
          }

          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(message.payloadJson) as Record<string, unknown>;
          } catch {
            throw new Error('payloadJson is not valid JSON');
          }
          let result: 'applied' | 'duplicate';
          if (message.entityType === 'Sale') result = await applySale(tx, client, message.messageId, payload);
          else if (message.entityType === 'Return') result = await applyReturn(tx, client, message.messageId, payload);
          else throw new Error(`unsupported entityType ${message.entityType}`);

          await tx.syncInbox.create({
            data: {
              branchId: client.branchId,
              messageId: message.messageId,
              companyId: client.companyId,
              entityType: message.entityType,
              entityId: message.entityId,
              sequenceNo: message.sequenceNo,
              payloadHash: message.payloadHash,
            },
          });
          await tx.syncReceipt.create({
            data: {
              branchId: client.branchId,
              messageId: message.messageId,
              result,
            },
          });
          acks.push({ messageId: message.messageId, result });
        } catch (err) {
          rejected.push({
            messageId: message.messageId,
            error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
          });
        }
      }
    });
  } catch {
    res.status(502).json({ error: 'central sync transaction failed' });
    return;
  }

  res.json({ acks, rejected });
});

syncRouter.get('/pull', requireSyncClient, async (req: Request, res: Response) => {
  const client = req.syncClient!;
  const cursorParsed = Number.parseInt(String(req.query.cursor ?? '0'), 10);
  const cursor = Number.isSafeInteger(cursorParsed) && cursorParsed > 0 ? cursorParsed : 0;
  const limitParsed = Number.parseInt(String(req.query.limit ?? '200'), 10);
  const limit = Number.isFinite(limitParsed) ? Math.min(500, Math.max(1, limitParsed)) : 200;
  try {
    const changes = await prisma.masterDataChangeLog.findMany({
      where: { companyId: client.companyId, seq: { gt: cursor } },
      orderBy: { seq: 'asc' },
      take: limit,
      select: { seq: true, entityType: true, entityId: true, operation: true, payloadJson: true, changedAt: true },
    });
    res.json({
      changes: changes.map((c) => ({
        seq: c.seq,
        entityType: c.entityType,
        entityId: c.entityId,
        operation: c.operation,
        payloadJson: c.payloadJson,
        changedAt: c.changedAt.toISOString(),
      })),
      cursor: changes.length ? changes[changes.length - 1].seq : cursor,
    });
  } catch {
    res.status(502).json({ error: 'central pull failed' });
  }
});

// ---------------------------------------------------------------------------
// User-facing status (mounted AFTER the JWT tenant gate — see index.ts). The machine router
// above never sees these paths; this router never accepts machine credentials.
// ---------------------------------------------------------------------------

export interface SyncStatus {
  enabled: boolean;
  centralConfigured: boolean;
  branchId: string;
  pending: number;
  failed: number;
  dead: number;
  acked: number;
  lastSyncAt: string | null;
  lastResult: string | null;
  lastError: string | null;
}

interface SyncStatusDb {
  syncOutbox: { groupBy(args: unknown): Promise<Array<{ status: string; _count: { _all: number } }>> };
  syncLog: { findFirst(args: unknown): Promise<{ createdAt: Date; result: string | null } | null> };
  syncError: { findFirst(args: unknown): Promise<{ error: string } | null> };
}

export async function buildSyncStatus(
  db: SyncStatusDb,
  args: { branchId: string; enabled: boolean; centralConfigured: boolean },
): Promise<SyncStatus> {
  const groups = await db.syncOutbox.groupBy({
    by: ['status'],
    where: { branchId: args.branchId },
    _count: { _all: true },
  });
  const byStatus = new Map(groups.map((g) => [g.status, g._count._all]));
  const [lastLog, lastError] = await Promise.all([
    db.syncLog.findFirst({
      where: { branchId: args.branchId },
      orderBy: { id: 'desc' },
      select: { createdAt: true, result: true },
    }),
    db.syncError.findFirst({
      where: { branchId: args.branchId, resolvedAt: null },
      orderBy: { id: 'desc' },
      select: { error: true },
    }),
  ]);
  return {
    enabled: args.enabled,
    centralConfigured: args.centralConfigured,
    branchId: args.branchId,
    pending: byStatus.get('pending') ?? 0,
    failed: byStatus.get('failed') ?? 0,
    dead: byStatus.get('dead') ?? 0,
    acked: byStatus.get('acked') ?? 0,
    lastSyncAt: lastLog ? lastLog.createdAt.toISOString() : null,
    lastResult: lastLog?.result ?? null,
    lastError: lastError?.error?.slice(0, 300) ?? null,
  };
}

export interface SyncBranchRow {
  branchId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  messagesReceived: number;
  lastAckAt: string | null;
}

interface SyncBranchesDb {
  branch: { findMany(args: unknown): Promise<Array<{ id: string; code: string; nameEn: string; nameAr: string }>> };
  syncInbox: { groupBy(args: unknown): Promise<Array<{ branchId: string; _count: { _all: number } }>> };
  syncReceipt: { groupBy(args: unknown): Promise<Array<{ branchId: string; _max: { ackAt: Date | null } }>> };
}

export async function buildSyncBranches(db: SyncBranchesDb, companyId: string): Promise<SyncBranchRow[]> {
  const [branches, inboxCounts, lastAcks] = await Promise.all([
    db.branch.findMany({
      where: { companyId, isActive: true },
      select: { id: true, code: true, nameEn: true, nameAr: true },
      orderBy: { code: 'asc' },
    }),
    db.syncInbox.groupBy({ by: ['branchId'], where: { companyId }, _count: { _all: true } }),
    db.syncReceipt.groupBy({ by: ['branchId'], _max: { ackAt: true } }),
  ]);
  const countByBranch = new Map(inboxCounts.map((g) => [g.branchId, g._count._all]));
  const ackByBranch = new Map(lastAcks.map((g) => [g.branchId, g._max.ackAt]));
  return branches.map((b) => ({
    branchId: b.id,
    code: b.code,
    nameEn: b.nameEn,
    nameAr: b.nameAr,
    messagesReceived: countByBranch.get(b.id) ?? 0,
    lastAckAt: ackByBranch.get(b.id)?.toISOString() ?? null,
  }));
}

export const syncStatusRouter = Router();

syncStatusRouter.get('/status', async (req, res) => {
  try {
    const tenant = tenantOf(req);
    const status = await buildSyncStatus(prisma as never, {
      branchId: tenant.branchId,
      enabled: process.env.SYNC_ENABLED === 'true',
      centralConfigured: Boolean(
        process.env.SYNC_CENTRAL_URL && process.env.SYNC_CLIENT_ID && process.env.SYNC_CLIENT_SECRET,
      ),
    });
    res.json(status);
  } catch {
    res.status(502).json({ error: 'sync status unavailable' });
  }
});

syncStatusRouter.get('/reconcile', requireAdmin, async (req, res) => {
  try {
    const tenant = tenantOf(req);
    const branchId = String(req.query.branchId ?? tenant.branchId);
    res.json(await buildReconciliation(prisma as never, { companyId: tenant.companyId, branchId }));
  } catch {
    res.status(502).json({ error: 'inventory reconciliation unavailable' });
  }
});

syncStatusRouter.get('/branches', requireAdmin, async (req, res) => {
  try {
    const tenant = tenantOf(req);
    res.json({ branches: await buildSyncBranches(prisma as never, tenant.companyId) });
  } catch {
    res.status(502).json({ error: 'branch sync monitoring unavailable' });
  }
});
