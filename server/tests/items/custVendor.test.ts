import { describe, expect, it, vi } from 'vitest';
import { applyCustVendorRows, parseCustVendorText } from '../../src/items/custVendor.js';
import type { CustVendorRow } from '../../src/items/custVendor.js';

const row = (custNo: string, nameAr: string, nameEn: string, vatNumber?: string | null): CustVendorRow => ({
  custNo, nameAr, nameEn, vatNumber: vatNumber ?? null,
});

function database(existingVendors: Array<Record<string, unknown>> = []) {
  const vendorFindMany = vi.fn().mockResolvedValue(existingVendors);
  const vendorCreate = vi.fn(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({ vendorId: 9, ...data }),
  );
  const db = {
    vendor: { findMany: vendorFindMany, create: vendorCreate },
  } as unknown as Parameters<typeof applyCustVendorRows>[0];
  return { db, vendorFindMany, vendorCreate };
}

describe('parseCustVendorText', () => {
  it('parses the structured CUST sheet and maps the VAT / settlement columns', () => {
    const rows = parseCustVendorText(
      'CUST_NO\tCUST_NAME_A\tCUST_NAME_E\tVAT_FILE_NO\tVAT_TYPE\tCUST_LIMIT\tCUST_AREA\tGLN_NO\tCUST_CATEGORY\tBONUS_DISCOUNT_SET_NO\tLIMITATION_SET_NO\tSETTLEMEN_DAYS\n'
      + '111\tAcme Pharma\tAcme Pharma\t311678362700003\t0\t0\t0\t0\t0\t0\t0\t0\n'
      + '114\tAcme Pharma\tAcme Pharma\t314466595600003\t1\t0\t0\t6286801000010\t2\t0\t0\t0',
    );
    expect(rows).toEqual([
      {
        custNo: '111', nameAr: 'Acme Pharma', nameEn: 'Acme Pharma',
        vatNumber: '311678362700003', vatType: 0, creditLimit: 0, settlementDays: 0,
        glnNo: null, category: null, bonusDiscountSetNo: 0, limitationSetNo: 0,
      },
      {
        custNo: '114', nameAr: 'Acme Pharma', nameEn: 'Acme Pharma',
        vatNumber: '314466595600003', vatType: 1, creditLimit: 0, settlementDays: 0,
        glnNo: '6286801000010', category: '2', bonusDiscountSetNo: 0, limitationSetNo: 0,
      },
    ]);
  });

  it('parses the plain one-column company-name list, skipping the title line', () => {
    const rows = parseCustVendorText('Vendor\nشركة صفوة المعالي التجارية\nشركة الاطباء العرب\n');
    expect(rows).toEqual([
      { custNo: '', nameAr: 'شركة صفوة المعالي التجارية', nameEn: 'شركة صفوة المعالي التجارية' },
      { custNo: '', nameAr: 'شركة الاطباء العرب', nameEn: 'شركة الاطباء العرب' },
    ]);
  });

  it('throws when a structured sheet row has no CUST_NO', () => {
    expect(() => parseCustVendorText('CUST_NO\tCUST_NAME_A\tCUST_NAME_E\n\tAcme\tAcme Co')).toThrow(/CUST_NO/);
  });
});

describe('applyCustVendorRows', () => {
  it('creates a new vendor with the next VEN- code and carries the file columns', async () => {
    const { db, vendorCreate } = database([]);

    const result = await applyCustVendorRows(db, [row('111', 'مستودع الجرعة الاولي', 'Depot Alpha', '311678362700003')]);

    expect(result).toEqual({ total: 1, created: 1, updated: 0 });
    expect(vendorCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        vendorNo: 'VEN-000001',
        typeFlag: 1,
        nameEn: 'Depot Alpha',
        nameAr: 'مستودع الجرعة الاولي',
        phone: '',
        vatNumber: '311678362700003',
      }),
    }));
  });

  it('reuses an existing vendor matched by its bilingual name instead of creating a duplicate', async () => {
    const { db, vendorCreate } = database([
      { vendorId: 2, vendorNo: 'VEN-000002', nameEn: 'TABUK', nameAr: 'TABUK' },
    ]);

    const result = await applyCustVendorRows(db, [row('1500', 'TABUK', 'TABUK')]);

    expect(result).toEqual({ total: 1, created: 0, updated: 1 });
    expect(vendorCreate).not.toHaveBeenCalled();
  });
});
