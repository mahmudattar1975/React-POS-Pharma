export interface CashierSession {
  token: string;
  cashierId: number;
  username: string;
  fullName: string;
  isAdmin: boolean;
  // RBAC v2 snapshot from the login response (optional for legacy tokens minted before
  // Phase 2). UI visibility only - the server re-checks permissions against the database.
  roles?: string[];
  permissions?: string[];
  permVersion?: number;
  mustChangePassword?: boolean;
  branchId?: string;
  companyId?: string;
}

export interface Shift {
  id: number;
  cashierId: number;
  openedAt: string;
  closedAt: string | null;
  openingFloat: number;
  paidIn?: number;
  paidOut?: number;
  closingAmount: number | null;
  // Matches dotnet-pos's ShiftStatus enum (Entity/Models/Shift.cs): 1 = Open, 2 = Closed. Not
  // currently branched on client-side - GET /Shift/Current only ever returns the open shift or
  // null, so presence of a Shift here already means "open".
  status: number;
  commissionEarned: number | null;
  totalSales: number | null;
  totalReturns: number | null;
  // Reconciliation snapshot persisted by dotnet-pos at close (null while open / legacy rows).
  cashSales?: number | null;
  expectedCash?: number | null;
  cashVariance?: number | null;
  varianceReason?: string | null;
  closedByCashierId?: number | null;
  // Matches dotnet-pos ShiftType: 1 = Individual (Model A), 2 = SharedTerminal (Model B).
  shiftType?: number;
  cashOwnershipModel?: number;
  terminalCode?: string | null;
  branchId?: string | null;
  companyId?: string | null;
}

export interface ShiftCashCountDetail {
  // ShiftCashCountKind: 1 = opening count, 2 = closing count.
  countKind: number;
  denomination: number;
  quantity: number;
  total: number;
}

export interface ShiftClosingReport {
  shift: Shift;
  payments: ShiftPaymentTotal[];
  paymentsByMethod?: ShiftPaymentTotal[];
  paymentsByCardNetwork?: ShiftCardNetworkTotal[];
  cashCounts: ShiftCashCountDetail[];
  movements: ShiftCashMovement[];
  cashierSummary: CashierShiftSummary[];
  adjustments?: ShiftPaymentAdjustmentRow[];
}

export interface ShiftPaymentTotal {
  // PosPaymentMethod: 1 Cash, 2 Card, 3 Insurance, 4 Points, 5 Other (no distinct Mada tender).
  method: number;
  // Snapshot rows only: card legs carry their network (null = unspecified/legacy).
  cardNetwork?: string | null;
  txnCount: number;
  amount: number;
}

export interface ShiftCardNetworkTotal {
  network: string | null;
  txnCount: number;
  amount: number;
}

// One Payment Method Adjustment that touched this shift, echoed on close responses so the
// printed reconciliation explains snapshot-vs-current classification drift.
export interface ShiftPaymentAdjustmentRow {
  id: number;
  paymentId: number;
  oldMethod: number;
  oldCardNetwork: string | null;
  newMethod: number;
  newCardNetwork: string | null;
  amount: number;
  reason: string;
  adjustedByName: string | null;
  adjustedAt: string;
  shiftClosed: boolean;
}

export interface DenominationLine {
  denomination: number;
  quantity: number;
}

export interface CashierShiftSummary {
  cashierId: number;
  cashierName: string | null;
  transactionCount: number;
  totalSales: number;
  cashSales: number;
  cardSales: number;
  otherPayments: number;
  returnsCount: number;
  returnsTotal: number;
  paidIn: number;
  paidOut: number;
  sessionStatus: string;
}

export interface ShiftCashMovement {
  id: number;
  shiftId: number;
  cashierId: number;
  // Matches dotnet-pos ShiftCashMovementKind: 1 = PaidIn, 2 = PaidOut.
  kind: number;
  amount: number;
  reason: string | null;
  createdAt: string;
}

export interface ShiftCloseResult {
  id: number;
  openedAt: string;
  closedAt: string;
  openingFloat: number;
  paidIn?: number;
  paidOut?: number;
  closingAmount: number | null;
  totalSales: number;
  totalReturns: number;
  cashReturned?: number;
  drawerReturned?: number;
  cardReturned?: number;
  insuranceReturned?: number;
  pointsReturned?: number;
  wasfatyReturned?: number;
  storeCreditReturned?: number;
  originalTenderReturned?: number;
  otherReturned?: number;
  commissionEarned: number;
  expectedCash: number;
  cashVariance: number | null;
  cashSales?: number;
  varianceReason?: string | null;
  closedByCashierId?: number | null;
  // True when counted != expected, so the UI must collect a reason before Close can succeed.
  varianceReasonRequired?: boolean;
  subTotalExVat?: number;
  totalDiscounts?: number;
  totalVat?: number;
  netSales?: number;
  paymentsByMethod?: ShiftPaymentTotal[];
  paymentsByCardNetwork?: ShiftCardNetworkTotal[];
  adjustments?: ShiftPaymentAdjustmentRow[];
  shiftType?: number;
  terminalCode?: string | null;
  cashOwnershipModel?: number;
}
