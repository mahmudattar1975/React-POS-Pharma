import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { assertBranchAcceptsWrites } from '../branchActive.js';
import { requirePermission } from '../auth/middleware.js';
import { isAdminRequest } from '../branchesView.js';
import { securityAudit, type AuditOutcome } from '../audit.js';
import { RequestError, oneOf } from '../validation/common.js';
import { resolveItemId } from '../items/ids.js';
import { validateDecisionNote, validateTransferRequest } from '../transfers/validation.js';

// Phase 5.4 (Governance §14): inter-branch stock transfer ledger.
//
// Decision (owner): a transfer is a LEDGER movement in the shared SQL stock, approved by an
// administrator. The browser's localStorage stock is deliberately NOT rewritten here - a terminal
// keeps selling from its local copy and will reconcile when it receives/syncs. Moving both records
// at once would make a failed sync silently double or lose stock.
//
// Applied with hand-written SQL for two reasons: the movement itself needs conditional, locked
// updates (`qtyOnHand >= qty`) that Prisma's model writes cannot express, and the live shared
// database is applied with `sqlcmd` (see the migration) rather than `migrate deploy`.
//
// Tenant rules: the source branch is always the requesting terminal's branch (never the payload),
// the destination must be an active branch of the same company, and only an admin can approve or
// reject. Re-approving an approved transfer is a no-op so a client retry cannot move stock twice.
export const stockTransfersRouter = Router();

interface TransferHeaderRow {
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

interface TransferLineRow {
  lineNo: number;
  itemRowId: Prisma.Decimal | number;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  batchNo: string;
  qty: number;
}

interface SourceBatchRow {
  id: string;
  qtyOnHand: number;
  expiryDate: Date;
  purchasePrice: Prisma.Decimal | number;
  purchaseDiscountPercent: Prisma.Decimal | number;
  costPrice: Prisma.Decimal | number;
  gtin: string | null;
  salePriceOverride: Prisma.Decimal | number | null;
}

const HEADER_COLUMNS = Prisma.sql`
  [id], [transferNo], [companyId], [fromBranchId], [toBranchId], [status], [notes],
  [requestedBy], [requestedAt], [decidedBy], [decidedAt], [decisionNote]
`;

function actorName(req: Request): string {
  return (req.auth?.username?.trim() || req.auth?.fullName?.trim() || 'unknown').slice(0, 30);
}

function actorIdOf(req: Request): number | null {
  const id = req.auth?.cashierId;
  return id !== undefined && Number.isSafeInteger(id) && id > 0 ? id : null;
}

function branchPrefix(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'BR';
}

function respondWithError(res: Response, err: unknown): void {
  if (err instanceof RequestError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({ error: 'This transfer document already exists.' });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ error: 'Stock transfer not found.' });
      return;
    }
  }
  console.error('[stock-transfers]', err);
  res.status(502).json({ error: 'Could not complete the stock transfer right now.' });
}

async function auditTransfer(
  req: Request,
  action: string,
  outcome: AuditOutcome,
  detail: Record<string, string | number | boolean | null | undefined>,
): Promise<void> {
  try {
    await securityAudit(req, action, outcome, detail);
  } catch (err) {
    console.error(`[stock-transfers] failed to audit ${action} (${outcome}):`, err);
  }
}

// The source branch always comes from the verified tenant; allow the caller to see transfers either
// side of the movement when listing.
function scopeNonAdmin(tenantBranchId: string): Prisma.Sql {
  return Prisma.sql`(t.[fromBranchId] = ${tenantBranchId} OR t.[toBranchId] = ${tenantBranchId})`;
}

stockTransfersRouter.get('/', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const status = oneOf(
      typeof req.query.status === 'string' ? req.query.status : 'all',
      'status',
      ['all', 'pending', 'approved', 'rejected', 'cancelled'],
    );

    // Spreadsheet-safe list response: header fields plus how many lines/units it moves. Paginated
    // because a head-office view accumulates every past transfer.
    const rows = await prisma.$queryRaw<Array<TransferHeaderRow & { lineCount: number; totalQty: number }>>(
      Prisma.sql`
        SELECT t.[id] AS [id], t.[transferNo] AS [transferNo], t.[companyId] AS [companyId],
               t.[fromBranchId] AS [fromBranchId], t.[toBranchId] AS [toBranchId],
               t.[status] AS [status], t.[notes] AS [notes], t.[requestedBy] AS [requestedBy],
               t.[requestedAt] AS [requestedAt], t.[decidedBy] AS [decidedBy],
               t.[decidedAt] AS [decidedAt], t.[decisionNote] AS [decisionNote],
               (SELECT COUNT(*) FROM [stock_transfer_lines] l WHERE l.[transferId] = t.[id]) AS [lineCount],
               (SELECT COALESCE(SUM(l.[qty]), 0) FROM [stock_transfer_lines] l WHERE l.[transferId] = t.[id]) AS [totalQty]
        FROM [stock_transfers] t
        WHERE t.[companyId] = ${tenant.companyId}${status === 'all' ? Prisma.empty : Prisma.sql` AND t.[status] = ${status}`}
          ${isAdminRequest(req) ? Prisma.empty : Prisma.sql` AND ${scopeNonAdmin(tenant.branchId)}`}
        ORDER BY t.[requestedAt] DESC
        OFFSET 0 ROWS FETCH NEXT 100 ROWS ONLY
      `,
    );

    res.json({ transfers: rows });
  } catch (err) {
    respondWithError(res, err);
  }
});

stockTransfersRouter.post('/', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const input = validateTransferRequest(req.body, tenant.branchId);

    // The destination must be a live branch of the same company. A foreign branch id is invisible.
    const destination = await prisma.branch.findFirst({
      where: { id: input.toBranchId, companyId: tenant.companyId },
      select: { id: true, code: true, isActive: true },
    });
    if (!destination) {
      res.status(400).json({ error: 'Destination branch was not found in this company.' });
      return;
    }
    if (!destination.isActive) {
      res.status(400).json({ error: 'Destination branch is deactivated.' });
      return;
    }

    // Resolve every browser item id once; the ledger stores both the visible id and SQL's row id so
    // approval never has to guess which master row a line meant.
    const resolved: Array<{
      itemId: string;
      itemRowId: number;
      itemNameEn: string;
      itemNameAr: string;
      batchNo: string;
      qty: number;
      unitCost: number | null;
    }> = [];
    for (const line of input.lines) {
      const itemRowId = await resolveItemId(prisma, line.itemId);
      if (itemRowId === undefined) {
        res.status(400).json({ error: `Item ${line.itemId} does not exist in the item master.` });
        return;
      }
      resolved.push({ ...line, itemRowId });
    }

    const source = await prisma.branch.findFirst({
      where: { id: tenant.branchId, companyId: tenant.companyId },
      select: { code: true },
    });
    const prefix = branchPrefix(source?.code ?? tenant.branchId);
    const requestedBy = actorName(req);

    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRaw<TransferHeaderRow[]>(Prisma.sql`
        SELECT TOP (1) ${HEADER_COLUMNS}
        FROM [stock_transfers]
        WHERE [id] = ${input.id} AND [companyId] = ${tenant.companyId}
      `);
      if (existing.length) {
        const row = existing[0];
        if (row.fromBranchId !== tenant.branchId || row.toBranchId !== input.toBranchId) {
          throw new RequestError(409, 'This transfer id already belongs to a different branch pair.');
        }
        return { duplicate: true, transfer: row };
      }

      // A database sequence makes the number allocation atomic without holding a counter row lock.
      // Gaps (a failed insert) are harmless; the number is a reference, not a stock quantity.
      const sequence = await tx.$queryRaw<Array<{ value: number }>>(Prisma.sql`
        SELECT NEXT VALUE FOR [dbo].[stock_transfer_no_seq] AS [value]
      `);
      const transferNo = `${prefix}-TRF-${String(Number(sequence[0].value)).padStart(6, '0')}`;
      const requestedAt = new Date();

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO [stock_transfers]
          ([id], [transferNo], [companyId], [fromBranchId], [toBranchId], [status], [notes],
           [requestedBy], [requestedAt], [updatedAt], [CreatedBy], [CreatedById])
        VALUES
          (${input.id}, ${transferNo}, ${tenant.companyId}, ${tenant.branchId}, ${input.toBranchId},
           N'pending', ${input.notes}, ${requestedBy}, SYSDATETIME(), SYSDATETIME(), ${requestedBy}, ${actorIdOf(req)})
      `);

      for (const [index, line] of resolved.entries()) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO [stock_transfer_lines]
            ([id], [transferId], [lineNo], [itemId], [itemRowId], [itemNameEn], [itemNameAr],
             [batchNo], [qty], [unitCost], [CreatedBy], [CreatedById])
          VALUES
            (${`trf-line-${randomUUID()}`}, ${input.id}, ${index + 1}, ${line.itemId},
             ${line.itemRowId}, ${line.itemNameEn}, ${line.itemNameAr}, ${line.batchNo},
             ${line.qty}, ${line.unitCost}, ${requestedBy}, ${actorIdOf(req)})
        `);
      }

      return {
        duplicate: false,
        transfer: {
          id: input.id,
          transferNo,
          companyId: tenant.companyId,
          fromBranchId: tenant.branchId,
          toBranchId: input.toBranchId,
          status: 'pending',
          notes: input.notes,
          requestedBy,
          requestedAt,
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
        } satisfies TransferHeaderRow,
      };
    });

    await auditTransfer(req, 'stock_transfer.request', 'success', {
      transferId: outcome.transfer.id,
      transferNo: outcome.transfer.transferNo,
      fromBranchId: outcome.transfer.fromBranchId,
      toBranchId: outcome.transfer.toBranchId,
      lines: resolved.length,
      duplicate: outcome.duplicate,
    });

    res.status(outcome.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: outcome.duplicate,
      transfer: outcome.transfer,
    });
  } catch (err) {
    await auditTransfer(req, 'stock_transfer.request', 'failure', { reason: 'request_rejected' });
    respondWithError(res, err);
  }
});

stockTransfersRouter.post('/:id/approve', requirePermission('inventory.transfers.approve'), async (req: Request, res: Response) => {
  const decisionNote = validateDecisionNote(req.body);
  try {
    const tenant = tenantOf(req);
    const decidedBy = actorName(req);

    const result = await prisma.$transaction(async (tx) => {
      const [header] = await tx.$queryRaw<TransferHeaderRow[]>(Prisma.sql`
        SELECT ${HEADER_COLUMNS}
        FROM [stock_transfers] WITH (UPDLOCK, ROWLOCK)
        WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId}
      `);
      if (!header) throw new RequestError(404, 'Stock transfer not found.');
      // Idempotent approval: a retried request must not move the same units twice.
      if (header.status === 'approved') return { header, alreadyApproved: true, movedLines: 0 };
      if (header.status !== 'pending') {
        throw new RequestError(409, `Only a pending transfer can be approved (current status: ${header.status}).`);
      }

      const lines = await tx.$queryRaw<TransferLineRow[]>(Prisma.sql`
        SELECT [lineNo], [itemRowId], [itemId], [itemNameEn], [itemNameAr], [batchNo], [qty]
        FROM [stock_transfer_lines]
        WHERE [transferId] = ${header.id}
        ORDER BY [lineNo] ASC
      `);
      if (!lines.length) throw new RequestError(409, 'The transfer has no lines.');

      for (const line of lines) {
        const itemRowId = Number(line.itemRowId);
        // Lock the source batch row and read the commercial fields the destination copy inherits,
        // so the receiving branch gets the same expiry/cost/GTIN the sending branch had.
        const [sourceBatch] = await tx.$queryRaw<SourceBatchRow[]>(Prisma.sql`
          SELECT TOP (1)
            [id], [qtyOnHand], [expiryDate], [purchasePrice], [purchaseDiscountPercent],
            [costPrice], [gtin], [salePriceOverride]
          FROM [batches] WITH (UPDLOCK, ROWLOCK)
          WHERE [companyId] = ${tenant.companyId} AND [branchId] = ${header.fromBranchId}
            AND [itemId] = ${itemRowId} AND [batchNo] = ${line.batchNo}
          ORDER BY [expiryDate] ASC, [id] ASC
        `);
        if (!sourceBatch || Number(sourceBatch.qtyOnHand) < line.qty) {
          throw new RequestError(
            409,
            `Insufficient stock for ${line.itemNameEn || line.itemNameAr || line.itemId} / batch ${line.batchNo} at the source branch.`,
          );
        }

        // Conditional decrement: if another sale/transfer moved the batch between the read and this
        // write, nothing is applied and the whole approval rolls back.
        const decremented = await tx.$executeRaw(Prisma.sql`
          UPDATE [batches]
          SET [qtyOnHand] = [qtyOnHand] - ${line.qty}, [UpdatedBy] = ${decidedBy}, [UpdatedById] = ${actorIdOf(req)}
          WHERE [id] = ${sourceBatch.id} AND [qtyOnHand] >= ${line.qty}
        `);
        if (decremented !== 1) {
          throw new RequestError(409, `Stock for batch ${line.batchNo} changed while approving; nothing was transferred.`);
        }

        const [destinationBatch] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT TOP (1) [id]
          FROM [batches] WITH (UPDLOCK, HOLDLOCK, ROWLOCK)
          WHERE [companyId] = ${tenant.companyId} AND [branchId] = ${header.toBranchId}
            AND [itemId] = ${itemRowId} AND [batchNo] = ${line.batchNo}
          ORDER BY [expiryDate] ASC, [id] ASC
        `);
        if (destinationBatch) {
          await tx.$executeRaw(Prisma.sql`
            UPDATE [batches]
            SET [qtyOnHand] = [qtyOnHand] + ${line.qty}, [UpdatedBy] = ${decidedBy}, [UpdatedById] = ${actorIdOf(req)}
            WHERE [id] = ${destinationBatch.id}
          `);
        } else {
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO [batches]
              ([id], [branchId], [companyId], [itemId], [batchNo], [expiryDate], [receivedDate],
               [qtyOnHand], [purchasePrice], [purchaseDiscountPercent], [costPrice], [gtin],
               [salePriceOverride], [CreatedBy], [CreatedById])
            VALUES
              (${`trf-${randomUUID()}`}, ${header.toBranchId}, ${tenant.companyId}, ${itemRowId},
               ${line.batchNo}, ${sourceBatch.expiryDate}, SYSDATETIME(), ${line.qty},
               ${sourceBatch.purchasePrice}, ${sourceBatch.purchaseDiscountPercent},
               ${sourceBatch.costPrice}, ${sourceBatch.gtin}, ${sourceBatch.salePriceOverride},
               ${decidedBy}, ${actorIdOf(req)})
          `);
        }
      }

      const updated = await tx.$executeRaw(Prisma.sql`
        UPDATE [stock_transfers]
        SET [status] = N'approved', [decidedBy] = ${decidedBy}, [decidedAt] = SYSDATETIME(),
            [decisionNote] = ${decisionNote}, [UpdatedBy] = ${decidedBy}, [UpdatedById] = ${actorIdOf(req)}, [updatedAt] = SYSDATETIME()
        WHERE [id] = ${header.id} AND [companyId] = ${tenant.companyId} AND [status] = N'pending'
      `);
      if (updated !== 1) {
        throw new RequestError(409, 'The transfer was decided by another administrator.');
      }

      return {
        header: {
          ...header,
          status: 'approved',
          decidedBy,
          decidedAt: new Date(),
          decisionNote,
        } satisfies TransferHeaderRow,
        alreadyApproved: false,
        movedLines: lines.length,
      };
    });

    await auditTransfer(req, 'stock_transfer.approve', 'success', {
      transferId: result.header.id,
      transferNo: result.header.transferNo,
      fromBranchId: result.header.fromBranchId,
      toBranchId: result.header.toBranchId,
      lines: result.movedLines,
      alreadyApproved: result.alreadyApproved,
    });

    res.json({ ok: true, alreadyApproved: result.alreadyApproved, transfer: result.header });
  } catch (err) {
    await auditTransfer(req, 'stock_transfer.approve', 'failure', {
      transferId: req.params.id,
      reason: 'approval_rejected',
    });
    respondWithError(res, err);
  }
});

stockTransfersRouter.post('/:id/reject', requirePermission('inventory.transfers.reject'), async (req: Request, res: Response) => {
  const decisionNote = validateDecisionNote(req.body);
  try {
    const tenant = tenantOf(req);
    const decidedBy = actorName(req);

    const result = await prisma.$transaction(async (tx) => {
      const [header] = await tx.$queryRaw<TransferHeaderRow[]>(Prisma.sql`
        SELECT ${HEADER_COLUMNS}
        FROM [stock_transfers] WITH (UPDLOCK, ROWLOCK)
        WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId}
      `);
      if (!header) throw new RequestError(404, 'Stock transfer not found.');
      if (header.status === 'rejected') return { header, alreadyRejected: true };
      if (header.status !== 'pending') {
        throw new RequestError(409, `Only a pending transfer can be rejected (current status: ${header.status}).`);
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE [stock_transfers]
        SET [status] = N'rejected', [decidedBy] = ${decidedBy}, [decidedAt] = SYSDATETIME(),
            [decisionNote] = ${decisionNote}, [UpdatedBy] = ${decidedBy}, [UpdatedById] = ${actorIdOf(req)}, [updatedAt] = SYSDATETIME()
        WHERE [id] = ${header.id} AND [companyId] = ${tenant.companyId} AND [status] = N'pending'
      `);

      return {
        header: {
          ...header,
          status: 'rejected',
          decidedBy,
          decidedAt: new Date(),
          decisionNote,
        } satisfies TransferHeaderRow,
        alreadyRejected: false,
      };
    });

    await auditTransfer(req, 'stock_transfer.reject', 'success', {
      transferId: result.header.id,
      transferNo: result.header.transferNo,
      alreadyRejected: result.alreadyRejected,
    });

    res.json({ ok: true, alreadyRejected: result.alreadyRejected, transfer: result.header });
  } catch (err) {
    await auditTransfer(req, 'stock_transfer.reject', 'failure', {
      transferId: req.params.id,
      reason: 'rejection_rejected',
    });
    respondWithError(res, err);
  }
});

// A pending request can be withdrawn by the branch that opened it (or by an admin) before a
// decision. Approved/rejected transfers are immutable; corrections are a new opposite transfer.
stockTransfersRouter.post('/:id/cancel', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const isAdmin = isAdminRequest(req);
    const cancelledBy = actorName(req);

    const result = await prisma.$transaction(async (tx) => {
      const [header] = await tx.$queryRaw<TransferHeaderRow[]>(Prisma.sql`
        SELECT ${HEADER_COLUMNS}
        FROM [stock_transfers] WITH (UPDLOCK, ROWLOCK)
        WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId}
      `);
      if (!header) throw new RequestError(404, 'Stock transfer not found.');
      if (!isAdmin && header.fromBranchId !== tenant.branchId) {
        throw new RequestError(403, 'Only the requesting branch or an administrator can cancel this transfer.');
      }
      if (header.status === 'cancelled') return { header, alreadyCancelled: true };
      if (header.status !== 'pending') {
        throw new RequestError(409, `Only a pending transfer can be cancelled (current status: ${header.status}).`);
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE [stock_transfers]
        SET [status] = N'cancelled', [decidedBy] = ${cancelledBy}, [decidedAt] = SYSDATETIME(),
            [UpdatedBy] = ${cancelledBy}, [UpdatedById] = ${actorIdOf(req)}, [updatedAt] = SYSDATETIME()
        WHERE [id] = ${header.id} AND [companyId] = ${tenant.companyId} AND [status] = N'pending'
      `);

      return {
        header: { ...header, status: 'cancelled', decidedBy: cancelledBy, decidedAt: new Date() } satisfies TransferHeaderRow,
        alreadyCancelled: false,
      };
    });

    await auditTransfer(req, 'stock_transfer.cancel', 'success', {
      transferId: result.header.id,
      transferNo: result.header.transferNo,
      alreadyCancelled: result.alreadyCancelled,
    });

    res.json({ ok: true, alreadyCancelled: result.alreadyCancelled, transfer: result.header });
  } catch (err) {
    await auditTransfer(req, 'stock_transfer.cancel', 'failure', {
      transferId: req.params.id,
      reason: 'cancel_rejected',
    });
    respondWithError(res, err);
  }
});
