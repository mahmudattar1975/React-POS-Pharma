// Phase 4.2 (Governance §14): the RSD GLN identifies the physical pharmacy location, so the branch
// master wins when it holds a valid 13-digit GS1 number. Everything else (username/password,
// environment, endpoints) stays the company-wide stored credential. Saving any other setting while a
// branch GLN is active must not copy the branch value into the company store, otherwise another
// branch without its own GLN would start reporting under the wrong location.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyBranchGln, loadBranchGln, normalizeBranchGln } from '../../src/rsd/branchGln.js';
import { getRsdConfig, type RsdConfig } from '../../src/rsd/config.js';
import { getRsdSettingsView, updateRsdSettings } from '../../src/rsd/settings.js';
import { readSecretJson } from '../../src/store/secretFile.js';
import type { TenantContext } from '../../src/tenant.js';

const TENANT: TenantContext = { companyId: `rsd-branch-${process.pid}`, branchId: 'br-1' };
const COMPANY_GLN = '6286479000015';
const BRANCH_GLN = '6286479000099';

let dir = '';

const TOUCHED = [
  'RSD_MODE',
  'RSD_ENV',
  'RSD_TEST_GLN',
  'RSD_TEST_USERNAME',
  'RSD_TEST_PASSWORD',
  'RSD_TEST_SALE_URL',
  'RSD_TEST_CANCEL_URL',
  'RSD_SETTINGS_FILE',
  'SECURE_STORE_KEY',
] as const;
const saved: Record<string, string | undefined> = {};
for (const key of TOUCHED) saved[key] = process.env[key];

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'rsd-branch-'));
  process.env.RSD_MODE = 'mock';
  process.env.RSD_ENV = 'test';
  process.env.RSD_TEST_GLN = COMPANY_GLN;
  process.env.RSD_TEST_USERNAME = 'company-user';
  process.env.RSD_TEST_PASSWORD = 'company-password';
  process.env.RSD_TEST_SALE_URL = 'http://rsd-test/sale';
  process.env.RSD_TEST_CANCEL_URL = 'http://rsd-test/cancel';
  process.env.RSD_SETTINGS_FILE = path.join(dir, 'rsd-settings.json');
  process.env.SECURE_STORE_KEY = randomBytes(32).toString('base64');
});

afterEach(async () => {
  for (const key of TOUCHED) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await rm(dir, { recursive: true, force: true });
});

function config(): RsdConfig {
  return {
    ...getRsdConfig(),
    gln: COMPANY_GLN,
    username: 'company-user',
    password: 'company-password',
    saleUrl: 'http://rsd-test/sale',
    cancelUrl: 'http://rsd-test/cancel',
  };
}

describe('branch GLN rule', () => {
  it('accepts only 13-digit GS1 numbers and strips formatting', () => {
    expect(normalizeBranchGln(BRANCH_GLN)).toBe(BRANCH_GLN);
    expect(normalizeBranchGln('628 6479 000099')).toBe(BRANCH_GLN);
    expect(normalizeBranchGln('628647900099')).toBeNull(); // 12 digits
    expect(normalizeBranchGln('62864790000991')).toBeNull(); // 14 digits
    expect(normalizeBranchGln('')).toBeNull();
    expect(normalizeBranchGln(null)).toBeNull();
    expect(normalizeBranchGln(6286479000099)).toBeNull();
  });

  it('overrides only the GLN and keeps the verified company credentials/endpoints', () => {
    const base = config();
    const effective = applyBranchGln(base, BRANCH_GLN);
    expect(effective.gln).toBe(BRANCH_GLN);
    expect(effective.username).toBe(base.username);
    expect(effective.password).toBe(base.password);
    expect(effective.environment).toBe(base.environment);
    expect(effective.saleUrl).toBe(base.saleUrl);
    expect(effective.cancelUrl).toBe(base.cancelUrl);
  });

  it('leaves the config untouched when the branch has no valid GLN', () => {
    const base = config();
    expect(applyBranchGln(base, null)).toBe(base);
    expect(applyBranchGln(base, 'not-a-gln')).toBe(base);
  });

  it('looks the GLN up under the verified company + terminal branch only', async () => {
    const db = { branch: { findFirst: vi.fn(async () => ({ glnNo: BRANCH_GLN })) } };
    expect(await loadBranchGln(db, TENANT)).toBe(BRANCH_GLN);
    expect(db.branch.findFirst).toHaveBeenCalledWith({
      where: { id: 'br-1', companyId: TENANT.companyId },
      select: { glnNo: true },
    });

    const unscoped = { branch: { findFirst: vi.fn(async () => ({ glnNo: BRANCH_GLN })) } };
    expect(await loadBranchGln(unscoped, { companyId: TENANT.companyId, branchId: '' })).toBeNull();
    expect(unscoped.branch.findFirst).not.toHaveBeenCalled();
  });

  it('keeps the company GLN when the lookup fails or the row is invalid', async () => {
    const broken = { branch: { findFirst: vi.fn(async () => { throw new Error('offline'); }) } };
    expect(await loadBranchGln(broken, TENANT)).toBeNull();
    expect(await loadBranchGln({ branch: { findFirst: vi.fn(async () => ({ glnNo: '123' })) } }, TENANT)).toBeNull();
  });
});

describe('RSD settings with a branch GLN', () => {
  it('shows the branch GLN as read-only and never writes it into the company store', async () => {
    await updateRsdSettings({
      mode: 'mock',
      environment: 'test',
      gln: COMPANY_GLN,
      username: 'company-user',
      password: 'company-password',
    }, TENANT);

    // The panel is open on a branch with its own GLN. A save must preserve the company value,
    // even when the request tries to send a different one.
    const view = await updateRsdSettings({
      mode: 'mock',
      environment: 'test',
      gln: '6286479000088',
      username: 'company-user',
    }, TENANT, BRANCH_GLN);

    expect(view.gln).toBe(BRANCH_GLN);
    expect(view.glnSource).toBe('branch');
    expect(view.username).toBe('company-user');

    const stored = await readSecretJson<{ test: { gln: string } }>(process.env.RSD_SETTINGS_FILE as string);
    expect(stored?.test.gln).toBe(COMPANY_GLN);

    // A terminal whose branch has no GLN of its own still sees the untouched company value.
    const companyView = await getRsdSettingsView(TENANT, null);
    expect(companyView.gln).toBe(COMPANY_GLN);
    expect(companyView.glnSource).toBe('stored');
  });

  it('reports the .env seed as the source when nothing has been saved and no branch GLN exists', async () => {
    const view = await getRsdSettingsView(TENANT, null);
    expect(view.gln).toBe(COMPANY_GLN);
    expect(view.glnSource).toBe('env');
  });
});
