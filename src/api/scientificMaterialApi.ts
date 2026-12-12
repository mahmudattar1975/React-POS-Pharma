// Shared scientific-materials master + item links. SQL is authoritative; the browser keeps a
// persisted copy (scientificMaterialStore) so the masters screen and item form stay usable offline.
import type {
  ScientificMaterial, ScientificMaterialItem, ScientificMaterialLinkDetail,
} from '../types/scientificMaterial';
import { authHeaders } from './authHeaders';
import { getMaster, patchMaster, postMaster, type MasterWritePayload } from './masterRequest';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

export interface ScientificMaterialWritePayload extends MasterWritePayload {
  description?: string | null;
}

export async function getScientificMaterials(signal?: AbortSignal): Promise<ScientificMaterial[]> {
  const res = await fetch(`${BASE_URL}/api/scientific-materials`, { cache: 'no-store', signal, headers: authHeaders() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Scientific materials sync failed (${res.status})`);
  return getMaster<ScientificMaterial>(body, 'materials');
}

// Server-side search for the item form's material picker (code / English / Arabic name).
export async function searchScientificMaterials(q: string, signal?: AbortSignal): Promise<ScientificMaterial[]> {
  const params = new URLSearchParams({ q, activeOnly: '1', page: '1', pageSize: '20' });
  const res = await fetch(`${BASE_URL}/api/scientific-materials?${params}`, { cache: 'no-store', signal, headers: authHeaders() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Scientific material search failed (${res.status})`);
  return getMaster<ScientificMaterial>(body, 'materials');
}

export function createScientificMaterial(payload: ScientificMaterialWritePayload): Promise<ScientificMaterial> {
  return postMaster<ScientificMaterial>(`${BASE_URL}/api/scientific-materials`, payload, 'material');
}

export function updateScientificMaterial(id: number, payload: ScientificMaterialWritePayload): Promise<ScientificMaterial> {
  return patchMaster<ScientificMaterial>(`${BASE_URL}/api/scientific-materials`, id, payload, 'material');
}

export async function getItemScientificMaterials(itemId: string): Promise<ScientificMaterialLinkDetail[]> {
  const res = await fetch(`${BASE_URL}/api/items/${encodeURIComponent(itemId)}/scientific-materials`, {
    cache: 'no-store', headers: authHeaders(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Item scientific materials load failed (${res.status})`);
  return getMaster<ScientificMaterialLinkDetail>(body, 'links');
}

export async function getItemsByMaterial(materialId: number): Promise<ScientificMaterialItem[]> {
  const res = await fetch(`${BASE_URL}/api/scientific-materials/${materialId}/items`, {
    cache: 'no-store', headers: authHeaders(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Items by material load failed (${res.status})`);
  return getMaster<ScientificMaterialItem>(body, 'items');
}
