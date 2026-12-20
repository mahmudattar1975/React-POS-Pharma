// Persisted insurance-claim workflow state, keyed by the derived claimId
// (`${invoiceId}:${legIndex}`). The claim rows themselves are always re-derived from saved
// sales (utils/insuranceClaims.ts) so a later master-data edit can never rewrite history;
// this store only remembers where each claim is in the insurer workflow and what the
// insurer reported/paid. Local-first like the rest of the till (per-company persisted key).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { InsuranceClaimWorkflow, InsuranceClaimWorkflows } from '../types/insurance';

interface InsuranceClaimsState {
  workflows: InsuranceClaimWorkflows;
  setWorkflow: (claimId: string, workflow: InsuranceClaimWorkflow) => void;
}

export const useInsuranceClaimsStore = create<InsuranceClaimsState>()(
  persist(
    (set) => ({
      workflows: {},
      setWorkflow: (claimId, workflow) =>
        set((s) => ({ workflows: { ...s.workflows, [claimId]: workflow } })),
    }),
    { name: 'pharmacy-insurance-claims', version: 1 },
  ),
);
