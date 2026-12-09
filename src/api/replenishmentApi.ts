import type {
  AllocationPreview,
  ApproveLineInput,
  ConsolidationResponse,
  CreateReplenishmentRequestInput,
  CycleTimeReport,
  FillRateRow,
  NotifyChannel,
  NotifySettingsUpdate,
  NotifySettingsView,
  PolicyDto,
  PurchaseOrder,
  PurchaseOrderStatus,
  ReceivePoLineInput,
  ReplenishmentNotification,
  ReplenishmentPolicyValues,
  ReplenishmentRequest,
  ReplenishmentRequestStatus,
  ShortageResponse,
  StockoutRow,
  SuggestionAccuracyRow,
  VendorOtifRow,
} from '../types/replenishment';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

async function parse<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${fallback} (${res.status})`);
  return body;
}

export async function getShortage(signal?: AbortSignal): Promise<ShortageResponse> {
  const res = await fetch(`${BASE_URL}/api/replenishment/shortage?limit=1000`, {
    headers: { ...authHeaders() },
    signal,
    cache: 'no-store',
  });
  return parse(res, 'Could not load the branch shortage');
}

export async function createReplenishmentRequest(
  input: CreateReplenishmentRequestInput,
): Promise<{ ok: boolean; duplicate: boolean; request: ReplenishmentRequest }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/requests`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': input.idempotencyKey,
      ...authHeaders(),
    },
    body: JSON.stringify(input),
  });
  return parse(res, 'Could not submit the replenishment request');
}

export async function listReplenishmentRequests(
  status: ReplenishmentRequestStatus | 'all' = 'all',
): Promise<ReplenishmentRequest[]> {
  const params = new URLSearchParams({ status });
  const res = await fetch(`${BASE_URL}/api/replenishment/requests?${params.toString()}`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ requests: ReplenishmentRequest[] }>(
    res,
    'Could not load replenishment requests',
  );
  return body.requests;
}

export async function getReplenishmentRequest(id: string): Promise<ReplenishmentRequest> {
  const res = await fetch(`${BASE_URL}/api/replenishment/requests/${encodeURIComponent(id)}`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ request: ReplenishmentRequest }>(
    res,
    'Could not load the replenishment request',
  );
  return body.request;
}

export async function cancelReplenishmentRequest(
  id: string,
): Promise<{ ok: boolean; alreadyCancelled: boolean; request: ReplenishmentRequest }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/requests/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({}),
  });
  return parse(res, 'Could not cancel the replenishment request');
}

// Phase 2 (HQ, administrator-only on the server).
export async function listHqRequests(
  status: ReplenishmentRequestStatus | 'all' = 'all',
  branchId?: string,
): Promise<ReplenishmentRequest[]> {
  const params = new URLSearchParams({ status });
  if (branchId) params.set('branchId', branchId);
  const res = await fetch(`${BASE_URL}/api/replenishment/hq/requests?${params.toString()}`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ requests: ReplenishmentRequest[] }>(res, 'Could not load branch requests');
  return body.requests;
}

export async function approveReplenishmentRequest(
  id: string,
  lines: ApproveLineInput[],
  note?: string | null,
  rowVersion?: number | null,
): Promise<{ ok: boolean; alreadyDecided: boolean; request: ReplenishmentRequest }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/requests/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ lines, note: note ?? null, rowVersion: rowVersion ?? null }),
  });
  return parse(res, 'Could not approve the replenishment request');
}

export async function rejectReplenishmentRequest(
  id: string,
  note: string,
): Promise<{ ok: boolean; alreadyDecided: boolean; request: ReplenishmentRequest }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/requests/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ note }),
  });
  return parse(res, 'Could not reject the replenishment request');
}

export async function getConsolidation(includePending: boolean): Promise<ConsolidationResponse> {
  const res = await fetch(
    `${BASE_URL}/api/replenishment/hq/consolidation?includePending=${includePending ? '1' : '0'}`,
    { headers: { ...authHeaders() }, cache: 'no-store' },
  );
  return parse(res, 'Could not build the consolidation plan');
}

export async function createPurchaseOrders(
  lines: Array<{ itemId: string; itemRowId: string; orderedQty: number }>,
  expectedDate?: string | null,
): Promise<PurchaseOrder[]> {
  const res = await fetch(`${BASE_URL}/api/replenishment/hq/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ lines, expectedDate: expectedDate ?? null }),
  });
  const body = await parse<{ ok: boolean; orders: PurchaseOrder[] }>(res, 'Could not create purchase orders');
  return body.orders;
}

export async function listPurchaseOrders(
  status: PurchaseOrderStatus | 'all' = 'all',
): Promise<PurchaseOrder[]> {
  const params = new URLSearchParams({ status });
  const res = await fetch(`${BASE_URL}/api/replenishment/hq/orders?${params.toString()}`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ orders: PurchaseOrder[] }>(res, 'Could not load purchase orders');
  return body.orders;
}

export async function sendPurchaseOrder(
  id: string,
): Promise<{ ok: boolean; alreadySent: boolean; order: PurchaseOrder }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/hq/orders/${encodeURIComponent(id)}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({}),
  });
  return parse(res, 'Could not send the purchase order');
}

// Phase 3: allocation + receiving.
export async function getAllocationPreview(): Promise<AllocationPreview> {
  const res = await fetch(`${BASE_URL}/api/replenishment/hq/allocation/preview`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  return parse(res, 'Could not build the allocation preview');
}

export interface CreatedAllocationTransfer {
  id: string;
  transferNo: string;
  toBranchId: string;
  sourceRequestId: string;
  lineCount: number;
  totalQty: number;
}

export async function confirmAllocation(
  decisions: Array<{ requestLineId: string; qtyBase: number }>,
): Promise<{ transfers: CreatedAllocationTransfer[] }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/hq/allocation/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ decisions }),
  });
  return parse(res, 'Could not confirm the allocation');
}

export async function receivePurchaseOrder(
  poId: string,
  lines: ReceivePoLineInput[],
): Promise<{ ok: boolean; order: PurchaseOrder }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/hq/orders/${encodeURIComponent(poId)}/receive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ lines }),
  });
  return parse(res, 'Could not receive the purchase order');
}

export async function confirmRequestReceipt(
  id: string,
): Promise<{ ok: boolean; request: ReplenishmentRequest }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/requests/${encodeURIComponent(id)}/receive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({}),
  });
  return parse(res, 'Could not confirm receipt');
}

// Phase 4: policies, reports, notifications.
export async function getPolicies(): Promise<PolicyDto[]> {
  const res = await fetch(`${BASE_URL}/api/replenishment/policies`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ policies: PolicyDto[] }>(res, 'Could not load replenishment policies');
  return body.policies;
}

export async function upsertPolicy(input: {
  scopeType: string;
  scopeId?: string | null;
  values: Partial<ReplenishmentPolicyValues>;
}): Promise<PolicyDto> {
  const res = await fetch(`${BASE_URL}/api/replenishment/policies`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ scopeType: input.scopeType, scopeId: input.scopeId ?? null, ...input.values }),
  });
  const body = await parse<{ ok: boolean; policy: PolicyDto }>(res, 'Could not save the replenishment policy');
  return body.policy;
}

export async function getEffectivePolicy(branchId?: string): Promise<ReplenishmentPolicyValues> {
  const params = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  const res = await fetch(`${BASE_URL}/api/replenishment/policies/effective${params}`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ branchId: string; policy: ReplenishmentPolicyValues }>(
    res,
    'Could not resolve the effective policy',
  );
  return body.policy;
}

export async function getFillRate(): Promise<{ rows: FillRateRow[]; totals: Omit<FillRateRow, 'branchId'> }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/reports/fill-rate`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  return parse(res, 'Could not build the fill-rate report');
}

export async function getCycleTime(): Promise<CycleTimeReport> {
  const res = await fetch(`${BASE_URL}/api/replenishment/reports/cycle-time`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  return parse(res, 'Could not build the cycle-time report');
}

export async function getStockouts(branchId?: string): Promise<StockoutRow[]> {
  const params = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  const res = await fetch(`${BASE_URL}/api/replenishment/reports/stockouts${params}`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ rows: StockoutRow[] }>(res, 'Could not build the stockout report');
  return body.rows;
}

export async function getVendorOtif(): Promise<{
  rows: VendorOtifRow[];
  totals: Omit<VendorOtifRow, 'vendorId' | 'vendorNo' | 'vendorNameEn'>;
}> {
  const res = await fetch(`${BASE_URL}/api/replenishment/reports/vendor-otif`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  return parse(res, 'Could not build the vendor OTIF report');
}

export async function getSuggestionAccuracy(): Promise<{
  rows: SuggestionAccuracyRow[];
  totals: Omit<SuggestionAccuracyRow, 'branchId'>;
}> {
  const res = await fetch(`${BASE_URL}/api/replenishment/reports/suggestion-accuracy`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  return parse(res, 'Could not build the suggestion accuracy report');
}

export async function getNotifications(): Promise<ReplenishmentNotification[]> {
  const res = await fetch(`${BASE_URL}/api/replenishment/notifications`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  const body = await parse<{ generatedAt: string; items: ReplenishmentNotification[] }>(
    res,
    'Could not load notifications',
  );
  return body.items;
}

// Phase 5: external notification settings + test/dispatch.
export async function getNotifySettings(): Promise<NotifySettingsView> {
  const res = await fetch(`${BASE_URL}/api/replenishment/notifications/settings`, {
    headers: { ...authHeaders() },
    cache: 'no-store',
  });
  return parse(res, 'Could not load notification settings');
}

export async function updateNotifySettings(
  settings: NotifySettingsUpdate,
): Promise<NotifySettingsView> {
  const res = await fetch(`${BASE_URL}/api/replenishment/notifications/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(settings),
  });
  const body = await parse<{ ok: boolean; settings: NotifySettingsView }>(
    res,
    'Could not save notification settings',
  );
  return body.settings;
}

export async function testNotifyChannel(channel: NotifyChannel): Promise<{ ok: boolean }> {
  const res = await fetch(`${BASE_URL}/api/replenishment/notifications/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ channel }),
  });
  return parse(res, 'Test notification failed');
}

export async function dispatchNotificationsNow(): Promise<{
  sent: number;
  skipped: number;
  failed: number;
}> {
  const res = await fetch(`${BASE_URL}/api/replenishment/notifications/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({}),
  });
  return parse(res, 'Could not dispatch notifications');
}
