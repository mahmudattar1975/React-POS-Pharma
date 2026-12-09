// Phase 0 replenishment foundation: the branch shortage feed contract.
//
// These shapes mirror server/src/replenishment/shortage.ts exactly. The DTO intentionally has no
// cost, vendor or purchase fields: branch users must never receive commercial data, and hiding it
// in the UI would still put it on the wire.
export type ShortageSeverity = 'out' | 'critical' | 'soon' | 'low' | 'ok';

export interface ReplenishmentPolicyValues {
  coverDays: number;
  safetyMode: string;
  safetyDays: number;
  serviceLevel: number;
  branchLeadTimeDays: number;
  salesWindowDays: number;
  maxCoverDays: number;
  nearExpiryDays: number;
  minOrderQty: number;
  orderMultipleOverride: number | null;
  autoSuggest: boolean;
}

export interface ShortageItem {
  /** Browser-facing id: legacyId when present, else itemCode, else the SQL row id. */
  itemId: string;
  itemRowId: string;
  itemCode: string | null;
  barcode: string;
  nameAr: string;
  nameEn: string;
  /** Purchase/order unit label; quantities below stay in base units. */
  orderUnit: string;
  /** Base units per order unit (1 when the item has no pack size). */
  packFactor: number;
  stockQty: number;
  expiringQty: number;
  sellableQty: number;
  qtySold: number;
  qtyReturned: number;
  netQty: number;
  avgDaily: number;
  coverDays: number | null;
  targetQty: number;
  suggestedQty: number;
  packCount: number;
  inboundQty: number;
  openRequest: { id: string; requestNo: string; status: string } | null;
  reorderLevel: number;
  maxLevel: number | null;
  severity: ShortageSeverity;
  reasonCode: string;
  abcClass: 'A' | 'B' | 'C';
  fsnClass: 'F' | 'S' | 'N';
  seasonalFactor: number;
  isNewItem: boolean;
  targetCoverDays: number;
}

export interface ShortageResponse {
  generatedAt: string;
  branch: {
    id: string;
    code: string;
    nameEn: string;
    nameAr: string;
    isHq: boolean;
  };
  policy: ReplenishmentPolicyValues;
  window: { from: string; to: string; days: number };
  totals: { items: number; units: number; outOfStock: number; inSupply: number };
  truncated: boolean;
  items: ShortageItem[];
}

// Phase 1: a submitted branch replenishment request. Quantities the branch chose are in order
// units (requestedQty); baseQty is the same amount in base units. No cost/vendor fields ever.
export type ReplenishmentRequestStatus =
  | 'submitted'
  | 'approved'
  | 'partially_approved'
  | 'rejected'
  | 'allocated'
  | 'fulfilled'
  | 'received'
  | 'closed'
  | 'cancelled';

export type ReplenishmentPriority = 'normal' | 'urgent' | 'critical';

export interface ReplenishmentRequestLine {
  id: string;
  lineNo: number;
  itemId: string;
  itemRowId: string;
  itemNameEn: string;
  itemNameAr: string;
  orderUnit: string;
  packFactor: number;
  requestedQty: number;
  baseQty: number;
  approvedQty: number | null;
  allocatedQty: number | null;
  fulfilledQty: number | null;
  stockSnapshot: number;
  sellableSnapshot: number;
  avgDailySales: number;
  coverDays: number;
  targetQty: number;
  suggestedQty: number;
  inboundSnapshot: number;
  reorderLevel: number | null;
  maxLevel: number | null;
  reasonCode: string;
  overrideReason: string | null;
  lineStatus: string;
}

export interface ReplenishmentRequest {
  id: string;
  requestNo: string;
  companyId: string;
  branchId: string;
  status: ReplenishmentRequestStatus;
  priority: ReplenishmentPriority;
  neededBy: string | null;
  notes: string | null;
  requestedBy: string;
  submittedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  rowVersion: number;
  lineCount: number;
  totalBaseQty: number;
  lines?: ReplenishmentRequestLine[];
}

export interface ReplenishmentLineInput {
  itemId: string;
  itemRowId?: string;
  /** Order units (packs/cartons). */
  requestedQty: number;
  overrideReason?: string | null;
}

export interface CreateReplenishmentRequestInput {
  id?: string;
  idempotencyKey: string;
  priority?: ReplenishmentPriority;
  neededBy?: string | null;
  notes?: string | null;
  lines: ReplenishmentLineInput[];
}

// Phase 2 (HQ): decision + consolidation + purchase-order contracts. Cost/vendor fields exist
// ONLY here — these endpoints are administrator-only on the server.
export interface ApproveLineInput {
  lineId: string;
  approvedQty: number;
}

export interface ConsolidationRow {
  itemRowId: string;
  itemId: string;
  itemCode: string | null;
  barcode: string;
  nameAr: string;
  nameEn: string;
  orderUnit: string;
  packFactor: number;
  branchDemandQty: number;
  branchBreakdown: Array<{ branchId: string; qty: number }>;
  hqNeedQty: number;
  hqStockQty: number;
  inboundQty: number;
  netQty: number;
  purchaseQty: number;
  purchasePacks: number;
  vendorRowId: number | null;
  vendorNo: string | null;
  vendorNameEn: string | null;
  vendorNameAr: string | null;
  unitCostEstimate: number | null;
  costSource: 'purchase_invoice' | 'batch' | 'item_master' | null;
  estTotal: number;
}

export interface ConsolidationResponse {
  generatedAt: string;
  hqBranch: { id: string; code: string; nameEn: string; nameAr: string };
  includePending: boolean;
  totals: {
    items: number;
    branchDemandUnits: number;
    hqNeedUnits: number;
    hqStockUnits: number;
    inboundUnits: number;
    purchaseUnits: number;
    estTotal: number;
    vendors: number;
  };
  rows: ConsolidationRow[];
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'sent'
  | 'confirmed'
  | 'partially_received'
  | 'received'
  | 'closed'
  | 'cancelled';

export interface PurchaseOrderLine {
  id: string;
  lineNo: number;
  itemId: string;
  itemRowId: string;
  itemNameEn: string;
  itemNameAr: string;
  orderUnit: string;
  packFactor: number;
  orderedQty: number;
  baseQty: number;
  unitCost: number;
  receivedQty: number;
  vatRate: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  poNo: string;
  companyId: string;
  branchId: string;
  vendorId: string;
  vendorNo: string | null;
  vendorNameEn: string;
  vendorNameAr: string;
  status: PurchaseOrderStatus;
  orderDate: string;
  expectedDate: string | null;
  currency: string;
  subtotal: number;
  vat: number;
  total: number;
  notes: string | null;
  createdBy: string;
  approvedBy: string | null;
  lineCount: number;
  totalBaseQty: number;
  lines?: PurchaseOrderLine[];
}

// Phase 3: allocation preview + PO receiving contracts.
export interface AllocationPreviewRow {
  requestLineId: string;
  requestId: string;
  requestNo: string;
  branchId: string;
  priority: string;
  itemRowId: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  orderUnit: string;
  packFactor: number;
  coverDays: number;
  approvedBaseQty: number;
  transferredBaseQty: number;
  remainingBaseQty: number;
  suggestedAllocQty: number;
  incomingSourcedQty: number;
  incomingPo: { poNo: string; status: string; expectedDate: string | null } | null;
  backorderQty: number;
  fefoBatches: Array<{ batchNo: string; expiryDate: string; availableQty: number }>;
}

export interface AllocationPreview {
  generatedAt: string;
  hqBranch: { id: string; code: string; nameEn: string; nameAr: string };
  totals: { lines: number; remainingUnits: number; allocatableUnits: number; backorderUnits: number };
  rows: AllocationPreviewRow[];
}

export interface ReceivePoLineInput {
  poLineId: string;
  receivedPacks: number;
  batchNo: string;
  expiryDate: string;
}

// Phase 4: policies, reports, notifications.
export interface PolicyDto {
  id: string;
  scopeType: string;
  scopeId: string | null;
  coverDays?: number;
  safetyMode?: string;
  safetyDays?: number;
  serviceLevel?: number;
  branchLeadTimeDays?: number;
  salesWindowDays?: number;
  maxCoverDays?: number;
  nearExpiryDays?: number;
  minOrderQty?: number;
  orderMultipleOverride?: number | null;
  autoSuggest?: boolean;
  updatedBy: string | null;
  updatedAt: string;
}

export interface FillRateRow {
  branchId: string;
  requestedBaseQty: number;
  approvedBaseQty: number;
  fulfilledBaseQty: number;
  approvalRate: number | null;
  fillRate: number | null;
}

export interface CycleStats {
  count: number;
  avgHours: number | null;
  p50Hours: number | null;
  p95Hours: number | null;
}

export interface CycleTimeReport {
  receivedRequests: number;
  submitToReview: CycleStats;
  submitToReceive: CycleStats;
}

export interface VendorOtifRow {
  vendorId: string;
  vendorNo: string | null;
  vendorNameEn: string;
  totalReceived: number;
  datedReceived: number;
  onTime: number;
  otifRate: number | null;
  avgDaysLate: number | null;
}

export interface SuggestionAccuracyRow {
  branchId: string;
  lines: number;
  accepted: number;
  edited: number;
  accuracyRate: number | null;
}

export interface StockoutRow {
  branchId: string;
  itemRowId: string;
  itemId: string;
  barcode: string;
  nameAr: string;
  nameEn: string;
  netQty90: number;
  avgDaily90: number;
  lastSaleDate: string | null;
  sellableQty: number;
}

export interface ReplenishmentNotification {
  type: 'sla_breach' | 'po_overdue' | 'request_decided' | 'low_cover';
  severity: 'critical' | 'warning' | 'info';
  branchId: string | null;
  requestNo: string | null;
  poNo: string | null;
  itemName: string | null;
  ageHours: number | null;
  expectedDate: string | null;
}

// Phase 5: external notification settings (server-side, secrets write-only — views carry booleans).
export type NotifyChannel = 'whatsapp' | 'email' | 'webhook';
export type NotifyEventType = ReplenishmentNotification['type'];

export interface NotifyEventToggle {
  whatsapp: boolean;
  email: boolean;
  webhook: boolean;
}

export interface BranchRecipients {
  branchId: string;
  whatsapp: string[];
  emails: string[];
}

export interface NotifySettingsView {
  whatsapp: {
    enabled: boolean;
    phoneNumberId: string;
    apiVersion: string;
    templateName: string;
    templateLanguage: string;
    hasAccessToken: boolean;
  };
  email: {
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    username: string;
    from: string;
    hasPassword: boolean;
  };
  webhook: { enabled: boolean; url: string; hasSecret: boolean };
  events: Record<NotifyEventType, NotifyEventToggle>;
  hqRecipients: { whatsapp: string[]; emails: string[] };
  branchRecipients: BranchRecipients[];
  updatedAt: string;
}

export interface NotifySettingsUpdate {
  whatsapp: {
    enabled: boolean;
    accessToken?: string;
    phoneNumberId: string;
    apiVersion: string;
    templateName: string;
    templateLanguage: string;
  };
  email: {
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    username: string;
    password?: string;
    from: string;
  };
  webhook: { enabled: boolean; url: string; secret?: string };
  events: Record<NotifyEventType, NotifyEventToggle>;
  hqRecipients: { whatsapp: string[]; emails: string[] };
  branchRecipients: BranchRecipients[];
}
