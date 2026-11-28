// Serialises the read-sign-submit-recordInvoice sequence PER DEVICE TENANT.
//
// The ICV and PIH are a chain: two checkouts that read the same state and both sign invoice N would
// produce two different documents with the same counter value, which ZATCA rejects (or worse, one
// silently invalidates the other). A module-level promise chain is enough for this single-process
// dev server; keys are companyId + branchId so one tenant's slow gateway call cannot corrupt or
// unnecessarily block another tenant's chain. A multi-instance deployment must move this lock into
// the database.
import type { TenantContext } from '../tenant.js';
import { resolveTenant } from '../store/tenantFile.js';

const tails = new Map<string, Promise<void>>();

export function withInvoiceChainLock<T>(
  tenant: TenantContext | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const { tenant: scope } = resolveTenant(tenant);
  const key = `${scope.companyId}:${scope.branchId}`;
  const previous = tails.get(key) ?? Promise.resolve();
  const result = previous.then(work, work);
  const settled = result.then(() => undefined, () => undefined);
  tails.set(key, settled);
  void settled.then(() => {
    if (tails.get(key) === settled) tails.delete(key);
  });
  return result;
}
