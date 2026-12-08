// Phase 4.4 (Governance §14): the branch master is shared, but not every field is for every role.
// A cashier needs codes/names/active state to operate the till and read stock hints; the VAT and
// CR registrations and the phone number are commercial/security data. This module is shared by the
// branch list and the terminal context so the two read paths cannot redact differently.
export const CASHIER_HIDDEN_BRANCH_FIELDS = ['vatNumber', 'crNumber', 'phone'] as const;

export function redactBranchForView<T extends Record<string, unknown>>(
  branch: T,
  isAdmin: boolean,
): T {
  if (isAdmin) return branch;
  const safe = { ...branch };
  for (const field of CASHIER_HIDDEN_BRANCH_FIELDS) delete safe[field];
  return safe;
}

export function isAdminRequest(req: { auth?: { isAdmin?: boolean } }): boolean {
  return req.auth?.isAdmin === true;
}
