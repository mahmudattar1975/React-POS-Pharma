import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { assertBranchAcceptsWrites } from '../branchActive.js';
import { requirePermission } from '../auth/middleware.js';
import { securityAudit, type AuditOutcome } from '../audit.js';
import { RequestError, oneOf, round2 } from '../validation/common.js';
import { itemIdToDecimal, resolveItemId } from '../items/ids.js';
import {
  assertSourceAllowsItems, canTransition, computeDeliveryFee, computeLineTotals,
  DELIVERY_STATUSES, validateCourierInput, validateCourierPatch, validateCreateDeliveryOrder,
  validateDeliveryOrderPatch, validateDeliverySettings, type DeliverySettingsInput,
} from '../delivery/validation.js';

// Delivery Phase 1 infrastructure: branch delivery settings, couriers and the order ledger.
//
// Ownership: orders are BRANCH-LOCAL operational data (unlike catalogue masters and the
// stock-transfer ledger, nobody else's branch needs them), so every endpoint is scoped to
// the verified tenant branch - including admins, who manage their own branch's queue here.
// Business choices (fee mode/amounts, payment modes, courier kind default) live in
// dbo.delivery_settings and are edited from the Settings screen; statutory rules (status
// machine, aggregator controlled-drug ban, fee VAT) live in delivery/validation.ts.
//
// The order is created locally-first by the browser (offline queue like sales); this router
// is the SQL mirror + numbering authority. The fee is computed HERE from the settings
// snapshot at creation and frozen onto the order row.
export const deliveryRouter = Router();

const HEADER_COLUMNS = Prisma.sql`
  [id], [orderNo], [companyId], [branchId], [source], [platformName], [platformOrderNo],
  [platformCommission], [customerName], [customerPhone], [customerAddress], [notes],
  [status], [paymentMode], [paymentStatus], [distanceKm], [subtotalExclVat], [vatAmount],
  [deliveryFee], [totalInclVat], [courierId], [saleId], [wasfatyRefNo], [requestedBy],
  [requestedAt]
`;

interface SettingsRow {
  enabled: boolean;
  defaultCourierKind: string;
  feeMode: string;
  baseFee: Prisma.Decimal | number;
  perKmRate: Prisma.Decimal | number;
  maxFee: Prisma.Decimal | number | null;
  freeAboveAmount: Prisma.Decimal | number | null;
  codEnabled: boolean;
  prepaidEnabled: boolean;
}

const DEFAULT_SETTINGS: DeliverySettingsInput = {
  enabled: false,
  defaultCourierKind: 'employee',
  feeMode: 'flat',
  baseFee: 0,
  perKmRate: 0,
  maxFee: null,
  freeAboveAmount: null,
  codEnabled: true,
  prepaidEnabled: false,
};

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
      res.status(409).json({ error: 'This delivery document already exists.' });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ error: 'Delivery order not found.' });
      return;
    }
  }
  console.error('[delivery]', err);
  res.status(502).json({ error: 'Could not complete the delivery request right now.' });
}

async function auditDelivery(
  req: Request,
  action: string,
  outcome: AuditOutcome,
  detail: Record<string, string | number | boolean | null | undefined>,
): Promise<void> {
  try {
    await securityAudit(req, action, outcome, detail);
  } catch (err) {
    console.error(`[delivery] failed to audit ${action} (${outcome}):`, err);
  }
}

async function loadSettings(companyId: string, branchId: string): Promise<DeliverySettingsInput> {
  const rows = await prisma.$queryRaw<SettingsRow[]>(Prisma.sql`
    SELECT [enabled], [defaultCourierKind], [feeMode], [baseFee], [perKmRate], [maxFee],
           [freeAboveAmount], [codEnabled], [prepaidEnabled]
    FROM [delivery_settings]
    WHERE [companyId] = ${companyId} AND [branchId] = ${branchId}
  `);
  const row = rows[0];
  if (!row) return { ...DEFAULT_SETTINGS };
  const num = (v: Prisma.Decimal | number | null) => (v === null ? null : Number(v));
  return {
    enabled: row.enabled,
    defaultCourierKind: row.defaultCourierKind,
    feeMode: row.feeMode,
    baseFee: Number(row.baseFee),
    perKmRate: Number(row.perKmRate),
    maxFee: num(row.maxFee),
    freeAboveAmount: num(row.freeAboveAmount),
    codEnabled: row.codEnabled,
    prepaidEnabled: row.prepaidEnabled,
  };
}

// --- Branch delivery settings (business config, admin-edited) ------------------------------

deliveryRouter.get('/settings', async (req, res) => {
  try {
    const tenant = tenantOf(req);
    res.json({ settings: await loadSettings(tenant.companyId, tenant.branchId) });
  } catch (err) {
    respondWithError(res, err);
  }
});

deliveryRouter.put('/settings', requirePermission('delivery.settings.edit'), async (req, res) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const input = validateDeliverySettings(req.body);
    await prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRaw<Array<{ branchId: string }>>(Prisma.sql`
        SELECT [branchId] FROM [delivery_settings]
        WHERE [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId}
      `);
      if (existing.length) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE [delivery_settings] SET
            [enabled] = ${input.enabled}, [defaultCourierKind] = ${input.defaultCourierKind},
            [feeMode] = ${input.feeMode}, [baseFee] = ${input.baseFee}, [perKmRate] = ${input.perKmRate},
            [maxFee] = ${input.maxFee}, [freeAboveAmount] = ${input.freeAboveAmount},
            [codEnabled] = ${input.codEnabled}, [prepaidEnabled] = ${input.prepaidEnabled},
            [UpdatedBy] = ${actorName(req)}, [UpdatedById] = ${actorIdOf(req)}, [updatedAt] = SYSDATETIME()
          WHERE [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId}
        `);
      } else {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO [delivery_settings]
            ([companyId], [branchId], [enabled], [defaultCourierKind], [feeMode], [baseFee],
             [perKmRate], [maxFee], [freeAboveAmount], [codEnabled], [prepaidEnabled], [updatedAt],
             [CreatedBy], [CreatedById])
          VALUES
            (${tenant.companyId}, ${tenant.branchId}, ${input.enabled}, ${input.defaultCourierKind},
             ${input.feeMode}, ${input.baseFee}, ${input.perKmRate}, ${input.maxFee},
             ${input.freeAboveAmount}, ${input.codEnabled}, ${input.prepaidEnabled}, SYSDATETIME(),
             ${actorName(req)}, ${actorIdOf(req)})
        `);
      }
    });
    await auditDelivery(req, 'delivery.settings_update', 'success', { branchId: tenant.branchId, enabled: input.enabled });
    res.json({ settings: await loadSettings(tenant.companyId, tenant.branchId) });
  } catch (err) {
    await auditDelivery(req, 'delivery.settings_update', 'failure', { reason: 'request_rejected' });
    respondWithError(res, err);
  }
});

// --- Couriers (branch staff/external drivers) ----------------------------------------------

deliveryRouter.get('/couriers', async (req, res) => {
  try {
    const tenant = tenantOf(req);
    const rows = await prisma.$queryRaw`
      SELECT [id], [companyId], [branchId], [name], [phone], [kind], [vehicle], [isActive]
      FROM [couriers]
      WHERE [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId} AND [isActive] = 1
      ORDER BY [name] ASC
    `;
    res.json({ couriers: rows });
  } catch (err) {
    respondWithError(res, err);
  }
});

deliveryRouter.post('/couriers', requirePermission('delivery.couriers.manage'), async (req, res) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const input = validateCourierInput(req.body);
    const id = randomUUID();
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO [couriers] ([id], [companyId], [branchId], [name], [phone], [kind], [vehicle], [isActive], [CreatedBy], [CreatedById])
      VALUES (${id}, ${tenant.companyId}, ${tenant.branchId}, ${input.name}, ${input.phone}, ${input.kind}, ${input.vehicle}, 1, ${actorName(req)}, ${actorIdOf(req)})
    `);
    await auditDelivery(req, 'delivery.courier_create', 'success', { courierId: id, kind: input.kind });
    res.status(201).json({ courier: { id, ...input, isActive: true } });
  } catch (err) {
    await auditDelivery(req, 'delivery.courier_create', 'failure', { reason: 'request_rejected' });
    respondWithError(res, err);
  }
});

deliveryRouter.patch('/couriers/:id', requirePermission('delivery.couriers.manage'), async (req, res) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const patch = validateCourierPatch(req.body);
    const [existing] = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT [id] FROM [couriers]
      WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId}
    `);
    if (!existing) {
      res.status(404).json({ error: 'Courier not found in this branch.' });
      return;
    }
    const sets: Prisma.Sql[] = [];
    if (patch.name !== undefined) sets.push(Prisma.sql`[name] = ${patch.name}`);
    if (patch.phone !== undefined) sets.push(Prisma.sql`[phone] = ${patch.phone}`);
    if (patch.kind !== undefined) sets.push(Prisma.sql`[kind] = ${patch.kind}`);
    if (patch.vehicle !== undefined) sets.push(Prisma.sql`[vehicle] = ${patch.vehicle}`);
    if (patch.isActive !== undefined) sets.push(Prisma.sql`[isActive] = ${patch.isActive}`);
    if (sets.length) {
      sets.push(Prisma.sql`[UpdatedBy] = ${actorName(req)}, [UpdatedById] = ${actorIdOf(req)}`);
      sets.push(Prisma.sql`[updatedAt] = SYSDATETIME()`);
      await prisma.$executeRaw(Prisma.sql`
        UPDATE [couriers] SET ${Prisma.join(sets, ', ')}
        WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId}
      `);
    }
    await auditDelivery(req, 'delivery.courier_update', 'success', { courierId: req.params.id });
    res.json({ ok: true });
  } catch (err) {
    await auditDelivery(req, 'delivery.courier_update', 'failure', { reason: 'request_rejected' });
    respondWithError(res, err);
  }
});

// --- Orders -------------------------------------------------------------------------------

deliveryRouter.get('/orders', async (req, res) => {
  try {
    const tenant = tenantOf(req);
    const status = oneOf(
      typeof req.query.status === 'string' ? req.query.status : 'all',
      'status',
      ['all', ...DELIVERY_STATUSES],
    );
    const rows = await prisma.$queryRaw(Prisma.sql`
      SELECT t.[id] AS [id], t.[orderNo] AS [orderNo], t.[source] AS [source],
             t.[platformName] AS [platformName], t.[platformOrderNo] AS [platformOrderNo],
             t.[customerName] AS [customerName], t.[customerPhone] AS [customerPhone],
             t.[status] AS [status], t.[paymentMode] AS [paymentMode],
             t.[paymentStatus] AS [paymentStatus], t.[totalInclVat] AS [totalInclVat],
             t.[courierId] AS [courierId], t.[requestedAt] AS [requestedAt],
             (SELECT COUNT(*) FROM [delivery_order_lines] l WHERE l.[orderId] = t.[id]) AS [lineCount],
             (SELECT COALESCE(SUM(l.[qty]), 0) FROM [delivery_order_lines] l WHERE l.[orderId] = t.[id]) AS [totalQty]
      FROM [delivery_orders] t
      WHERE t.[companyId] = ${tenant.companyId} AND t.[branchId] = ${tenant.branchId}
        ${status === 'all' ? Prisma.empty : Prisma.sql` AND t.[status] = ${status}`}
      ORDER BY t.[requestedAt] DESC
      OFFSET 0 ROWS FETCH NEXT 100 ROWS ONLY
    `);
    res.json({ orders: rows });
  } catch (err) {
    respondWithError(res, err);
  }
});

deliveryRouter.get('/orders/:id', async (req, res) => {
  try {
    const tenant = tenantOf(req);
    const [header] = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT ${HEADER_COLUMNS} FROM [delivery_orders]
      WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId}
    `);
    if (!header) {
      res.status(404).json({ error: 'Delivery order not found in this branch.' });
      return;
    }
    const lines = await prisma.$queryRaw(Prisma.sql`
      SELECT [id], [orderId], [lineNo], [itemId], [itemRowId], [itemNameEn], [itemNameAr],
             [qty], [unitPrice], [vatRate], [batchNo]
      FROM [delivery_order_lines] WHERE [orderId] = ${req.params.id} ORDER BY [lineNo] ASC
    `);
    res.json({ order: { ...header, lines } });
  } catch (err) {
    respondWithError(res, err);
  }
});

deliveryRouter.post('/orders', async (req, res) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const input = validateCreateDeliveryOrder(req.body);
    const settings = await loadSettings(tenant.companyId, tenant.branchId);
    if (!settings.enabled) {
      res.status(409).json({ error: 'Delivery is disabled for this branch.' });
      return;
    }
    if (input.paymentMode === 'cod' && !settings.codEnabled) {
      res.status(400).json({ error: 'Cash-on-delivery is disabled for this branch.' });
      return;
    }
    if (input.paymentMode === 'prepaid' && !settings.prepaidEnabled) {
      res.status(400).json({ error: 'Prepaid payment is not enabled for this branch yet.' });
      return;
    }

    // Resolve every browser item id once and apply the channel rules against SQL flags:
    // controlled/narcotic items never travel through a platform order, and temperature-
    // sensitive items come back as warnings so the packer uses a cooled bag.
    const itemRowIds: number[] = [];
    const resolvedLines: Array<{ itemRowId: number }> = [];
    for (const line of input.lines) {
      const itemRowId = await resolveItemId(prisma, line.itemId);
      if (itemRowId === undefined) {
        res.status(400).json({ error: `Item ${line.itemId} does not exist in the item master.` });
        return;
      }
      itemRowIds.push(itemRowId);
      resolvedLines.push({ itemRowId });
    }
    const items = await prisma.item.findMany({
      where: { id: { in: [...new Set(itemRowIds)].map((id) => itemIdToDecimal(id)) } },
      select: { id: true, nameEn: true, isControlledDrug: true, isNarcotic: true, isTemperatureSensitive: true },
    });
    assertSourceAllowsItems(
      input.source,
      items.filter((i) => i.isControlledDrug || i.isNarcotic).map((i) => i.nameEn),
    );
    const warnings = items.filter((i) => i.isTemperatureSensitive).map((i) => `${i.nameEn} needs a cooled bag`);

    const totals = computeLineTotals(input.lines);
    const fee = computeDeliveryFee(settings, totals.subtotalExclVat, input.distanceKm);
    const totalInclVat = round2(totals.subtotalExclVat + totals.vatAmount + fee.feeExclVat + fee.feeVatAmount);
    const requestedBy = actorName(req);

    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRaw<Array<{ id: string; orderNo: string; branchId: string }>>(Prisma.sql`
        SELECT TOP (1) [id], [orderNo], [branchId] FROM [delivery_orders]
        WHERE [id] = ${input.id} AND [companyId] = ${tenant.companyId}
      `);
      if (existing.length) {
        if (existing[0].branchId !== tenant.branchId) {
          throw new RequestError(409, 'This order id already belongs to another branch.');
        }
        return { duplicate: true, orderId: existing[0].id, orderNo: existing[0].orderNo };
      }

      const source = await tx.branch.findFirst({
        where: { id: tenant.branchId, companyId: tenant.companyId },
        select: { code: true },
      });
      const prefix = branchPrefix(source?.code ?? tenant.branchId);
      const sequence = await tx.$queryRaw<Array<{ value: number }>>(Prisma.sql`
        SELECT NEXT VALUE FOR [dbo].[delivery_order_no_seq] AS [value]
      `);
      const orderNo = `${prefix}-DLV-${String(Number(sequence[0].value)).padStart(6, '0')}`;

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO [delivery_orders]
          ([id], [orderNo], [companyId], [branchId], [source], [platformName], [platformOrderNo],
           [platformCommission], [customerName], [customerPhone], [customerAddress], [notes],
           [status], [paymentMode], [paymentStatus], [distanceKm], [subtotalExclVat], [vatAmount],
           [deliveryFee], [totalInclVat], [courierId], [saleId], [wasfatyRefNo], [requestedBy], [requestedAt],
           [CreatedBy], [CreatedById])
        VALUES
          (${input.id}, ${orderNo}, ${tenant.companyId}, ${tenant.branchId}, ${input.source},
           ${input.platformName}, ${input.platformOrderNo}, ${input.platformCommission},
           ${input.customerName}, ${input.customerPhone}, ${input.customerAddress}, ${input.notes},
           N'new', ${input.paymentMode}, N'unpaid', ${input.distanceKm}, ${totals.subtotalExclVat},
           ${totals.vatAmount}, ${fee.feeExclVat}, ${totalInclVat}, NULL, NULL, ${input.wasfatyRefNo},
           ${requestedBy}, SYSDATETIME(), ${requestedBy}, ${actorIdOf(req)})
      `);
      for (const [index, line] of input.lines.entries()) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO [delivery_order_lines]
            ([id], [orderId], [lineNo], [itemId], [itemRowId], [itemNameEn], [itemNameAr], [qty], [unitPrice], [vatRate], [batchNo], [CreatedBy], [CreatedById])
          VALUES
            (${randomUUID()}, ${input.id}, ${index + 1}, ${line.itemId}, ${resolvedLines[index].itemRowId},
             ${line.itemNameEn}, ${line.itemNameAr}, ${line.qty}, ${line.unitPrice}, ${line.vatRate}, ${line.batchNo},
             ${requestedBy}, ${actorIdOf(req)})
        `);
      }
      return { duplicate: false, orderId: input.id, orderNo };
    });

    await auditDelivery(req, 'delivery.order_create', 'success', {
      orderId: outcome.orderId, orderNo: outcome.orderNo, source: input.source, duplicate: outcome.duplicate,
    });
    res.status(outcome.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: outcome.duplicate,
      order: { id: outcome.orderId, orderNo: outcome.orderNo, status: 'new', totalInclVat },
      warnings,
    });
  } catch (err) {
    await auditDelivery(req, 'delivery.order_create', 'failure', { reason: 'request_rejected' });
    respondWithError(res, err);
  }
});

deliveryRouter.patch('/orders/:id', async (req, res) => {
  try {
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const patch = validateDeliveryOrderPatch(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const [header] = await tx.$queryRaw<Array<{ id: string; status: string; courierId: string | null }>>(Prisma.sql`
        SELECT [id], [status], [courierId] FROM [delivery_orders] WITH (UPDLOCK, ROWLOCK)
        WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId}
      `);
      if (!header) return null;

      if (patch.status && patch.status !== header.status && !canTransition(header.status, patch.status)) {
        throw new RequestError(409, `Order cannot move from ${header.status} to ${patch.status}.`);
      }
      if (patch.courierId) {
        const [courier] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT [id] FROM [couriers]
          WHERE [id] = ${patch.courierId} AND [companyId] = ${tenant.companyId}
            AND [branchId] = ${tenant.branchId} AND [isActive] = 1
        `);
        if (!courier) throw new RequestError(400, 'Courier not found or inactive in this branch.');
      }
      if (patch.saleId) {
        const sale = await tx.sale.findFirst({
          where: { id: patch.saleId, companyId: tenant.companyId, branchId: tenant.branchId },
          select: { id: true },
        });
        if (!sale) throw new RequestError(400, 'Linked sale was not found in this branch.');
      }

      const sets: Prisma.Sql[] = [Prisma.sql`[UpdatedBy] = ${actorName(req)}, [UpdatedById] = ${actorIdOf(req)}, [updatedAt] = SYSDATETIME()`];
      if (patch.status) sets.push(Prisma.sql`[status] = ${patch.status}`);
      if (patch.courierId !== undefined) sets.push(Prisma.sql`[courierId] = ${patch.courierId}`);
      if (patch.saleId !== undefined) sets.push(Prisma.sql`[saleId] = ${patch.saleId}`);
      if (patch.paymentStatus) sets.push(Prisma.sql`[paymentStatus] = ${patch.paymentStatus}`);
      await tx.$executeRaw(Prisma.sql`
        UPDATE [delivery_orders] SET ${Prisma.join(sets, ', ')}
        WHERE [id] = ${req.params.id} AND [companyId] = ${tenant.companyId} AND [branchId] = ${tenant.branchId}
      `);
      return { ...header, ...patch };
    });

    if (!result) {
      res.status(404).json({ error: 'Delivery order not found in this branch.' });
      return;
    }
    await auditDelivery(req, 'delivery.order_update', 'success', {
      orderId: req.params.id, ...(patch.status ? { status: patch.status } : {}),
    });
    res.json({ ok: true, order: result });
  } catch (err) {
    await auditDelivery(req, 'delivery.order_update', 'failure', { reason: 'request_rejected' });
    respondWithError(res, err);
  }
});
