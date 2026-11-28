import { describe, expect, it, vi } from 'vitest';
import { resolveImportMasters, rollbackImportMasters } from '../../src/items/masters.js';
import type { ItemImportInput } from '../../src/items/import.js';

const rows = (vendorNo?: string, manufacturerNo?: string): ItemImportInput[] => [
  { vendorNo, manufacturerNo } as ItemImportInput,
];

function database(options: {
  existingVendors?: Array<Record<string, unknown>>;
  existingManufacturers?: Array<Record<string, unknown>>;
  usedVendorNos?: Array<{ vendorNo: string }>;
  maxCompanyNo?: number | null;
} = {}) {
  const vendorFindMany = vi.fn((args?: { where?: unknown }) => {
    if (args?.where) return Promise.resolve(options.existingVendors ?? []);
    return Promise.resolve(options.usedVendorNos ?? [{ vendorNo: 'VEN-000005' }]);
  });
  const manufacturerFindMany = vi.fn().mockResolvedValue(options.existingManufacturers ?? []);
  const vendorCreate = vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({
    vendorId: 9,
    ...data,
  }));
  const manufacturerCreate = vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({
    manufacturerId: 4,
    ...data,
  }));
  const aggregate = vi.fn().mockResolvedValue({ _max: { companyNo: options.maxCompanyNo ?? null } });
  const db = {
    vendor: { findMany: vendorFindMany, create: vendorCreate },
    manufacturer: { findMany: manufacturerFindMany, aggregate, create: manufacturerCreate },
  } as unknown as Parameters<typeof resolveImportMasters>[0];
  return { db, vendorFindMany, manufacturerFindMany, vendorCreate, manufacturerCreate, aggregate };
}

describe('resolveImportMasters', () => {
  it('creates missing None masters and returns the stable keys stored on items', async () => {
    const { db, vendorCreate, manufacturerCreate } = database();

    const result = await resolveImportMasters(db, rows('None', 'None'));

    expect(result.vendors.get('none')).toBe('VEN-000006');
    expect(result.manufacturers.get('none')).toBe('1');
    expect(result.createdVendors).toBe(1);
    expect(result.createdManufacturers).toBe(1);
    expect(result.snapshots).toEqual([
      { kind: 'vendor', id: 9 },
      { kind: 'manufacturer', id: 4 },
    ]);
    expect(vendorCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        vendorNo: 'VEN-000006',
        typeFlag: 1,
        nameEn: 'None',
        nameAr: 'None',
        phone: '',
      }),
    }));
    expect(manufacturerCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: { companyNo: 1, nameEn: 'None', nameAr: 'None' },
    }));
  });

  it('reuses an existing master matched by name instead of creating a duplicate', async () => {
    const { db, vendorCreate, manufacturerCreate } = database({
      existingVendors: [{ vendorId: 2, vendorNo: 'VEN-000001', nameEn: 'Acme', nameAr: 'أكmez' }],
      existingManufacturers: [{ manufacturerId: 3, companyNo: 12, nameEn: 'BEESLINE', nameAr: 'بيسلاين' }],
    });

    const result = await resolveImportMasters(db, rows('acme', 'BEESLINE'));

    expect(result.vendors.get('acme')).toBe('VEN-000001');
    expect(result.manufacturers.get('beesline')).toBe('12');
    expect(result.snapshots).toEqual([]);
    expect(vendorCreate).not.toHaveBeenCalled();
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });

  it('treats a numeric manufacturer cell as its existing CompanyNo', async () => {
    const { db, manufacturerCreate } = database({
      existingManufacturers: [{ manufacturerId: 3, companyNo: 12, nameEn: 'BEESLINE', nameAr: '' }],
    });

    const result = await resolveImportMasters(db, rows(undefined, '12'));

    expect(result.manufacturers.get('12')).toBe('12');
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });
});

describe('rollbackImportMasters', () => {
  it('deletes created masters in reverse order and reports failed compensations', async () => {
    const vendorDelete = vi.fn().mockResolvedValue({});
    const manufacturerDelete = vi.fn().mockRejectedValue(new Error('row is locked'));
    const db = {
      vendor: { delete: vendorDelete },
      manufacturer: { delete: manufacturerDelete },
    } as unknown as Parameters<typeof rollbackImportMasters>[0];

    const errors = await rollbackImportMasters(db, [
      { kind: 'vendor', id: 2 },
      { kind: 'manufacturer', id: 3 },
    ]);

    expect(manufacturerDelete).toHaveBeenCalledWith({ where: { manufacturerId: 3 } });
    expect(vendorDelete).toHaveBeenCalledWith({ where: { vendorId: 2 } });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/manufacturer 3/);
  });
});
