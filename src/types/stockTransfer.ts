// Phase 5.4 (Governance §14): inter-branch stock transfer ledger. A request is opened by the source
// branch and decided by an administrator; approval moves stock centrally in SQL. The browser keeps
// its own local copy - this document is the shared ledger, not a second stock master.
export type StockTransferStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface StockTransferLine {
  lineNo: number;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  batchNo: string;
  qty: number;
  unitCost?: number | null;
}

export interface StockTransfer {
  id: string;
  transferNo: string;
  companyId: string;
  fromBranchId: string;
  toBranchId: string;
  status: StockTransferStatus;
  notes: string | null;
  requestedBy: string | null;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** Present on list rows only. */
  lineCount?: number;
  /** Present on list rows only. */
  totalQty?: number;
}

export interface StockTransferLineInput {
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  batchNo: string;
  qty: number;
  unitCost?: number | null;
}

export interface StockTransferInput {
  id: string;
  toBranchId: string;
  notes?: string | null;
  lines: StockTransferLineInput[];
}
