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
  foundByCode?: Record<string, unknown> | null;
  foundByLegacy?: Record<string, unknown> | null;
} = {}) {
  const vendorFindMany = vi.fn((args?: { where?: unknown }) => {
    if (args?.where) return Promise.resolve(options.existingVendors ?? []);
    return Promise.resolve(options.usedVendorNos ?? [{ vendorNo: 'VEN-000005' }]);
  });
  const manufacturerFindMany = vi.fn().mockResolvedValue(options.existingManufacturers ?? []);
  const manufacturerFindFirst = vi.fn((args: { where: Record<string, unknown> }) => {
    if ('manufacturerCode' in args.where) {
      return Promise.resolve(options.foundByCode ?? null);
    }
    return Promise.resolve(options.foundByLegacy ?? null);
  });
  const vendorCreate = vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({
    vendorId: 9,
    ...data,
  }));
  const manufacturerCreate = vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({
    manufacturerId: 4,
    ...data,
  }));
  const db = {
    vendor: { findMany: vendorFindMany, create: vendorCreate },
    manufacturer: { findMany: manufacturerFindMany, findFirst: manufacturerFindFirst, create: manufacturerCreate },
  } as unknown as Parameters<typeof resolveImportMasters>[0];
  return {
    db, vendorFindMany, manufacturerFindMany, manufacturerFindFirst, vendorCreate, manufacturerCreate,
  };
}

describe('resolveImportMasters', () => {
  it('creates a missing None master with the next MN code and returns the stable key', async () => {
    const { db, vendorCreate, manufacturerCreate } = database({
      existingManufacturers: [{ manufacturerId: 5, manufacturerCode: 'MN005', nameEn: 'SAJA', nameAr: 'سجا' }],
    });

    const result = await resolveImportMasters(db, rows('None', 'None'));

    expect(result.vendors.get('none')).toBe('VEN-000006');
    expect(result.manufacturers.get('none')).toBe('MN006');
    expect(result.createdVendors).toBe(1);
    expect(result.createdManufacturers).toBe(1);
    expect(result.snapshots).toEqual([
      { kind: 'vendor', id: 9 },
      { kind: 'manufacturer', id: 4 },
    ]);
    expect(manufacturerCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: { manufacturerCode: 'MN006', nameEn: 'None', nameAr: 'None' },
    }));
    expect(vendorCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        vendorNo: 'VEN-000006',
        typeFlag: 1,
        nameEn: 'None',
        nameAr: 'None',
        phone: '',
      }),
    }));
  });

  it('reuses an existing master matched by name or code instead of creating a duplicate', async () => {
    const { db, vendorCreate, manufacturerCreate } = database({
      existingVendors: [{ vendorId: 2, vendorNo: 'VEN-000001', nameEn: 'Acme', nameAr: 'أكmez' }],
      existingManufacturers: [{
        manufacturerId: 3, manufacturerCode: 'MN003', nameEn: 'BEESLINE', nameAr: 'بيسلاين',
      }],
    });

    const result = await resolveImportMasters(db, [
      { vendorNo: 'acme', manufacturerNo: 'BEESLINE' } as ItemImportInput,
      { manufacturerNo: 'mn003' } as ItemImportInput,
    ]);

    expect(result.vendors.get('acme')).toBe('VEN-000001');
    expect(result.manufacturers.get('beesline')).toBe('MN003');
    expect(result.manufacturers.get('mn003')).toBe('MN003');
    expect(result.snapshots).toEqual([]);
    expect(vendorCreate).not.toHaveBeenCalled();
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });

  it('resolves a numeric manufacturer cell through its legacy alias', async () => {
    const { db, manufacturerCreate } = database({
      existingManufacturers: [{
        manufacturerId: 3,
        manufacturerCode: 'MN012',
        nameEn: 'BEESLINE',
        nameAr: '',
        legacyCodes: [{ legacyCode: '12' }],
      }],
    });

    const result = await resolveImportMasters(db, rows(undefined, '12'));

    expect(result.manufacturers.get('12')).toBe('MN012');
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });

  it('creates a new code for an unknown numeric cell and keeps the number as an alias', async () => {
    const { db, manufacturerCreate } = database({
      existingManufacturers: [{ manufacturerId: 5, manufacturerCode: 'MN005', nameEn: 'SAJA', nameAr: 'سجا' }],
    });

    const result = await resolveImportMasters(db, rows(undefined, '55'));

    expect(result.manufacturers.get('55')).toBe('MN006');
    expect(manufacturerCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        manufacturerCode: 'MN006',
        nameEn: '55',
        nameAr: '55',
        legacyCodes: { create: { legacyCode: '55' } },
      },
    }));
  });

  it('reuses the row that won a concurrent code or alias conflict', async () => {
    const winner = { manufacturerId: 8, manufacturerCode: 'MN007', nameEn: 'Racing', nameAr: 'Racing' };
    const manufacturerCreate = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }))
      .mockResolvedValueOnce(winner);
    const manufacturerFindFirst = vi.fn().mockResolvedValue(winner);
    const manufacturerFindMany = vi.fn().mockResolvedValue([
      { manufacturerId: 5, manufacturerCode: 'MN005', nameEn: 'SAJA', nameAr: 'سجا' },
    ]);
    const db = {
      manufacturer: { findMany: manufacturerFindMany, findFirst: manufacturerFindFirst, create: manufacturerCreate },
    } as unknown as Parameters<typeof resolveImportMasters>[0];

    const result = await resolveImportMasters(db, rows(undefined, '77'));

    expect(result.manufacturers.get('77')).toBe('MN007');
    expect(manufacturerFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { manufacturerCode: 'MN006' },
    }));
    expect(result.snapshots).toEqual([]);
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
