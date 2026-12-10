import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { normalizeBranchCode, type BranchRecord } from '../branches.js';
import { fallbackBranches, saveBranchesCache } from '../branchesCache.js';
import { securityAudit, type AuditOutcome } from '../audit.js';
import { isAdminRequest, redactBranchForView } from '../branchesView.js';

/** Refresh the on-disk offline branch list after any successful database read/write. */
async function refreshBranchesCache(companyId: string): Promise<void> {
  try {
    const rows = await prisma.branch.findMany({ where: { companyId }, orderBy: { code: 'asc' } });
    if (rows.length) saveBranchesCache(rows);
  } catch {
    // The cache is a fallback aid only; a failed refresh never fails the request.
  }
}

// The shared branch master, edited from Settings > Branches. There is deliberately no DELETE:
// documents carry the branch code forever, so a retired branch is deactivated instead.
export const branchesRouter = Router();

// Phase 4.4 (Governance §14): a cashier needs the branch list to know where stock/documents are,
// but not the commercial registrations or phone numbers. Redaction lives in branchesView.ts and is
// shared with /api/context.

// A branch code is part of every document number and of historical evidence. It may only change
// while NOTHING references the branch - including purchase mirrors, batches/receiving events and
// the document counter (a reserved block would otherwise mix two prefixes). Phase 4.4 broadened
// the original sale/return-only check after the purchase mirror landed in Phase 3.
interface CountModel {
  count(args: { where: Record<string, unknown> }): Promise<number>;
}

export interface BranchUsageDb {
  sale: CountModel;
  returnRecord: CountModel;
  purchaseInvoiceMirror: CountModel;
  batch: CountModel;
  receivingBackupEvent: CountModel;
  documentCounter: CountModel;
}

export interface BranchUsage {
  sales: number;
  returns: number;
  purchases: number;
  batches: number;
  receivingEvents: number;
  documentCounters: number;
  total: number;
}

export async function branchDocumentUsage(
  db: BranchUsageDb,
  companyId: string,
  branchId: string,
): Promise<BranchUsage> {
  const where = { companyId, branchId };
  const [sales, returns, purchases, batches, receivingEvents, documentCounters] = await Promise.all([
    db.sale.count({ where }),
    db.returnRecord.count({ where }),
    db.purchaseInvoiceMirror.count({ where }),
    db.batch.count({ where }),
    db.receivingBackupEvent.count({ where }),
    db.documentCounter.count({ where }),
  ]);
  return {
    sales,
    returns,
    purchases,
    batches,
    receivingEvents,
    documentCounters,
    total: sales + returns + purchases + batches + receivingEvents + documentCounters,
  };
}

// Branch edits are security-relevant configuration. Keep the audit append inside the request but
// never turn a successful database write into a 500 because the audit volume is unavailable; the
// failure is logged loudly so it can be alerted on.
async function auditBranch(
  req: Parameters<typeof securityAudit>[0],
  action: string,
  outcome: AuditOutcome,
  detail: Record<string, string | number | boolean | null | undefined>,
): Promise<void> {
  try {
    await securityAudit(req, action, outcome, detail);
  } catch (err) {
    console.error(`[branches] failed to audit ${action} (${outcome}):`, err);
  }
}

const digits = (v: unknown) => (typeof v === 'string' ? v.replace(/\D/g, '') : '');

function text(v: unknown, max = 200): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function validate(body: Record<string, unknown>, isCreate: boolean) {
  const code = normalizeBranchCode(String(body.code ?? ''));
  const nameEn = text(body.nameEn);
  const nameAr = text(body.nameAr);
  if (!nameEn || !nameAr) throw new Error('Both English and Arabic branch names are required.');

  const vatNumber = digits(body.vatNumber);
  if (vatNumber && vatNumber.length !== 15) throw new Error('VAT number must be exactly 15 digits.');
  const glnNo = digits(body.glnNo);
  if (glnNo && glnNo.length !== 13) throw new Error('GLN must be exactly 13 digits.');

  const id = isCreate ? text(body.id) ?? `br-${code.toLowerCase()}` : undefined;
  return {
    id,
    code,
    nameEn,
    nameAr,
    address: text(body.address),
    phone: text(body.phone, 50),
    vatNumber: vatNumber || null,
    crNumber: text(body.crNumber, 50),
    glnNo: glnNo || null,
    costCenterId: text(body.costCenterId),
    isActive: body.isActive !== false,
  };
}

branchesRouter.get('/', async (req, res) => {
  const isAdmin = isAdminRequest(req);
  try {
    const tenant = tenantOf(req);
    const rows = await prisma.branch.findMany({
      where: { companyId: tenant.companyId },
      orderBy: { code: 'asc' },
    });
    saveBranchesCache(rows);
    res.json({
      branches: rows.map((row) => redactBranchForView(row as unknown as Record<string, unknown>, isAdmin)),
      source: 'database',
    });
  } catch (err) {
    // Offline / DB not migrated yet: the till and Settings work from the last known database
    // list cached on this PC (falling back to the in-code seed before the first fetch).
    res.json({
      branches: fallbackBranches().map((row) => redactBranchForView(row as unknown as Record<string, unknown>, isAdmin)),
      source: 'fallback',
      error: String(err),
    });
  }
});

branchesRouter.post('/', requirePermission('settings.branches.edit'), async (req, res) => {
  try {
    const value = validate(req.body as Record<string, unknown>, true);
    const tenant = tenantOf(req);
    const duplicate = await prisma.branch.findFirst({
      where: { companyId: tenant.companyId, OR: [{ id: value.id }, { code: value.code }] },
      select: { id: true, code: true },
    });
    if (duplicate) {
      await auditBranch(req, 'branch.create', 'denied', {
        reason: 'duplicate_id_or_code',
        code: value.code,
      });
      res.status(409).json({ error: `A branch with this ID or code already exists (${duplicate.code}).` });
      return;
    }
    const created = await prisma.branch.create({
      data: { ...value, id: value.id!, companyId: tenant.companyId },
    });
    await refreshBranchesCache(tenant.companyId);
    await auditBranch(req, 'branch.create', 'success', {
      branchId: created.id,
      code: created.code,
    });
    res.status(201).json(created);
  } catch (err) {
    await auditBranch(req, 'branch.create', 'failure', { reason: 'validation_or_write_failed' });
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

branchesRouter.patch('/:id', requirePermission('settings.branches.edit'), async (req, res) => {
  try {
    const tenant = tenantOf(req);
    // findFirst keeps another company's branch invisible even when its id is known.
    const existing = await prisma.branch.findFirst({
      where: { id: req.params.id, companyId: tenant.companyId },
    });
    if (!existing) {
      await auditBranch(req, 'branch.update', 'denied', {
        branchId: req.params.id,
        reason: 'not_found_or_foreign_company',
      });
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }
    const value = validate(req.body as Record<string, unknown>, false);
    if (value.code !== existing.code) {
      // Rewriting a code would silently re-label historical invoice numbers, which are evidence.
      // Phase 4.4: check every document/inventory reference, not just sales and returns.
      const usage = await branchDocumentUsage(prisma, tenant.companyId, existing.id);
      if (usage.total > 0) {
        await auditBranch(req, 'branch.update', 'denied', {
          branchId: existing.id,
          code: existing.code,
          reason: 'code_in_use',
          usage: usage.total,
        });
        res.status(409).json({
          error: 'Code cannot change: documents, inventory or reserved numbers already exist for this branch. Add a new branch instead.',
        });
        return;
      }
    }
    const changed = (Object.keys(value) as Array<keyof typeof value>).filter(
      (key) => key !== 'id' && value[key] !== (existing as unknown as Record<string, unknown>)[key as string],
    );
    const updated = await prisma.branch.update({ where: { id: existing.id }, data: value });
    await refreshBranchesCache(tenant.companyId);
    await auditBranch(req, 'branch.update', 'success', {
      branchId: updated.id,
      code: updated.code,
      // Field NAMES only: VAT/CR/phone values must never enter the audit file.
      changed: changed.join(',') || 'none',
      active: updated.isActive,
    });
    res.json(updated);
  } catch (err) {
    await auditBranch(req, 'branch.update', 'failure', { reason: 'validation_or_write_failed' });
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Kept as a named export so a future head-office report can reuse the normalised shape.
export type { BranchRecord };
