import { describe, expect, it } from 'vitest';
import { matchesAllTerms, splitSearchTerms } from './searchTerms';

const HAYSTACK = 'avalon organ scalp treatment sham 325';

describe('splitSearchTerms', () => {
  it('splits on whitespace, collapses runs, lowercases', () => {
    expect(splitSearchTerms('  AVAL   sham\t325 ')).toEqual(['aval', 'sham', '325']);
  });
  it('empty/blank input gives no terms', () => {
    expect(splitSearchTerms('')).toEqual([]);
    expect(splitSearchTerms('   ')).toEqual([]);
  });
  it('single term preserved', () => {
    expect(splitSearchTerms('Aval')).toEqual(['aval']);
  });
});

describe('matchesAllTerms (multi-term AND)', () => {
  it('a) "aval sham" matches AVALON ... SHAM 325', () => {
    expect(matchesAllTerms(HAYSTACK, 'aval sham')).toBe(true);
  });
  it('b) order-independent: "sham aval"', () => {
    expect(matchesAllTerms(HAYSTACK, 'sham aval')).toBe(true);
  });
  it('c) missing term fails: "aval xyz"', () => {
    expect(matchesAllTerms(HAYSTACK, 'aval xyz')).toBe(false);
  });
  it('d) case-insensitive: "AVAL \\ SHAM" terms match', () => {
    expect(matchesAllTerms(HAYSTACK, 'AVAL SHAM')).toBe(true);
  });
  it('e) extra spaces: "  aval   sham  "', () => {
    expect(matchesAllTerms(HAYSTACK, '  aval   sham  ')).toBe(true);
  });
  it('f) empty input matches (caller shows all / POS hides dropdown)', () => {
    expect(matchesAllTerms(HAYSTACK, '')).toBe(true);
    expect(matchesAllTerms(HAYSTACK, '   ')).toBe(true);
  });
  it('substring, not whole-word: "avalo scal"', () => {
    expect(matchesAllTerms(HAYSTACK, 'avalo scal')).toBe(true);
  });
});
