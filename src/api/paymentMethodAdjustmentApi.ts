// Talks to dotnet-pos PaymentMethodAdjustment endpoints (conventional routing, JWT bearer -
// same backend/patterns as posApi.ts, NOT the Express server on :4300). The screen is Head
// Office Accounting only: the server enforces pos.payment.adjust + company scoping, this
// client just surfaces its structured {error, message} failures verbatim.
import { useAuthStore } from '../store/authStore';

const BASE_URL = import.meta.env.VITE_POS_API_URL ?? 'http://localhost:5000';

export interface PaymentSearchRow {
  paymentId: number;
  invoiceId: number;
  invoiceNo: string;
  branchId: string | null;
  cashierId: number;
  cashierName: string | null;
  invoiceAmount: number;
  paidAmount: number;
  method: number;
  methodName: string;
  cardNetwork: string | null;
  paymentDate: string;
  paymentStatus: number;
  shiftId: number | null;
  shiftClosed: boolean;
}

export interface PaymentAdjustmentHistoryRow {
  adjustmentId: number;
  paymentId: number;
  invoiceId: number;
  oldPaymentMethod: number;
  oldCardNetwork: string | null;
  newPaymentMethod: number;
  newCardNetwork: string | null;
  paymentAmount: number;
  adjustmentReason: string;
  adjustedById: number;
  adjustedByName: string | null;
  adjustedAt: string;
  originalShiftId: number | null;
  shiftClosed: boolean;
  duplicate: boolean;
  // Present on the Adjust response (not stored history): the matching React-mirror
  // payments row was reclassified in the same transaction.
  mirrorUpdated?: boolean;
}

export interface AdjustPaymentPayload {
  paymentId: number;
  newMethod: number;
  newCardNetwork?: string | null;
  reason: string;
  idempotencyKey: string;
}

// Mirrors dotnet-pos PosPaymentMethod (numeric values are the cross-repo contract).
export const PAYMENT_METHODS = [
  { value: 1, label: 'Cash' },
  { value: 2, label: 'Card' },
  { value: 3, label: 'Insurance' },
  { value: 4, label: 'Points' },
  { value: 5, label: 'Other' },
] as const;

export const CARD_NETWORKS = [
  { value: 'mada', label: 'Mada' },
  { value: 'visa', label: 'Visa' },
  { value: 'mastercard', label: 'MasterCard' },
  { value: 'amex', label: 'American Express' },
  { value: 'other', label: 'Other' },
] as const;

export function paymentMethodLabel(method: number, tr: (s: string) => string): string {
  return tr(PAYMENT_METHODS.find((m) => m.value === method)?.label ?? 'Other');
}

export function cardNetworkLabel(network: string | null | undefined): string {
  return CARD_NETWORKS.find((n) => n.value === network)?.label ?? network ?? '';
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().session?.token;
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (res.status === 401) {
    useAuthStore.getState().logout();
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (body as { message?: string } | null)?.message ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

export interface PaymentSearchQuery {
  invoiceNo?: string;
  paymentId?: number;
  dateFrom?: string;
  dateTo?: string;
  branchId?: string;
  cashierId?: number;
  method?: number;
}

export function searchPayments(query: PaymentSearchQuery): Promise<PaymentSearchRow[]> {
  const params = new URLSearchParams();
  if (query.invoiceNo?.trim()) params.set('invoiceNo', query.invoiceNo.trim());
  if (query.paymentId != null && Number.isFinite(query.paymentId)) params.set('paymentId', String(query.paymentId));
  if (query.dateFrom) params.set('dateFrom', query.dateFrom);
  if (query.dateTo) params.set('dateTo', query.dateTo);
  if (query.branchId) params.set('branchId', query.branchId);
  if (query.cashierId != null && Number.isFinite(query.cashierId)) params.set('cashierId', String(query.cashierId));
  if (query.method != null) params.set('method', String(query.method));
  const qs = params.toString();
  return request<PaymentSearchRow[]>(`/PaymentMethodAdjustment/Search${qs ? `?${qs}` : ''}`);
}

export function getPaymentDetails(paymentId: number): Promise<PaymentSearchRow> {
  return request<PaymentSearchRow>(`/PaymentMethodAdjustment/Details/${paymentId}`);
}

export function getAdjustmentHistory(paymentId: number): Promise<PaymentAdjustmentHistoryRow[]> {
  return request<PaymentAdjustmentHistoryRow[]>(`/PaymentMethodAdjustment/History/${paymentId}`);
}

export function adjustPaymentMethod(payload: AdjustPaymentPayload): Promise<PaymentAdjustmentHistoryRow> {
  return request<PaymentAdjustmentHistoryRow>('/PaymentMethodAdjustment/Adjust', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
