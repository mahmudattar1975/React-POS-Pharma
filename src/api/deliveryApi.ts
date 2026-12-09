import type {
  Courier, CourierInput, CourierPatch, CreateDeliveryOrderInput, DeliveryOrder,
  DeliveryOrderStatus, DeliverySettings, UpdateDeliveryOrderPatch,
} from '../types/delivery';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

async function parse<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${fallback} (${res.status})`);
  return body;
}

export async function getDeliverySettings(): Promise<DeliverySettings> {
  const res = await fetch(`${BASE_URL}/api/delivery/settings`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
  });
  const body = await parse<{ settings: DeliverySettings }>(res, 'Could not load delivery settings');
  return body.settings;
}

export async function updateDeliverySettings(settings: DeliverySettings): Promise<DeliverySettings> {
  const res = await fetch(`${BASE_URL}/api/delivery/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(settings),
  });
  const body = await parse<{ settings: DeliverySettings }>(res, 'Could not save delivery settings');
  return body.settings;
}

export async function listCouriers(): Promise<Courier[]> {
  const res = await fetch(`${BASE_URL}/api/delivery/couriers`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
  });
  const body = await parse<{ couriers: Courier[] }>(res, 'Could not load couriers');
  return body.couriers;
}

export async function createCourier(input: CourierInput): Promise<Courier> {
  const res = await fetch(`${BASE_URL}/api/delivery/couriers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(input),
  });
  const body = await parse<{ courier: Courier }>(res, 'Could not create the courier');
  return body.courier;
}

export async function updateCourier(id: string, patch: CourierPatch): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/delivery/couriers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(patch),
  });
  await parse<{ ok: boolean }>(res, 'Could not update the courier');
}

export async function listDeliveryOrders(
  status: DeliveryOrderStatus | 'all' = 'all',
): Promise<DeliveryOrder[]> {
  const params = new URLSearchParams({ status });
  const res = await fetch(`${BASE_URL}/api/delivery/orders?${params.toString()}`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
  });
  const body = await parse<{ orders: DeliveryOrder[] }>(res, 'Could not load delivery orders');
  return body.orders;
}

export async function getDeliveryOrder(id: string): Promise<DeliveryOrder> {
  const res = await fetch(`${BASE_URL}/api/delivery/orders/${encodeURIComponent(id)}`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
  });
  const body = await parse<{ order: DeliveryOrder }>(res, 'Could not load the delivery order');
  return body.order;
}

export async function createDeliveryOrder(
  input: CreateDeliveryOrderInput,
): Promise<{ ok: boolean; duplicate: boolean; order: DeliveryOrder; warnings: string[] }> {
  const res = await fetch(`${BASE_URL}/api/delivery/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(input),
  });
  return parse(res, 'Could not create the delivery order');
}

export async function updateDeliveryOrder(
  id: string,
  patch: UpdateDeliveryOrderPatch,
): Promise<{ ok: boolean; order: DeliveryOrder }> {
  const res = await fetch(`${BASE_URL}/api/delivery/orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(patch),
  });
  return parse(res, 'Could not update the delivery order');
}
