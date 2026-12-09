import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCANNER_PREFIX_STORAGE_KEY,
  SCANNER_SUFFIX_STORAGE_KEY,
  SCANNER_TERMINATOR_STORAGE_KEY,
  matchesScannerTerminator,
  normalizeScannerValue,
  scannerPrefix,
  scannerSuffix,
  scannerTerminatorKey,
} from './scannerConfig';

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
});

describe('scannerConfig', () => {
  beforeEach(() => memory.clear());

  it('strips configured prefix + suffix only at boundaries', () => {
    expect(normalizeScannerValue('PX1234SF', 'PX', 'SF')).toBe('1234');
    expect(normalizeScannerValue('1234SF', 'PX', 'SF')).toBe('1234');
    expect(normalizeScannerValue('PX1234', 'PX', 'SF')).toBe('1234');
    expect(normalizeScannerValue('PX1234SF', '', '')).toBe('PX1234SF');
    expect(normalizeScannerValue('PXPX1234SFSF', 'PX', 'SF')).toBe('PX1234SF');
  });

  it('reads settings; invalid terminator falls back to Enter', () => {
    memory.set(SCANNER_PREFIX_STORAGE_KEY, 'P');
    memory.set(SCANNER_SUFFIX_STORAGE_KEY, 'S');
    memory.set(SCANNER_TERMINATOR_STORAGE_KEY, 'Tab');
    expect(scannerPrefix()).toBe('P');
    expect(scannerSuffix()).toBe('S');
    expect(scannerTerminatorKey()).toBe('Tab');

    memory.set(SCANNER_TERMINATOR_STORAGE_KEY, 'Bogus');
    expect(scannerTerminatorKey()).toBe('Enter');
  });

  it.each([
    ['Enter', 'Enter'],
    ['CR', 'Enter'],
    ['LF', 'Enter'],
    ['Tab', 'Tab'],
    ['Space', ' '],
    ['F1', 'F1'],
    ['F2', 'F2'],
    ['F3', 'F3'],
    ['F4', 'F4'],
    ['F12', 'F12'],
  ] as const)('matches terminator %s', (terminator, key) => {
    expect(matchesScannerTerminator({ key }, terminator)).toBe(true);
    expect(matchesScannerTerminator({ key: 'x' }, terminator)).toBe(false);
  });
});
