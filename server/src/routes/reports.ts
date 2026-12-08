import { Router, type Request, type Response } from 'express';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import { isAdminRequest } from '../branchesView.js';
import { RequestError } from '../validation/common.js';
import { buildBranchSummary, parseReportRange, resolveBranchScope } from '../reports/branchSummary.js';

// Phase 5.3 (Governance §14): central reporting endpoint. The terminal's local pages already report
// on its own browser copy; this route answers the head-office question ("what did every branch do
// this month?") from the shared SQL mirror, without trusting any branch id the browser sends.
export const reportsRouter = Router();

reportsRouter.get('/branch-summary', async (req: Request, res: Response) => {
  try {
    const tenant = tenantOf(req);
    const branchIds = resolveBranchScope(tenant, isAdminRequest(req), req.query.branchId);
    const range = parseReportRange(req.query.from, req.query.to);
    const summary = await buildBranchSummary(prisma, {
      companyId: tenant.companyId,
      branchIds,
      range,
    });
    res.json(summary);
  } catch (err) {
    if (err instanceof RequestError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: 'Could not build the branch report right now.' });
  }
});
