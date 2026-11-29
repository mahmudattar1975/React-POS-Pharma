// Sequential UnitCode migration must not break existing items whose free-text unit still carries a
// mnemonic/ERP code. The Item Master dropdown matches labels, current codes and legacy aliases.
import { describe, expect, it } from 'vitest';
import { seedUnits } from './seedData';
import { findUnitByText, matchesUnitText } from './units';

describe('unit master text matching', () => {
  it('uses UNT-001-style codes for the seeded rows and keeps their old codes as aliases', () => {
    expect(seedUnits.map((unit) => unit.unitCode)).toEqual([
      'UNT-001', 'UNT-002', 'UNT-003', 'UNT-004', 'UNT-005', 'UNT-006', 'UNT-007',
      'UNT-008', 'UNT-009', 'UNT-010', 'UNT-011', 'UNT-012', 'UNT-013', 'UNT-014',
    ]);
    expect(seedUnits[11].legacyCodes).toEqual(['BUTTL']);
  });

  it('matches a unit by English label, current code or legacy code regardless of case', () => {
    const erp = seedUnits[11];
    expect(matchesUnitText(erp, 'Bottle (ERP)')).toBe(true);
    expect(matchesUnitText(erp, 'unt-012')).toBe(true);
    expect(matchesUnitText(erp, 'buttl')).toBe(true);
    expect(matchesUnitText(erp, '  BUTTL  ')).toBe(true);
    expect(matchesUnitText(erp, 'Unknown')).toBe(false);
    expect(matchesUnitText(erp, '')).toBe(false);
  });

  it('resolves the seeded ERP item label to the same unit row', () => {
    expect(findUnitByText(seedUnits, 'BUTTL')).toMatchObject({ unitId: 12, unitCode: 'UNT-012' });
  });

  it('works for persisted units that predate the legacyCodes field', () => {
    const oldUnit = { unitId: 12, unitCode: 'BUTTL', nameAr: 'زجاجة', nameEn: 'Bottle (ERP)', isActive: true };
    expect(findUnitByText([oldUnit], 'BUTTL')).toBe(oldUnit);
  });
});
