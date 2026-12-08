// Phase 5.3 (Governance §14): response of GET /api/reports/branch-summary. The server aggregates in
// SQL; the browser only renders these pre-computed branch totals.
export interface BranchReportSales {
  documents: number;
  gross: number;
  vat: number;
  discount: number;
}

export interface BranchReportReturns {
  documents: number;
  refund: number;
}

export interface BranchReportPurchases {
  documents: number;
  net: number;
  vat: number;
  gross: number;
}

export interface BranchReportReceiving {
  events: number;
  qty: number;
}

export interface BranchReportInventory {
  qtyOnHand: number;
  stockValue: number;
}

export interface BranchReportRow {
  branchId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
  sales: BranchReportSales;
  returns: BranchReportReturns;
  purchases: BranchReportPurchases;
  purchaseReturns: BranchReportPurchases;
  receiving: BranchReportReceiving;
  inventory: BranchReportInventory;
}

export type BranchReportTotals = Omit<
  BranchReportRow,
  'branchId' | 'code' | 'nameEn' | 'nameAr' | 'isActive'
>;

export interface BranchReport {
  from: string;
  to: string;
  companyId: string;
  branchId: string | null;
  allBranches: boolean;
  branches: BranchReportRow[];
  totals: BranchReportTotals;
}
