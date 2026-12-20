import { describe, expect, it } from 'vitest';
import type { SaleHeader } from '../types/sales';
import {
  buildInsuranceClaimRows, insuranceClaimMonths, insuranceCompanies,
  insuranceClaimsToCsv, summariseInsuranceClaims,
} from './insuranceClaims';

function invoice(overrides: Partial<SaleHeader> = {}): SaleHeader {
  return {
    id: 'inv-1',
    invoiceNo: 'SIM-000001',
    invoiceType: 'simplified',
    date: '2026-12-15',
    customerId: 'cus-1',
    customerNameAr: 'أحمد',
    customerNameEn: 'Ahmed',
    lines: [],
    subtotalExclVat: 100,
    totalDiscount: 0,
    totalVatAmount: 15,
    totalInclVat: 115,
    payments: [
      { method: 'cash', amount: 15 },
      { method: 'insurance', amount: 100, insuranceCompany: 'Bupa', insuranceApprovalCode: 'APP-9' },
    ],
    status: 'completed',
    cashierName: 'Cashier 1',
    costCenterId: 'cc-br-001',
    ...overrides,
  } as SaleHeader;
}

describe('buildInsuranceClaimRows', () => {
  it('derives one claim per insurance leg from saved sales only', () => {
    const rows = buildInsuranceClaimRows([
      invoice(),
      invoice({ id: 'inv-2', invoiceNo: 'SIM-000002', payments: [{ method: 'cash', amount: 50 }] }),
      invoice({ id: 'inv-3', invoiceNo: 'RET-1', status: 'returned' }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      claimId: 'inv-1:1',
      invoiceNo: 'SIM-000001',
      insuranceCompany: 'Bupa',
      approvalCode: 'APP-9',
      expectedAmount: 100,
      status: 'pending',
      month: '2026-12',
      branchName: 'cc-br-001',
    });
  });

  it('merges persisted workflow state and filters by it', () => {
    const workflows = {
      'inv-1:1': { status: 'variance' as const, reportedAmount: 90, paidAmount: 90, varianceReason: 'Shortpaid', updatedAt: '2026-12-20T00:00:00.000Z' },
    };
    const rows = buildInsuranceClaimRows([invoice()], workflows);
    expect(rows[0]).toMatchObject({ status: 'variance', reportedAmount: 90, paidAmount: 90, varianceReason: 'Shortpaid' });
    expect(buildInsuranceClaimRows([invoice()], workflows, { status: 'paid' })).toHaveLength(0);
    expect(buildInsuranceClaimRows([invoice()], workflows, { status: 'variance' })).toHaveLength(1);
  });

  it('filters by month/branch/company and falls back to Unspecified company', () => {
    const other = invoice({
      id: 'inv-9', invoiceNo: 'SIM-9', date: '2026-11-02', costCenterId: 'cc-br-002',
      payments: [{ method: 'insurance', amount: 42 }],
    });
    const all = [invoice(), other];
    expect(buildInsuranceClaimRows(all, {}, { month: '2026-11' })[0]?.insuranceCompany).toBe('Unspecified');
    expect(buildInsuranceClaimRows(all, {}, { branchId: 'cc-br-001' }).map((r) => r.invoiceNo)).toEqual(['SIM-000001']);
    expect(buildInsuranceClaimRows(all, {}, { company: 'Bupa' }).map((r) => r.invoiceNo)).toEqual(['SIM-000001']);
    expect(insuranceCompanies(all)).toEqual(['Bupa', 'Unspecified']);
    expect(insuranceClaimMonths(all)).toEqual(['2026-12', '2026-11']);
  });
});

describe('summariseInsuranceClaims', () => {
  it('totals expected/reported/paid and outstanding for settled rows only', () => {
    const rows = buildInsuranceClaimRows([
      invoice(),
      invoice({
        id: 'inv-2', invoiceNo: 'SIM-000002', date: '2026-12-16',
        payments: [{ method: 'insurance', amount: 50, insuranceCompany: 'Tawuniya' }],
      }),
    ], {
      'inv-1:1': { status: 'paid', reportedAmount: 100, paidAmount: 95, updatedAt: '2026-12-20T00:00:00.000Z' },
    });
    const s = summariseInsuranceClaims(rows);
    expect(s.claims).toBe(2);
    expect(s.invoices).toBe(2);
    expect(s.expectedAmount).toBe(150);
    expect(s.reportedAmount).toBe(100);
    expect(s.paidAmount).toBe(95);
    expect(s.outstandingAmount).toBe(5);
    expect(s.byStatus).toEqual({ paid: 1, pending: 1 });
    expect(s.byCompany).toContainEqual({ company: 'Bupa', claims: 1, expectedAmount: 100, paidAmount: 95 });
  });

  it('exports a CSV with the claim columns', () => {
    const csv = insuranceClaimsToCsv(buildInsuranceClaimRows([invoice()]));
    expect(csv.split('\n')[0]).toContain('Insurance Company');
    expect(csv).toContain('SIM-000001');
    expect(csv).toContain('Bupa');
  });
});
