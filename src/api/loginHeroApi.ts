import { authHeaders } from './authHeaders';

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

async function parse<T>(res: Response, fallback: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${fallback} (${res.status})`);
  return body;
}

export interface LoginHeroMeta {
  exists: boolean;
  version: number | null;
  contentType: string | null;
}

/** Public meta for the admin-uploaded login hero (no auth needed — the login screen uses it). */
export async function getLoginHeroMeta(signal?: AbortSignal): Promise<LoginHeroMeta> {
  const res = await fetch(`${BASE_URL}/api/settings/login-hero/meta`, { cache: 'no-store', signal });
  return parse(res, 'Could not load login image info');
}

export function loginHeroUrl(version: number): string {
  return `${BASE_URL}/api/settings/login-hero?v=${version}`;
}

/** Admin only. `imageDataUrl` is a JPEG/PNG/WebP data URL produced by the settings panel. */
export async function uploadLoginHero(imageDataUrl: string): Promise<{ ok: boolean; version: number | null }> {
  const res = await fetch(`${BASE_URL}/api/settings/login-hero`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ imageDataUrl }),
  });
  return parse(res, 'Could not save the login image');
}

export async function deleteLoginHero(): Promise<{ ok: boolean }> {
  const res = await fetch(`${BASE_URL}/api/settings/login-hero`, {
    method: 'DELETE',
    headers: { ...authHeaders() },
  });
  return parse(res, 'Could not remove the login image');
}
