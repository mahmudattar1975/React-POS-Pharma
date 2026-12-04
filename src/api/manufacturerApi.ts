// Shared manufacturer / company master. SQL is authoritative; the browser keeps a persisted copy
// so the Item Master and the Manufacturers screen stay usable offline (same policy as the Brands
// master). The rows come back with their numeric ids plus the MN### company code and the legacy
// numeric aliases, so an item written before the code migration still resolves to the same company.
import type { Manufacturer } from '../types/manufacturer';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

export async function getManufacturers(signal?: AbortSignal): Promise<Manufacturer[]> {
  const res = await fetch(`${BASE_URL}/api/manufacturers`, { cache: 'no-store', signal, headers: authHeaders() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Manufacturer master sync failed (${res.status})`);
  const rows = Array.isArray(body?.manufacturers) ? body.manufacturers : [];
  return rows.map((row: {
    manufacturerId: number;
    companyNo: string;
    nameAr: string;
    nameEn: string;
    details: string | null;
    isActive: boolean;
    updatedAt: string | null;
    legacyCodes: Array<{ legacyCode: string }>;
  }) => ({
    id: `mfr-${row.manufacturerId}`,
    companyNo: row.companyNo,
    legacyCodes: row.legacyCodes.map((code) => code.legacyCode),
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    details: row.details ?? undefined,
    isActive: row.isActive,
    updatedAt: row.updatedAt ?? undefined,
  }));
}
