// The MN001-style rule for the company master: codes are text, continue from the highest suffix in
// use, and are never handed out twice - so renaming a company cannot change an item's stored key.
// Legacy numeric CompanyNo values must still resolve to the same row.
import { describe, expect, it } from 'vitest';

import type { Manufacturer } from '../types/manufacturer';
import { seedManufacturers } from './seedData';
import {
  formatManufacturerCode,
  isManufacturerCodeTaken,
  isValidManufacturerCode,
  manufacturerDisplayName,
  manufacturerItemKeys,
  manufacturerLabel,
  matchesManufacturerKey,
  maxManufacturerCode,
  nextManufacturerCode,
  resolveManufacturerCode,
} from './manufacturers';

const company = (
  manufacturerCode: string,
  nameEn = 'Company',
  id?: string,
  legacyCodes?: string[]
): Manufacturer => ({
  id: id ?? `mfr-${manufacturerCode}`,
  manufacturerCode,
  legacyCodes,
  nameAr: 'شركة',
  nameEn,
});

describe('manufacturer code numbering', () => {
  it('uses MN001..MN005 for the seeded rows and keeps the old numbers as aliases', () => {
    expect(seedManufacturers.map((m) => m.manufacturerCode)).toEqual([
      'MN001', 'MN002', 'MN003', 'MN004', 'MN005',
    ]);
    expect(seedManufacturers.map((m) => m.legacyCodes)).toEqual([
      ['1'], ['2'], ['3'], ['4'], ['5'],
    ]);
  });

  it('normalises canonical codes and legacy numeric keys without losing the prefix', () => {
    expect(formatManufacturerCode('mn003')).toBe('MN003');
    expect(formatManufacturerCode('3')).toBe('MN003');
    expect(formatManufacturerCode(42)).toBe('MN042');
    expect(isValidManufacturerCode('MN0007')).toBe(true);
    expect(isValidManufacturerCode('42')).toBe(true);
    expect(isValidManufacturerCode('0')).toBe(false);
    expect(isValidManufacturerCode('ACME')).toBe(false);
  });

  it('takes the highest numeric suffix, not the row count', () => {
    expect(maxManufacturerCode([company('MN001'), company('MN007')])).toBe(7);
  });

  it('ignores malformed codes instead of NaN-ing the sequence', () => {
    expect(maxManufacturerCode([company('ACME'), company('MN003')])).toBe(3);
  });

  it('returns zero for an empty master and continues at MN001', () => {
    expect(maxManufacturerCode([])).toBe(0);
    expect(nextManufacturerCode([])).toBe('MN001');
  });

  it('previews the next free code', () => {
    expect(nextManufacturerCode([company('MN002'), company('MN009')])).toBe('MN010');
  });

  it('detects a code already owned by a different company', () => {
    const rows = [company('MN001', 'A', 'a'), company('MN002', 'B', 'b')];
    expect(isManufacturerCodeTaken(rows, 'MN002')).toBe(true);
    expect(isManufacturerCodeTaken(rows, 'mn002', 'b')).toBe(false); // the edited row keeps its code
    expect(isManufacturerCodeTaken(rows, 'MN003')).toBe(false);
  });
});

describe('manufacturer display helpers', () => {
  const companies = [
    company('MN001', 'Tabuk Pharmaceuticals', 'a', ['1']),
    company('MN002', 'Jamjoom Pharma', 'b', ['2']),
  ];

  it('labels a picker row with the code and English name', () => {
    expect(manufacturerLabel(companies[0])).toBe('MN001 — Tabuk Pharmaceuticals');
  });

  it('lists the current code and preserved legacy keys for item lookups', () => {
    expect(manufacturerItemKeys(companies[0])).toEqual(['MN001', '1']);
    expect(matchesManufacturerKey(companies[1], ' mn002 ')).toBe(true);
    expect(matchesManufacturerKey(companies[1], '2')).toBe(true);
    expect(matchesManufacturerKey(companies[1], '77')).toBe(false);
    expect(resolveManufacturerCode(companies, '2')).toBe('MN002');
    expect(resolveManufacturerCode(companies, '77')).toBeUndefined();
  });

  it('resolves a stored code or legacy number to the current name', () => {
    expect(manufacturerDisplayName(companies, 'MN002')).toBe('Jamjoom Pharma');
    expect(manufacturerDisplayName(companies, '2')).toBe('Jamjoom Pharma');
  });

  it('falls back to the stored key when it is not in the master', () => {
    expect(manufacturerDisplayName(companies, '77')).toBe('77');
    expect(manufacturerDisplayName(companies, undefined)).toBeUndefined();
  });
});
