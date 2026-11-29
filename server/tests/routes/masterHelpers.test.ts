// Units and Categories share one code rule: the server picks the highest numeric suffix in use and
// adds one. Seeded unit codes are now sequential too, so a new unit continues after UNT-014.
import { describe, expect, it } from 'vitest';
import { nextMasterCode } from '../../src/routes/masterHelpers.js';

describe('master code generation', () => {
  it('continues the seeded unit sequence at UNT-015', () => {
    const seeded = Array.from({ length: 14 }, (_, index) => `UNT-${String(index + 1).padStart(3, '0')}`);
    expect(nextMasterCode(seeded, 'UNT-', 3)).toBe('UNT-015');
  });

  it('uses the same numeric-suffix rule as categories', () => {
    expect(nextMasterCode(['CAT-001', 'CAT-002', 'CAT-044'], 'CAT-', 3)).toBe('CAT-045');
  });

  it('ignores legacy mnemonic codes that no longer match the prefix', () => {
    expect(nextMasterCode(['BOX', 'BUTTL', 'Piece'], 'UNT-', 3)).toBe('UNT-001');
  });
});
