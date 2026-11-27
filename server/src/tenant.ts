import type { Request } from 'express';
import { terminalBranch } from './branch.js';
import { DEFAULT_COMPANY_ID } from './companies.js';

// SEC-07: the tenant scope of a request. Set by auth/tenant.ts after the JWT has been verified;
// routes must read this instead of trusting a companyId/branchId supplied by the browser.
export interface TenantContext {
  companyId: string;
  branchId: string;
}

declare global {
  namespace Express {
    interface Request {
      tenant?: TenantContext;
    }
  }
}

// Direct router tests mount a router without the global middleware. In production the middleware
// always sets this; the fallback keeps those tests (and an offline boot before middleware runs)
// deterministic without opening a second source of tenant truth.
export function tenantOf(req: Request): TenantContext {
  return req.tenant ?? { companyId: DEFAULT_COMPANY_ID, branchId: terminalBranch.id };
}
