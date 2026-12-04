// Shared purchasing party master (dbo.CustVendor): suppliers (TypeFlag 1) and business customers
// (TypeFlag 2) share one list, exactly like the client's Vendor master used by the Purchases screen.
// SQL is authoritative; the browser keeps its persisted copy so the Purchases screen stays usable while
// offline.
import type { Vendor } from '../types/purchasing';
import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

interface VendorRow {
  vendorId: number;
  vendorNo: string;
  typeFlag: number;
  nameAr: string;
  nameEn: string;
  phone: string;
  vatNumber: string | null;
  category: string | null;
  creditLimit: number | string | null;
  settlementDays: number | null;
  vatType: number | null;
  glnNo: string | null;
  bonusDiscountSetNo: number | null;
  limitationSetNo: number | null;
  notes: string | null;
  isActive: boolean;
  updatedAt: string | null;
}

export async function getVendors(signal?: AbortSignal): Promise<Vendor[]> {
  const res = await fetch(`${BASE_URL}/api/vendors`, { cache: 'no-store', signal, headers: authHeaders() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Vendor master sync failed (${res.status})`);
  const rows = Array.isArray(body?.vendors) ? (body.vendors as VendorRow[]) : [];
  return rows.map((row) => ({
    id: row.typeFlag === 2 ? `pcu-${row.vendorId}` : `ven-${row.vendorId}`,
    typeFlag: row.typeFlag as 1 | 2,
    vendorNo: row.vendorNo,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    phone: row.phone,
    vatNumber: row.vatNumber ?? undefined,
    category: row.category ?? undefined,
    creditLimit: row.creditLimit === null ? undefined : Number(row.creditLimit),
    settlementDays: row.settlementDays ?? undefined,
    vatType: row.vatType ?? undefined,
    glnNo: row.glnNo ?? undefined,
    bonusDiscountSetNo: row.bonusDiscountSetNo ?? undefined,
    limitationSetNo: row.limitationSetNo ?? undefined,
    notes: row.notes ?? undefined,
    isActive: row.isActive,
    updatedAt: row.updatedAt ?? undefined,
  }));
}
