import type { RequestHandler } from 'express';
import type { AuthConfig } from './config.js';
import { securityAudit } from '../audit.js';
import { terminalBranch } from '../branch.js';

// SEC-07: the company comes from a verified JWT claim and the branch from the terminal's own
// config, but the two must agree. Editing config/branch.json can no longer redirect a token that
// was issued for a different branch or company. Denials are audited with the claimed identities
// (never secrets or patient data) so cross-tenant attempts leave evidence.
export function requireTenant(config: AuthConfig): RequestHandler {
  // The hot path is deliberately synchronous: every API request passes through this gate, so an
  // `async` wrapper would add a promise/microtask hop to every allowed sale without adding safety.
  // Only a denial becomes async, because that path must finish the audit append before responding.
  return (req, res, next) => {
    const auth = req.auth;
    if (!auth) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }

    if (config.requireTenantClaims) {
      if (auth.companyId !== config.tenantCompanyId) {
        return securityAudit(req, 'tenant_scope_denied', 'denied', {
          reason: 'company_mismatch',
          claimedCompanyId: auth.companyId ?? null,
          expectedCompanyId: config.tenantCompanyId,
        }).then(() => {
          res.status(403).json({ error: 'tenant_mismatch' });
        }).catch((err) => {
          console.error('[tenant] failed to audit company mismatch:', err);
          res.status(403).json({ error: 'tenant_mismatch' });
        });
      }
      if (auth.branchId !== terminalBranch.id) {
        return securityAudit(req, 'tenant_scope_denied', 'denied', {
          reason: 'branch_mismatch',
          claimedBranchId: auth.branchId ?? null,
          terminalBranchId: terminalBranch.id,
        }).then(() => {
          res.status(403).json({ error: 'branch_mismatch' });
        }).catch((err) => {
          console.error('[tenant] failed to audit branch mismatch:', err);
          res.status(403).json({ error: 'branch_mismatch' });
        });
      }
    }

    req.tenant = { companyId: config.tenantCompanyId, branchId: terminalBranch.id };
    next();
  };
}
