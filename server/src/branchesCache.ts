import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_BRANCHES, type BranchRecord } from './branches.js';

// Last known good branch list, persisted on this PC. The in-code DEFAULT_BRANCHES only knows
// the four seeded branches, so a branch added from Settings (e.g. PH001) used to be unnamed
// offline: /api/context then synthesised a wrong code from the id and invoices printed the
// wrong prefix. Every successful database read rewrites this cache; when the database is
// unreachable the cache (not the seed) is the fallback list.
const CACHE_PATH = resolve(process.cwd(), 'config', 'branches-cache.json');

interface BranchesCacheFile {
  savedAt?: string;
  branches?: unknown;
}

function isBranchRecord(value: unknown): value is BranchRecord {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && row.id.trim() !== '' && typeof row.code === 'string' && row.code.trim() !== '';
}

/** The cached branch list, or null when the file is missing/corrupt/empty. Never throws. */
export function loadBranchesCache(path: string = CACHE_PATH): BranchRecord[] | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as BranchesCacheFile;
    const rows = Array.isArray(parsed.branches) ? parsed.branches.filter(isBranchRecord) : [];
    return rows.length ? rows : null;
  } catch {
    return null;
  }
}

/**
 * Persist the latest database branch list. Best-effort by design: a read-only config folder
 * must never turn a successful GET /api/branches into a failure.
 */
export function saveBranchesCache(branches: BranchRecord[], path: string = CACHE_PATH): boolean {
  try {
    const rows = branches.filter(isBranchRecord).map((b) => ({
      id: b.id,
      code: b.code,
      companyId: (b as BranchRecord & { companyId?: string }).companyId ?? undefined,
      nameEn: b.nameEn,
      nameAr: b.nameAr,
      address: b.address ?? null,
      phone: b.phone ?? null,
      vatNumber: b.vatNumber ?? null,
      crNumber: b.crNumber ?? null,
      glnNo: b.glnNo ?? null,
      costCenterId: b.costCenterId ?? null,
      isActive: b.isActive !== false,
      ...(b.createdAt ? { createdAt: b.createdAt instanceof Date ? b.createdAt.toISOString() : String(b.createdAt) } : {}),
    }));
    if (!rows.length) return false;
    writeFileSync(path, `${JSON.stringify({ savedAt: new Date().toISOString(), branches: rows }, null, 2)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

/** Offline fallback order: last known database list first, in-code seed last. */
export function fallbackBranches(path: string = CACHE_PATH): BranchRecord[] {
  return loadBranchesCache(path) ?? DEFAULT_BRANCHES;
}
