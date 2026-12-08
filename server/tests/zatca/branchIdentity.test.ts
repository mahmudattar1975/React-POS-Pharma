// Phase 4.1 (Governance §14): a branch may carry its own VAT/CR pair. The signed UBL document and
// the CSR must describe the identity that actually owns the invoice, so the branch pair overrides
// the stored company pair - but only when BOTH fields are complete and well formed. An incomplete
// branch row must fall back to the company identity, and the lookup must stay scoped to the verified
// tenant so one branch can never lend its registration to another.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SellerIdentity } from '../../src/store/identity.js';
import type { TenantContext } from '../../src/tenant.js';

const { branchFindFirst } = vi.hoisted(() => ({ branchFindFirst: vi.fn() }));

// settings.ts imports the singleton Prisma client at module load; replace it with the lookup double.
vi.mock('../../src/db/prisma.js', () => ({
  prisma: { branch: { findFirst: branchFindFirst } },
}));

const { branchRegistrationComplete, resolveSellerForBranch, resolveSellerForTenant } = await import(
  '../../src/zatca/branchIdentity.js'
);
const { getZatcaSettings } = await import('../../src/zatca/settings.js');
const { saveIdentity } = await import('../../src/store/identity.js');

const COMPANY: SellerIdentity = {
  nameEn: 'Company Pharmacy',
  nameAr: 'صيدلية الشركة',
  vatNumber: '300000000000003',
  crNumber: '1010101010',
  street: 'King Fahd Road',
  city: 'Riyadh',
  postalCode: '12345',
  district: 'Al Olaya',
  country: 'SA',
  organizationUnit: 'Head Office',
  industry: 'Pharmacy Retail',
};

const TENANT: TenantContext = { companyId: `zatca-branch-${process.pid}`, branchId: 'br-1' };

let dir = '';
let previousStateFile: string | undefined;

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'zatca-branch-'));
  previousStateFile = process.env.ZATCA_STATE_FILE;
  process.env.ZATCA_STATE_FILE = path.join(dir, 'zatca-state.json');
  await saveIdentity(
    {
      seller: COMPANY,
      device: {
        terminalNo: 1,
        solutionName: 'PharmacyApp',
        solutionRelease: '1.0',
        egUuid: '11111111-1111-4111-8111-111111111111',
        invoiceType: '0100',
      },
    },
    TENANT,
  );
});

afterAll(async () => {
  if (previousStateFile === undefined) delete process.env.ZATCA_STATE_FILE;
  else process.env.ZATCA_STATE_FILE = previousStateFile;
  await rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
  branchFindFirst.mockReset();
  branchFindFirst.mockResolvedValue(null);
});

describe('branch seller resolution rule', () => {
  it('treats only a valid VAT and CR pair as a complete branch registration', () => {
    expect(branchRegistrationComplete({ id: 'br-1', vatNumber: '300000000000003', crNumber: '1010101010' })).toBe(true);
    expect(branchRegistrationComplete({ id: 'br-1', vatNumber: '300000000000003', crNumber: '' })).toBe(false);
    expect(branchRegistrationComplete({ id: 'br-1', vatNumber: '123', crNumber: '1010101010' })).toBe(false);
    expect(branchRegistrationComplete(null)).toBe(false);
  });

  it('overrides VAT/CR while keeping the company legal name and address', () => {
    const resolved = resolveSellerForBranch(COMPANY, {
      id: 'br-1',
      vatNumber: '300000000000103',
      crNumber: '2020202020',
    });

    expect(resolved.source).toBe('branch');
    expect(resolved.branchId).toBe('br-1');
    expect(resolved.missing).toEqual([]);
    expect(resolved.seller).toEqual({
      ...COMPANY,
      vatNumber: '300000000000103',
      crNumber: '2020202020',
    });
    // The branch master has no address, so the document must not invent one.
    expect(resolved.seller.nameEn).toBe(COMPANY.nameEn);
    expect(resolved.seller.city).toBe(COMPANY.city);
  });

  it('keeps the company identity and reports the exact missing fields for a half-filled branch', () => {
    const resolved = resolveSellerForBranch(COMPANY, {
      id: 'br-1',
      vatNumber: '300000000000103',
      crNumber: '12',
    });

    expect(resolved.source).toBe('company');
    expect(resolved.branchId).toBe('br-1');
    expect(resolved.missing).toEqual(['CR number']);
    expect(resolved.seller).toBe(COMPANY);
  });

  it('rejects a VAT that does not follow the ZATCA shape even when it is 15 digits', () => {
    const resolved = resolveSellerForBranch(COMPANY, {
      id: 'br-1',
      vatNumber: '100000000000001',
      crNumber: '2020202020',
    });
    expect(resolved.source).toBe('company');
    expect(resolved.missing).toEqual(['VAT number']);
  });
});

describe('branch seller lookup scoping', () => {
  it('queries the verified company + terminal branch and never another branch', async () => {
    const db = {
      branch: {
        findFirst: vi.fn(async () => ({
          id: 'br-1',
          vatNumber: '300000000000103',
          crNumber: '2020202020',
        })),
      },
    };

    const resolved = await resolveSellerForTenant(COMPANY, db, TENANT);

    expect(db.branch.findFirst).toHaveBeenCalledWith({
      where: { id: 'br-1', companyId: TENANT.companyId },
      select: { id: true, vatNumber: true, crNumber: true },
    });
    expect(resolved.source).toBe('branch');
    expect(resolved.seller.vatNumber).toBe('300000000000103');
  });

  it('does not inherit a registration when the scoped lookup finds nothing', async () => {
    const db = {
      branch: {
        // The requested branch exists, but under another company: the scoped query must not see it.
        findFirst: vi.fn(async ({ where }: { where: { id: string; companyId: string } }) =>
          where.companyId === 'other-company' ? { id: where.id, vatNumber: '300000000000103', crNumber: '2020202020' } : null,
        ),
      },
    };

    const resolved = await resolveSellerForTenant(COMPANY, db, TENANT);
    expect(resolved.source).toBe('company');
    expect(resolved.seller).toBe(COMPANY);
  });

  it('falls back to the company identity when the database is unavailable or the tenant is incomplete', async () => {
    const broken = { branch: { findFirst: vi.fn(async () => { throw new Error('offline'); }) } };
    expect((await resolveSellerForTenant(COMPANY, broken, TENANT)).source).toBe('company');

    const db = { branch: { findFirst: vi.fn(async () => null) } };
    const incompleteTenant: TenantContext = { companyId: TENANT.companyId, branchId: '' };
    expect((await resolveSellerForTenant(COMPANY, db, incompleteTenant)).source).toBe('company');
    expect(db.branch.findFirst).not.toHaveBeenCalled();
  });
});

describe('ZATCA settings report the effective seller source', () => {
  afterEach(() => {
    branchFindFirst.mockReset();
    branchFindFirst.mockResolvedValue(null);
  });

  it('reports the branch as the effective identity when its VAT/CR pair is complete', async () => {
    branchFindFirst.mockResolvedValue({
      id: 'br-1',
      vatNumber: '300000000000103',
      crNumber: '2020202020',
    });

    const settings = await getZatcaSettings(TENANT);
    expect(settings.branchIdentity).toMatchObject({ source: 'branch', branchId: 'br-1', missing: [] });
    // The editable company fields are unchanged; the panel labels them as inherited.
    expect(settings.seller.vatNumber).toBe(COMPANY.vatNumber);
    expect(settings.seller.crNumber).toBe(COMPANY.crNumber);
  });

  it('reports the company fallback with the missing branch fields when the pair is incomplete', async () => {
    branchFindFirst.mockResolvedValue({ id: 'br-1', vatNumber: '', crNumber: '2020202020' });

    const settings = await getZatcaSettings(TENANT);
    expect(settings.branchIdentity.source).toBe('company');
    expect(settings.branchIdentity.missing).toEqual(['VAT number']);
  });
});
