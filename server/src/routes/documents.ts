import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { assertBranchAcceptsWrites } from '../branchActive.js';
import { fallbackBranches } from '../branchesCache.js';
import { allocateDocumentNumbers, DOCUMENT_KINDS, MAX_ALLOCATION, type DocumentKind } from '../documents/numbering.js';
import { RequestError, integer, object, oneOf } from '../validation/common.js';

export const documentsRouter = Router();

// POST /api/documents/allocate {kind, count} -> reserve a contiguous number range for this
// terminal's branch (docs/branch-numbering-design.md). The tenant (company+branch) always comes
// from the verified token/terminal config, never from the body.
documentsRouter.post('/allocate', async (req, res) => {
  try {
    const body = object(req.body);
    const kind = oneOf(body.kind, 'kind', DOCUMENT_KINDS) as DocumentKind;
    const count = body.count === undefined ? 100 : integer(body.count, 'count', 1, MAX_ALLOCATION);
    const tenant = tenantOf(req);
    await assertBranchAcceptsWrites(prisma, tenant);
    const allocation = await allocateDocumentNumbers(prisma, tenant, kind, count);

    let branchCode: string | undefined;
    try {
      const row = await prisma.branch.findFirst({
        where: { id: tenant.branchId, companyId: tenant.companyId },
        select: { code: true },
      });
      branchCode = row?.code;
    } catch {
      // Fall through to the cached/seed list below; numbering must not fail on a name lookup.
    }
    branchCode ??= fallbackBranches().find((b) => b.id === tenant.branchId)?.code;

    res.json({ ...allocation, kind, branchId: tenant.branchId, branchCode: branchCode ?? '' });
  } catch (err) {
    if (err instanceof RequestError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof Error && err.message.startsWith('count must be')) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: String(err) });
  }
});
