import { Router, type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { assertBranchAcceptsWrites } from '../branchActive.js';
import { RequestError } from '../validation/common.js';
import { validatePurchaseInput, type PurchaseInput } from '../validation/purchases.js';
import { ensureItemId } from '../items/ids.js';
import { itemIdToDecimal } from '../items/ids.js';

// Purchase-invoice SQL mirror (Phase 3). This records the DOCUMENT (header + lines) centrally so
// head office can see each branch's purchases/payables; it deliberately does not move stock —
// receiving backups already mirrored the batch quantities when the document was posted locally,
// and moving them again here would double-count the delivery.
//
// The browser stays the primary record: a failed mirror is queued and retried (pendingSyncStore),
// never blocks or reverses the local posting. Branch/company always come from the verified
// tenant, never from the payload.
export const purchasesRouter = Router();

function respondWithError(res: Response, err: unknown): void {
  if (err instanceof RequestError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // Unique conflict on invoiceNo/id from a concurrent retry race: one of the two posts won.
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    res.status(409).json({ error: 'This purchase document has already been recorded.' });
    return;
  }
  res.status(502).json({ error: String(err) });
}

function headerData(input: PurchaseInput) {
  return {
    vendorId: input.vendorId ?? null,
    vendorNo: input.vendorNo ?? null,
    vendorNameEn: input.vendorNameEn,
    vendorNameAr: input.vendorNameAr,
    vendorInvoiceNo: input.vendorInvoiceNo,
    partyType: input.partyType ?? null,
    isReturn: input.isReturn,
    originalInvoiceNo: input.originalInvoiceNo ?? null,
    date: input.date,
    receivedAt: input.receivedAt ?? null,
    receivedBy: input.receivedBy ?? null,
    costCenterId: input.costCenterId ?? null,
    notes: input.notes ?? null,
    subtotalExclVat: input.subtotalExclVat,
    totalDiscount: input.totalDiscount,
    totalBonusValue: input.totalBonusValue,
    netExclVat: input.netExclVat,
    totalVatAmount: input.totalVatAmount,
    totalInclVat: input.totalInclVat,
  };
}

// POST /api/purchases — upsert by document id/invoiceNo (create on first post, replace lines on
// edit/retry). Idempotent: replaying the same backup never duplicates the document or its lines.
purchasesRouter.post('/', async (req: Request, res: Response) => {
  try {
    const input = validatePurchaseInput(req.body);
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);

    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.purchaseInvoiceMirror.findFirst({
        where: { companyId: tenant.companyId, OR: [{ id: input.id }, { invoiceNo: input.invoiceNo }] },
        select: { id: true, invoiceNo: true, branchId: true, companyId: true },
      });
      if (existing && (existing.branchId !== tenant.branchId || existing.companyId !== tenant.companyId || existing.invoiceNo !== input.invoiceNo)) {
        return { status: 409, body: { error: 'Document id or invoice number belongs to another purchase.' } } as const;
      }

      // Resolve every distinct browser item id to its numeric master row once (creating the row
      // on first sight, exactly like the sales mirror), so purchase lines point at dbo.items.
      const numericItemIds = new Map<string, number>();
      for (const browserId of [...new Set(input.lines.map((line) => line.itemId))]) {
        numericItemIds.set(browserId, await ensureItemId(tx, browserId, () => {
          const line = input.lines.find((candidate) => candidate.itemId === browserId)!;
          return {
            barcode: `purchase-${browserId}`.slice(0, 50),
            nameAr: line.itemNameAr || 'None',
            nameEn: line.itemNameEn,
            unit: '',
            category: '',
            basePrice: line.unitPurchasePrice,
            vatRate: line.netExclVat > 0 ? Math.round((line.vatAmount / line.netExclVat) * 10000) / 10000 : 0,
            requiresBatchTracking: false,
            reorderLevel: 0,
          };
        }));
      }
      const lineRows = input.lines.map((line) => ({
        lineIdText: line.id,
        itemId: itemIdToDecimal(numericItemIds.get(line.itemId)!),
        itemIdText: line.itemId,
        itemNameEn: line.itemNameEn,
        itemNameAr: line.itemNameAr,
        batchNo: line.batchNo ?? null,
        expiryDate: line.expiryDate ?? null,
        qty: line.qty,
        bonusQty: line.bonusQty,
        totalQty: line.totalQty,
        unitPurchasePrice: line.unitPurchasePrice,
        purchaseDiscountPercent: line.purchaseDiscountPercent,
        unitCostPrice: line.unitCostPrice,
        netExclVat: line.netExclVat,
        vatAmount: line.vatAmount,
        totalInclVat: line.totalInclVat,
      }));

      if (existing) {
        await tx.purchaseInvoiceMirror.update({
          where: { id: existing.id },
          data: headerData(input),
        });
        await tx.purchaseLineMirror.deleteMany({ where: { purchaseInvoiceId: existing.id } });
        await tx.purchaseLineMirror.createMany({ data: lineRows.map((row) => ({ ...row, purchaseInvoiceId: existing.id })) });
        return { status: 200, body: { ok: true, updated: true } } as const;
      }

      await tx.purchaseInvoiceMirror.create({
        data: {
          id: input.id,
          invoiceNo: input.invoiceNo,
          branchId: tenant.branchId,
          companyId: tenant.companyId,
          ...headerData(input),
          lines: { create: lineRows },
        },
      });
      return { status: 201, body: { ok: true } } as const;
    });

    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    respondWithError(res, err);
  }
});

// DELETE /api/purchases/:id — mirror of a locally deleted purchase document. Stock reversal is
// the local store's job (already done via the receiving backup before this call); here we only
// remove the central document copy. Deleting an absent id is a successful no-op (retry-safe).
purchasesRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const existing = await prisma.purchaseInvoiceMirror.findFirst({
      where: { id: req.params.id, companyId: tenant.companyId },
      select: { id: true, branchId: true, companyId: true },
    });
    if (!existing) {
      res.json({ ok: true, absent: true });
      return;
    }
    if (existing.branchId !== tenant.branchId || existing.companyId !== tenant.companyId) {
      res.status(409).json({ error: 'Purchase document belongs to another branch.' });
      return;
    }
    await prisma.purchaseInvoiceMirror.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  } catch (err) {
    respondWithError(res, err);
  }
});
