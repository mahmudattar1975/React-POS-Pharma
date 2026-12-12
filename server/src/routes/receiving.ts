import { Router, type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { assertBranchAcceptsWrites } from '../branchActive.js';
import { RequestError, conflict } from '../validation/common.js';
import { validateReceiving, validateReversal } from '../validation/receiving.js';
import { ensureItemId, resolveItemId } from '../items/ids.js';
import { refreshItemAverageCost, weightedAverageBatchCost } from '../items/averageCost.js';

export { weightedAverageBatchCost };
import { isCosmeticCategory } from '../items/import.js';

// Best-effort backup of a receiving event (vendor or head-office) - mirrors what
// store/catalogStore.ts's receiveStock() already did to the browser's local copy. Without this,
// the batches table only ever moved on a sale (see routes/sales.ts) and never on the "in" side of
// stock, so it would drift from real on-hand qty just as badly, only in the opposite direction.
//
// SEC-05: quantities, dates and prices are validated, every write is scoped to this terminal's
// branch, and a browser-generated event id makes retries idempotent (see ReceivingBackupEvent).
export const receivingRouter = Router();

function actorOf(req: Request): number {
  return req.auth?.cashierId ?? 0;
}

function respondWithError(res: Response, err: unknown): void {
  if (err instanceof RequestError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // A concurrent replay lost the unique-id race: the stock change is already recorded.
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    res.status(200).json({ ok: true, duplicate: true });
    return;
  }
  res.status(502).json({ error: String(err) });
}

receivingRouter.post('/', async (req, res) => {
  try {
    const input = validateReceiving(req.body);
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const outcome = await prisma.$transaction(async (tx) => {
      if (input.receivingId) {
        // findFirst (not findUnique) so a replay id owned by another company is invisible here.
        const existing = await tx.receivingBackupEvent.findFirst({
          where: { id: input.receivingId, companyId: tenant.companyId },
          select: { branchId: true, companyId: true, kind: true },
        });
        if (existing) {
          if (existing.branchId !== tenant.branchId || existing.companyId !== tenant.companyId || existing.kind !== 'receive') {
            return { status: 409, body: { error: 'Receiving event belongs to another terminal.' } } as const;
          }
          return { status: 200, body: { ok: true, duplicate: true } } as const;
        }
      }

      // The item master isn't owned by receiving - never overwrite it on a repeat receive, only
      // create it the first time this DB has ever heard of this itemId (e.g. a local seed item or
      // a first-time ERP item that was never pushed here before). dbo.items.id is a numeric row
      // number; the browser's string id is preserved in legacyId and resolved on every call.
      const itemId = await ensureItemId(tx, input.itemId, () => ({
        barcode: input.barcode ?? input.itemId,
        nameAr: input.itemNameAr,
        nameEn: input.itemNameEn,
        unit: input.unit ?? '',
        category: input.category ?? '',
        isCosmeticBarcode: isCosmeticCategory(undefined, input.category ?? ''),
        basePrice: input.basePrice,
        vatRate: input.vatRate,
        requiresBatchTracking: input.requiresBatchTracking,
        reorderLevel: input.reorderLevel,
      }));

      // Same "top up an existing batch number, else create a new row" rule catalogStore.receiveStock
      // uses locally, re-derived independently here rather than trusted from the client, since this
      // DB's own batches table may already differ from the browser's view of which batch is "new".
      const existingBatch = await tx.batch.findFirst({
        where: { companyId: tenant.companyId, branchId: tenant.branchId, itemId, batchNo: input.batchNo },
        select: { id: true, qtyOnHand: true, costPrice: true, purchasePrice: true, purchaseDiscountPercent: true, salePriceOverride: true },
      });
      if (existingBatch) {
        // Topping up the same lot at a new purchase price reprices the batch by quantity-weighted
        // average — cost always follows purchasing, never the first delivery's price. Units already
        // sold keep their own snapshot on the sale line, so history is untouched.
        const oldQty = Number(existingBatch.qtyOnHand);
        const totalQty = oldQty + input.qty;
        const weighted = (oldValue: unknown, newValue: number) =>
          totalQty > 0
            ? (oldQty * Number(oldValue ?? 0) + input.qty * newValue) / totalQty
            : newValue;
        await tx.batch.update({
          where: { id: existingBatch.id },
          data: {
            qtyOnHand: { increment: input.qty },
            costPrice: weighted(existingBatch.costPrice, input.costPrice),
            purchasePrice: weighted(existingBatch.purchasePrice, input.purchasePrice),
            purchaseDiscountPercent: weighted(existingBatch.purchaseDiscountPercent, input.purchaseDiscountPercent),
            ...(input.salePriceOverride !== undefined
              ? {
                salePriceOverride: existingBatch.salePriceOverride === null || existingBatch.salePriceOverride === undefined
                  ? input.salePriceOverride
                  : weighted(existingBatch.salePriceOverride, input.salePriceOverride),
              }
              : {}),
          },
        });
      } else {
        // ERP batch ids are deterministic per item+batchNo, so two branches can generate the same
        // id. Keep the browser's id when it is free; otherwise namespace it by branch.
        let newId = input.batchId;
        const idOwner = await tx.batch.findUnique({
          where: { id: input.batchId },
          select: { branchId: true, companyId: true },
        });
        if (idOwner && (idOwner.branchId !== tenant.branchId || idOwner.companyId !== tenant.companyId)) {
          // Preserve the existing within-company name; only a cross-company collision needs a
          // company-qualified id so another tenant's batch can never be overwritten.
          newId = idOwner.companyId !== tenant.companyId
            ? `${tenant.companyId}:${input.batchId}`
            : `${tenant.branchId}:${input.batchId}`;
        }
        await tx.batch.create({
          data: {
            id: newId,
            branchId: tenant.branchId,
            companyId: tenant.companyId,
            itemId,
            batchNo: input.batchNo,
            expiryDate: input.expiryDate ?? new Date(input.receivedDate),
            receivedDate: input.receivedDate,
            qtyOnHand: input.qty,
            purchasePrice: input.purchasePrice,
            purchaseDiscountPercent: input.purchaseDiscountPercent,
            costPrice: input.costPrice,
            salePriceOverride: input.salePriceOverride ?? null,
          },
        });
      }

      // The item card follows the weighted average across this item's batches on hand (company-wide),
      // refreshed by every purchase — batch rows keep their own invoice's actual cost.
      await refreshItemAverageCost(tx, tenant.companyId, itemId);

      if (input.receivingId) {
        await tx.receivingBackupEvent.create({
          data: {
            id: input.receivingId,
            kind: 'receive',
            branchId: tenant.branchId,
            companyId: tenant.companyId,
            itemId,
            batchNo: input.batchNo,
            qty: input.qty,
            cashierId: actorOf(req),
          },
        });
      }
      return { status: 201, body: { ok: true } } as const;
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    respondWithError(res, err);
  }
});

// Reverses the quantity a deleted/modified purchase invoice had received. The browser has already
// checked that the stock is still on hand (catalogStore.reversePurchaseInvoice); this mirrors the
// decrement onto this branch's SQL batches with the same guard and an idempotency key, so a replay
// cannot take the same delivery off the shelf twice.
receivingRouter.post('/reverse', async (req, res) => {
  try {
    const input = validateReversal(req.body);
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const outcome = await prisma.$transaction(async (tx) => {
      if (input.reversalId) {
        const existing = await tx.receivingBackupEvent.findFirst({
          where: { id: input.reversalId, companyId: tenant.companyId },
          select: { branchId: true, companyId: true, kind: true },
        });
        if (existing) {
          if (existing.branchId !== tenant.branchId || existing.companyId !== tenant.companyId || existing.kind !== 'reverse') {
            return { status: 409, body: { error: 'Reversal belongs to another terminal.' } } as const;
          }
          return { status: 200, body: { ok: true, duplicate: true } } as const;
        }
      }

      // The reversal only has a string item id; resolve it to the numeric row number. Unknown
      // items have no SQL stock to reverse, so there is nothing to write or remember here.
      const itemId = await resolveItemId(tx, input.itemId);
      const batch = itemId === undefined ? null : await tx.batch.findFirst({
        where: { companyId: tenant.companyId, branchId: tenant.branchId, itemId, batchNo: input.batchNo },
        select: { id: true },
      });
      if (batch) {
        // Conditional decrement: never push a branch's shelf balance below zero.
        const updated = await tx.batch.updateMany({
          where: { id: batch.id, qtyOnHand: { gte: input.qty } },
          data: { qtyOnHand: { decrement: input.qty } },
        });
        if (updated.count !== 1) throw conflict('Insufficient stock to reverse this delivery.');
        // Removing that delivery changes the on-hand mix, so the item card's average is refreshed too.
        if (itemId !== undefined) await refreshItemAverageCost(tx, tenant.companyId, itemId);
      }

      if (input.reversalId && itemId !== undefined) {
        await tx.receivingBackupEvent.create({
          data: {
            id: input.reversalId,
            kind: 'reverse',
            branchId: tenant.branchId,
            companyId: tenant.companyId,
            itemId,
            batchNo: input.batchNo,
            qty: input.qty,
            cashierId: actorOf(req),
          },
        });
      }
      return { status: 200, body: { ok: true } } as const;
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    respondWithError(res, err);
  }
});
