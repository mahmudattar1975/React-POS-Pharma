// Delivery Phase 1 contracts shared between the browser store, the screens (next step)
// and the server router (server/src/routes/delivery.ts). Statuses and sources are closed
// lists on purpose: the server validation is the authority, these types mirror it.

export type CourierKind = 'employee' | 'external';
export type DeliveryFeeMode = 'flat' | 'per_km';
export type DeliverySource = 'phone' | 'whatsapp' | 'web' | 'branch' | 'platform';
export type DeliveryPaymentMode = 'cod' | 'prepaid';
export type DeliveryPaymentStatus = 'unpaid' | 'paid' | 'refunded';
export type DeliveryOrderStatus =
  | 'new' | 'preparing' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled' | 'rejected';

export interface DeliverySettings {
  enabled: boolean;
  defaultCourierKind: CourierKind;
  feeMode: DeliveryFeeMode;
  baseFee: number;
  perKmRate: number;
  maxFee: number | null;
  freeAboveAmount: number | null;
  codEnabled: boolean;
  prepaidEnabled: boolean;
}

export interface Courier {
  id: string;
  companyId: string;
  branchId: string;
  name: string;
  phone: string;
  kind: CourierKind;
  vehicle: string | null;
  isActive: boolean;
}

export interface CourierInput {
  name: string;
  phone: string;
  kind: CourierKind;
  vehicle?: string | null;
}

export interface CourierPatch {
  name?: string;
  phone?: string;
  kind?: CourierKind;
  vehicle?: string | null;
  isActive?: boolean;
}

export interface DeliveryOrderLine {
  id: string;
  orderId: string;
  lineNo: number;
  itemId: string;
  itemRowId: number;
  itemNameEn: string;
  itemNameAr: string;
  qty: number;
  unitPrice: number;
  vatRate: number;
  batchNo: string | null;
}

export interface DeliveryOrder {
  id: string;
  orderNo: string;
  companyId: string;
  branchId: string;
  source: DeliverySource;
  platformName: string | null;
  platformOrderNo: string | null;
  platformCommission: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
  notes: string | null;
  status: DeliveryOrderStatus;
  paymentMode: DeliveryPaymentMode;
  paymentStatus: DeliveryPaymentStatus;
  distanceKm: number | null;
  subtotalExclVat: number;
  vatAmount: number;
  deliveryFee: number;
  totalInclVat: number;
  courierId: string | null;
  saleId: string | null;
  wasfatyRefNo: string | null;
  requestedBy: string | null;
  requestedAt: string;
  lines?: DeliveryOrderLine[];
  lineCount?: number;
  totalQty?: number;
}

export interface DeliveryOrderLineInput {
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  qty: number;
  unitPrice: number;
  vatRate: number;
  batchNo?: string | null;
}

export interface CreateDeliveryOrderInput {
  id: string;
  source: DeliverySource;
  platformName?: string | null;
  platformOrderNo?: string | null;
  platformCommission?: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress?: string | null;
  notes?: string | null;
  paymentMode?: DeliveryPaymentMode;
  distanceKm?: number | null;
  wasfatyRefNo?: string | null;
  lines: DeliveryOrderLineInput[];
}

export interface UpdateDeliveryOrderPatch {
  status?: DeliveryOrderStatus;
  courierId?: string | null;
  saleId?: string | null;
  paymentStatus?: DeliveryPaymentStatus;
}
