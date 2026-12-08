import type {
  StockTransfer,
  StockTransferInput,
  StockTransferStatus,
} from '../types/stockTransfer';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

async function parse<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${fallback} (${res.status})`);
  return body;
}

export async function createStockTransfer(
  input: StockTransferInput,
): Promise<{ ok: boolean; duplicate: boolean; transfer: StockTransfer }> {
  const res = await fetch(`${BASE_URL}/api/stock-transfers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(input),
  });
  return parse(res, 'Could not create the stock transfer');
}

export async function listStockTransfers(
  status: StockTransferStatus | 'all' = 'all',
): Promise<StockTransfer[]> {
  const params = new URLSearchParams({ status });
  const res = await fetch(`${BASE_URL}/api/stock-transfers?${params.toString()}`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
  });
  const body = await parse<{ transfers: StockTransfer[] }>(res, 'Could not load stock transfers');
  return body.transfers;
}

export async function approveStockTransfer(
  id: string,
  decisionNote?: string,
): Promise<{ ok: boolean; alreadyApproved: boolean; transfer: StockTransfer }> {
  const res = await fetch(`${BASE_URL}/api/stock-transfers/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ decisionNote: decisionNote ?? null }),
  });
  return parse(res, 'Could not approve the stock transfer');
}

export async function rejectStockTransfer(
  id: string,
  decisionNote?: string,
): Promise<{ ok: boolean; alreadyRejected: boolean; transfer: StockTransfer }> {
  const res = await fetch(`${BASE_URL}/api/stock-transfers/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ decisionNote: decisionNote ?? null }),
  });
  return parse(res, 'Could not reject the stock transfer');
}

export async function cancelStockTransfer(
  id: string,
): Promise<{ ok: boolean; alreadyCancelled: boolean; transfer: StockTransfer }> {
  const res = await fetch(`${BASE_URL}/api/stock-transfers/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({}),
  });
  return parse(res, 'Could not cancel the stock transfer');
}
