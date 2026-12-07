// Client for the hardware endpoints on the local dotnet-pos service (Controllers/HardwareController.cs).
// The browser never touches a device: it asks the local service, which owns the printer/terminal
// drivers and writes the audit trail.
import { useAuthStore } from '../store/authStore';
import type {
  CustomerDisplayResult, DrawerResult, HardwareSettings, HardwareStatus, TerminalResult, TerminalStatusResult,
} from '../types/hardware';

const BASE_URL = import.meta.env.VITE_POS_API_URL ?? 'http://localhost:5000';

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
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = typeof body === 'string' ? body : body?.message ?? body?.title;
    throw new Error(message ?? `Hardware request ${path} failed (${res.status})`);
  }
  return body as T;
}

export function getHardwareStatus(): Promise<HardwareStatus> {
  return request<HardwareStatus>('/Hardware/Status');
}

export function getHardwareSettings(): Promise<HardwareSettings> {
  return request<HardwareSettings>('/Hardware/Settings');
}

export function saveHardwareSettings(settings: HardwareSettings): Promise<HardwareSettings> {
  return request<HardwareSettings>('/Hardware/Settings', { method: 'PUT', body: JSON.stringify(settings) });
}

export function openCashDrawer(reason: string): Promise<DrawerResult> {
  return request<DrawerResult>('/Hardware/OpenDrawer', { method: 'POST', body: JSON.stringify({ reason }) });
}

export function terminalSale(input: {
  amount: number;
  currency: string;
  reference: string;
  cardNetwork?: string;
}): Promise<TerminalResult> {
  return request<TerminalResult>('/Hardware/TerminalSale', { method: 'POST', body: JSON.stringify(input) });
}

export function terminalCancel(reference: string): Promise<TerminalResult> {
  return request<TerminalResult>('/Hardware/TerminalCancel', { method: 'POST', body: JSON.stringify({ reference }) });
}

export function terminalStatus(reference: string): Promise<TerminalStatusResult> {
  return request<TerminalStatusResult>(`/Hardware/TerminalStatus?reference=${encodeURIComponent(reference)}`);
}

export function showCustomerDisplay(line1: string, line2 = ''): Promise<CustomerDisplayResult> {
  return request<CustomerDisplayResult>('/Hardware/ShowCustomerDisplay', {
    method: 'POST',
    body: JSON.stringify({ line1, line2 }),
  });
}
