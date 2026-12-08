import type { BranchReport } from '../types/report';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

export interface BranchReportQuery {
  from: string;
  to: string;
  /** Admin only: omit to report every branch. A cashier is always pinned server-side. */
  branchId?: string;
}

// Central branch report from the shared SQL mirror (Phase 5.3). Unlike the local report sections,
// this one cannot work offline: it is an explicit head-office read over the server copy.
export async function getBranchSummary(query: BranchReportQuery): Promise<BranchReport> {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  if (query.branchId) params.set('branchId', query.branchId);
  const res = await fetch(`${BASE_URL}/api/reports/branch-summary?${params.toString()}`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Report request failed (${res.status})`);
  return body as BranchReport;
}
