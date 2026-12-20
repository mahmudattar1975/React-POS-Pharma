import type { SaleHeader } from '../types/sales';
import type {
  InsuranceClaimFilter, InsuranceClaimRow, InsuranceClaimSummary, InsuranceClaimWorkflows,
} from '../types/insurance';
import { round2 } from './vat';

// Insurance claims derived from SAVED sales (same source-of-truth rule as Wasfaty claims):
// each `insurance` payment leg on a completed invoice is one claim for the tender amount the
// cashier collected against it. Workflow state (submitted/reported/paid/...) is merged in from
// the persisted store by claimId, so re-deriving after a reload never loses the accountant's
// progress and a later master-data edit can never rewrite an issued claim.

export function insuranceClaimMonthOf(dateIso: string): string {
  return dateIso.slice(0, 7);
}

export function insuranceClaimMonths(invoices: SaleHeader[]): string[] {
  const months = new Set<string>();
  for (const invoice of invoices) {
    if (!invoice.payments?.some((p) => p.method === 'insurance')) continue;
    months.add(insuranceClaimMonthOf(invoice.date));
  }
  return [...months].sort().reverse();
}

function insuranceCompanions(invoice: SaleHeader) {
  return invoice.payments
    .map((payment, index) => ({ payment, index }))
    .filter(({ payment }) => payment.method === 'insurance');
}

export function buildInsuranceClaimRows(
  invoices: SaleHeader[],
  workflows: InsuranceClaimWorkflows = {},
  filter: InsuranceClaimFilter = {},
): InsuranceClaimRow[] {
  const rows: InsuranceClaimRow[] = [];
  for (const invoice of invoices) {
    if (invoice.status !== 'completed') continue;
    if (filter.month && insuranceClaimMonthOf(invoice.date) !== filter.month) continue;
    if (filter.branchId && invoice.costCenterId !== filter.branchId) continue;

    for (const { payment, index } of insuranceCompanions(invoice)) {
      const company = (payment.insuranceCompany ?? '').trim() || 'Unspecified';
      if (filter.company && company !== filter.company) continue;
      const claimId = `${invoice.id}:${index}`;
      const workflow = workflows[claimId];
      const status = workflow?.status ?? 'pending';
      if (filter.status && status !== filter.status) continue;
      rows.push({
        claimId,
        invoiceNo: invoice.invoiceNo,
        invoiceDate: invoice.date,
        branchId: invoice.costCenterId,
        branchName:
          (invoice.costCenterId ? filter.branchNames?.[invoice.costCenterId] : undefined) ??
          invoice.costCenterId ??
          'Unassigned',
        insuranceCompany: company,
        approvalCode: payment.insuranceApprovalCode ?? '',
        customerName: invoice.customerNameEn || invoice.customerNameAr || '',
        customerId: invoice.customerId ?? '',
        cashierName: invoice.cashierName ?? '',
        expectedAmount: payment.amount,
        status,
        reportedAmount: workflow?.reportedAmount,
        paidAmount: workflow?.paidAmount,
        varianceReason: workflow?.varianceReason,
        month: insuranceClaimMonthOf(invoice.date),
      });
    }
  }
  return rows.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate) || a.invoiceNo.localeCompare(b.invoiceNo));
}

export function insuranceCompanies(invoices: SaleHeader[]): string[] {
  const companies = new Set<string>();
  for (const invoice of invoices) {
    for (const { payment } of insuranceCompanions(invoice)) {
      companies.add((payment.insuranceCompany ?? '').trim() || 'Unspecified');
    }
  }
  return [...companies].sort((a, b) => a.localeCompare(b));
}

export function summariseInsuranceClaims(rows: InsuranceClaimRow[]): InsuranceClaimSummary {
  const byStatus: Record<string, number> = {};
  const companyMap = new Map<string, { company: string; claims: number; expectedAmount: number; paidAmount: number }>();
  const invoiceNos = new Set<string>();
  let expectedAmount = 0;
  let reportedAmount = 0;
  let paidAmount = 0;
  let outstandingAmount = 0;
  for (const row of rows) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    invoiceNos.add(row.invoiceNo);
    expectedAmount += row.expectedAmount;
    reportedAmount += row.reportedAmount ?? 0;
    paidAmount += row.paidAmount ?? 0;
    if (['paid', 'variance', 'reconciled'].includes(row.status)) {
      outstandingAmount += row.expectedAmount - (row.paidAmount ?? 0);
    }
    const agg = companyMap.get(row.insuranceCompany) ?? {
      company: row.insuranceCompany, claims: 0, expectedAmount: 0, paidAmount: 0,
    };
    agg.claims += 1;
    agg.expectedAmount += row.expectedAmount;
    agg.paidAmount += row.paidAmount ?? 0;
    companyMap.set(row.insuranceCompany, agg);
  }
  const round = (v: number) => round2(v);
  return {
    claims: rows.length,
    invoices: invoiceNos.size,
    expectedAmount: round(expectedAmount),
    reportedAmount: round(reportedAmount),
    paidAmount: round(paidAmount),
    outstandingAmount: round(outstandingAmount),
    byStatus,
    byCompany: [...companyMap.values()]
      .map((c) => ({ ...c, expectedAmount: round(c.expectedAmount), paidAmount: round(c.paidAmount) }))
      .sort((a, b) => b.expectedAmount - a.expectedAmount),
  };
}

export function insuranceClaimsToAoa(rows: InsuranceClaimRow[]): Array<Array<string | number>> {
  const header = [
    'Invoice No', 'Invoice Date', 'Branch', 'Insurance Company', 'Approval Code',
    'Customer', 'Cashier', 'Expected Amount', 'Status', 'Reported Amount', 'Paid Amount', 'Variance Reason',
  ];
  return [
    header,
    ...rows.map((r) => [
      r.invoiceNo, r.invoiceDate, r.branchName, r.insuranceCompany, r.approvalCode,
      r.customerName, r.cashierName, r.expectedAmount, r.status,
      r.reportedAmount ?? '', r.paidAmount ?? '', r.varianceReason ?? '',
    ]),
  ];
}

export function insuranceClaimsToCsv(rows: InsuranceClaimRow[]): string {
  const escape = (value: string | number): string => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return insuranceClaimsToAoa(rows).map((cells) => cells.map(escape).join(',')).join('\n');
}
