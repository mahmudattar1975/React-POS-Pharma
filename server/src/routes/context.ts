import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { terminalBranch } from '../branch.js';
import { tenantOf } from '../tenant.js';
import { defaultBranchById, type BranchRecord } from '../branches.js';
import { fallbackBranches, saveBranchesCache } from '../branchesCache.js';
import { isAdminRequest, redactBranchForView } from '../branchesView.js';

// Everything a terminal needs to know about itself at boot. The frontend calls this once and
// caches the answer in its settings store; a failure leaves the browser's last known branch in
// place so an offline pharmacy can still sell.
export const contextRouter = Router();

contextRouter.get('/', async (req, res) => {
  const tenant = tenantOf(req);
  // Offline fallback: the last branch list this PC fetched from the database, so a branch
  // added from Settings keeps its real code/prefix when the database is unreachable.
  let branches: BranchRecord[] = fallbackBranches();
  let source: 'database' | 'fallback' = 'fallback';

  try {
    const rows = await prisma.branch.findMany({
      where: { companyId: tenant.companyId },
      orderBy: { code: 'asc' },
    });
    if (rows.length) {
      branches = rows;
      saveBranchesCache(rows);
      source = 'database';
    }
  } catch {
    // Offline / migration not applied yet - the cached (or in-code seed) copy keeps the till usable.
  }

  const branch: BranchRecord =
    branches.find((b) => b.id === terminalBranch.id) ??
    defaultBranchById(terminalBranch.id) ?? {
      id: terminalBranch.id,
      code: terminalBranch.id.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'BR',
      nameEn: terminalBranch.id,
      nameAr: terminalBranch.id,
      isActive: true,
    };

  res.json({
    branch: redactBranchForView(
      branch as unknown as Record<string, unknown>,
      isAdminRequest(req),
    ),
    companyId: tenant.companyId,
    configured: terminalBranch.configured,
    // Same rule as GET /api/branches: a cashier must not receive VAT/CR/phone of any branch.
    branches: branches.map((row) =>
      redactBranchForView(row as unknown as Record<string, unknown>, isAdminRequest(req)),
    ),
    source,
  });
});
