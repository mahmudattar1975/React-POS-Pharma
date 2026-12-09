export const SCANNER_PREFIX_STORAGE_KEY = 'pharmacy-scanner-prefix';
export const SCANNER_SUFFIX_STORAGE_KEY = 'pharmacy-scanner-suffix';
export const SCANNER_TERMINATOR_STORAGE_KEY = 'pharmacy-scanner-terminator';

export type ScannerTerminatorKey =
  | 'Enter'
  | 'CR'
  | 'LF'
  | 'Tab'
  | 'Space'
  | 'F1'
  | 'F2'
  | 'F3'
  | 'F4'
  | 'F12';

export const SCANNER_TERMINATORS: ScannerTerminatorKey[] = [
  'Enter',
  'CR',
  'LF',
  'Tab',
  'Space',
  'F1',
  'F2',
  'F3',
  'F4',
  'F12',
];

function readStorage(key: string): string {
  try {
    return globalThis.localStorage?.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function scannerPrefix(): string {
  return readStorage(SCANNER_PREFIX_STORAGE_KEY);
}

export function scannerSuffix(): string {
  return readStorage(SCANNER_SUFFIX_STORAGE_KEY);
}

export function scannerTerminatorKey(): ScannerTerminatorKey {
  const raw = readStorage(SCANNER_TERMINATOR_STORAGE_KEY);
  return (SCANNER_TERMINATORS as string[]).includes(raw) ? (raw as ScannerTerminatorKey) : 'Enter';
}

export function normalizeScannerValue(rawScan: string, prefix = scannerPrefix(), suffix = scannerSuffix()): string {
  let value = rawScan;
  if (prefix && value.startsWith(prefix)) value = value.slice(prefix.length);
  if (suffix && value.endsWith(suffix)) value = value.slice(0, -suffix.length);
  return value;
}

export function matchesScannerTerminator(
  event: { key: string; code?: string },
  terminator: ScannerTerminatorKey = scannerTerminatorKey(),
): boolean {
  switch (terminator) {
    case 'Enter':
    case 'CR':
    case 'LF':
      return event.key === 'Enter';
    case 'Tab':
      return event.key === 'Tab';
    case 'Space':
      return event.key === ' ' || event.key === 'Spacebar';
    case 'F1':
    case 'F2':
    case 'F3':
    case 'F4':
    case 'F12':
      return event.key === terminator;
    default:
      return event.key === 'Enter';
  }
}
