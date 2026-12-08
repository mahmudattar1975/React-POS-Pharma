import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BRANCHES, type BranchRecord } from '../src/branches.js';
import { fallbackBranches, loadBranchesCache, saveBranchesCache } from '../src/branchesCache.js';

// Phase 1 (Governance §13.2 #5): a branch added from Settings must keep its real code in the
// offline fallback. Before the cache, the fallback was the four-row in-code seed, so /api/context
// synthesised `BRPH001` from the id `br-ph001` and invoices printed the wrong prefix offline.
const ph001: BranchRecord = {
  id: 'br-ph001',
  code: 'PH001',
  nameEn: 'Al Shifa Modern Pharmacy',
  nameAr: 'صيدلية الشفاء الحديثة',
  isActive: true,
};

describe('branches cache (offline fallback list)', () => {
  let dir: string;
  let path: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'branches-cache-'));
    path = join(dir, 'branches-cache.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('round-trips a saved branch list', () => {
    expect(saveBranchesCache([ph001], path)).toBe(true);
    const loaded = loadBranchesCache(path);
    expect(loaded).toHaveLength(1);
    expect(loaded?.[0]).toMatchObject({ id: 'br-ph001', code: 'PH001', isActive: true });
  });

  it('prefers the cache over the in-code seed in the fallback', () => {
    saveBranchesCache([ph001], path);
    const fallback = fallbackBranches(path);
    expect(fallback.find((b) => b.id === 'br-ph001')?.code).toBe('PH001');
  });

  it('falls back to the seed when no cache file exists yet', () => {
    expect(loadBranchesCache(path)).toBeNull();
    expect(fallbackBranches(path)).toEqual(DEFAULT_BRANCHES);
  });

  it('ignores a corrupt cache file instead of throwing', () => {
    writeFileSync(path, '{not json', 'utf8');
    expect(loadBranchesCache(path)).toBeNull();
    expect(fallbackBranches(path)).toEqual(DEFAULT_BRANCHES);
  });

  it('refuses to overwrite the cache with an empty list', () => {
    saveBranchesCache([ph001], path);
    expect(saveBranchesCache([], path)).toBe(false);
    expect(loadBranchesCache(path)?.[0].code).toBe('PH001');
  });
});
