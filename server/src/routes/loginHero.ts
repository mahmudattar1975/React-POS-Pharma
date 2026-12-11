// Phase 5b: administrator-uploaded login hero image, stored per company on the server.
//
// The login screen is reachable before authentication, so reads (meta + file) are public
// branding assets mounted before requireAuth in index.ts; writes are admin-only. The file lives
// next to the other tenant settings (server/data/<companyId>/login-hero.<ext>) and replaces the
// bundled default (public/images/login-hero.jpg) whenever present — delete to fall back.
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Request, Response } from 'express';
import { tenantOf, type TenantContext } from '../tenant.js';
import { resolveTenant, resolveTenantFile } from '../store/tenantFile.js';
import { RequestError } from '../validation/common.js';

const EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;
const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
const MAX_IMAGE_BYTES = 1_500_000;

interface HeroFile {
  file: string;
  ext: string;
  mtimeMs: number;
  size: number;
}

async function findHeroFile(tenant: TenantContext): Promise<HeroFile | null> {
  const { file } = resolveTenantFile(tenant, 'login-hero', 'LOGIN_HERO_FILE');
  const dir = path.dirname(file);
  for (const ext of EXTENSIONS) {
    const candidate = path.join(dir, `login-hero${ext}`);
    try {
      const info = await stat(candidate);
      return { file: candidate, ext, mtimeMs: info.mtimeMs, size: info.size };
    } catch {
      // try the next extension
    }
  }
  return null;
}

export async function handleGetLoginHeroMeta(_req: Request, res: Response): Promise<void> {
  try {
    const { tenant } = resolveTenant(undefined);
    const hero = await findHeroFile(tenant);
    res.set('Cache-Control', 'no-store');
    res.json(
      hero
        ? { exists: true, version: Math.floor(hero.mtimeMs), contentType: CONTENT_TYPES[hero.ext] }
        : { exists: false, version: null, contentType: null },
    );
  } catch {
    res.status(502).json({ error: 'Could not load login image info.' });
  }
}

export async function handleGetLoginHero(req: Request, res: Response): Promise<void> {
  try {
    const { tenant } = resolveTenant(undefined);
    const hero = await findHeroFile(tenant);
    if (!hero) {
      res.status(404).json({ error: 'No custom login image.' });
      return;
    }
    const etag = `"${Math.floor(hero.mtimeMs)}-${hero.size}"`;
    res.set('ETag', etag);
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('Content-Type', CONTENT_TYPES[hero.ext] ?? 'application/octet-stream');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.sendFile(hero.file);
  } catch {
    res.status(502).json({ error: 'Could not load the login image.' });
  }
}

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/;

export async function handlePutLoginHero(req: Request, res: Response): Promise<void> {
  try {
    const tenant = tenantOf(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl : '';
    const match = DATA_URL.exec(dataUrl);
    if (!match) {
      throw new RequestError(400, '`imageDataUrl` must be a base64 JPEG/PNG/WebP data URL.');
    }
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new RequestError(400, 'Image must be between 1 byte and 1.5 MB after decoding.');
    }
    const ext = match[1] === 'png' ? '.png' : match[1] === 'webp' ? '.webp' : '.jpg';
    const { file } = resolveTenantFile(tenant, 'login-hero', 'LOGIN_HERO_FILE');
    const dir = path.dirname(file);
    await mkdir(dir, { recursive: true });
    // Replace any previous variant, then atomically move the new file into place.
    for (const other of EXTENSIONS) {
      if (other !== ext) await unlink(path.join(dir, `login-hero${other}`)).catch(() => undefined);
    }
    const target = path.join(dir, `login-hero${ext}`);
    const temp = path.join(dir, `.login-hero-${randomUUID()}.tmp`);
    await writeFile(temp, buffer);
    await rename(temp, target);
    const hero = await findHeroFile(tenant);
    res.json({ ok: true, version: hero ? Math.floor(hero.mtimeMs) : null, bytes: buffer.length });
  } catch (err) {
    if (err instanceof RequestError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(502).json({ error: 'Could not save the login image.' });
  }
}

export async function handleDeleteLoginHero(req: Request, res: Response): Promise<void> {
  try {
    const tenant = tenantOf(req);
    const { file } = resolveTenantFile(tenant, 'login-hero', 'LOGIN_HERO_FILE');
    const dir = path.dirname(file);
    for (const ext of EXTENSIONS) {
      await unlink(path.join(dir, `login-hero${ext}`)).catch(() => undefined);
    }
    res.json({ ok: true, exists: false });
  } catch {
    res.status(502).json({ error: 'Could not remove the login image.' });
  }
}
