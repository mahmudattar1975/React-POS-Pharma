// Insurance claim reporting (المرحلة 1 من خارطة الطريق). An insurance claim here is DERIVED
// from saved sales the same way Wasfaty claims are: every invoice leg paid with the
// `insurance` tender becomes claim rows frozen at sale time (company, approval code, amount),
// so a later master-data edit can never rewrite an issued claim. The workflow state
// (submitted/reported/paid/reconciled/cancelled) is kept separately in insuranceClaimsStore
// because the sale itself stays immutable; settlement amounts live next to the state.

export type InsuranceClaimStatus =
  | 'pending'      // derived from the sale; not yet sent to the insurer
  | 'submitted'    // sent (file submitted manually/portal upload)
  | 'reported'     // insurer reported a payable amount
  | 'paid'         // insurer paid the reported amount
  | 'variance'     // paid/reported differs from expected - needs a reason
  | 'reconciled'   // closed with the variance explained/accepted
  | 'cancelled';

export interface InsuranceClaimRow {
  // Stable per payment leg: `${invoiceId}:${legIndex}` - survives re-derivation across sessions.
  claimId: string;
  invoiceNo: string;
  invoiceDate: string;
  branchId?: string;
  branchName: string;
  insuranceCompany: string;
  approvalCode: string;
  customerName: string;
  customerId: string;
  cashierName: string;
  // The leg's settled tender amount (what the insurer owes on this invoice).
  expectedAmount: number;
  status: InsuranceClaimStatus;
  reportedAmount?: number;
  paidAmount?: number;
  varianceReason?: string;
  month: string; // YYYY-MM of the invoice date
}

export interface InsuranceClaimFilter {
  month?: string; // YYYY-MM, blank = all months
  branchId?: string; // blank/undefined = all branches
  company?: string; // insurance company name, blank = all
  status?: InsuranceClaimStatus;
  branchNames?: Record<string, string>; // costCenterId -> display name
}

export interface InsuranceClaimSummary {
  claims: number;
  invoices: number;
  expectedAmount: number;
  reportedAmount: number;
  paidAmount: number;
  outstandingAmount: number; // expected - paid (for paid/variance/reconciled rows)
  byStatus: Record<string, number>;
  byCompany: Array<{ company: string; claims: number; expectedAmount: number; paidAmount: number }>;
}

// Persisted workflow state per claimId (insuranceClaimsStore). Amounts here are the
// insurer's numbers as entered by the accountant; the sale-derived expected amount
// always stays in the row itself.
export interface InsuranceClaimWorkflow {
  status: InsuranceClaimStatus;
  reportedAmount?: number;
  paidAmount?: number;
  varianceReason?: string;
  updatedAt: string;
}

export type InsuranceClaimWorkflows = Record<string, InsuranceClaimWorkflow>;
