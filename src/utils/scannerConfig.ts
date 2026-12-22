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

// Arabic 101 keyboard -> Latin transliteration for scans entered while keyboard was on Arabic.
const AR101_TO_LATIN: Record<string, string> = {
  'ذ': '`', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '٠': '0',
  'ض': 'q', 'ص': 'w', 'ث': 'e', 'ق': 'r', 'ف': 't', 'غ': 'y', 'ع': 'u', 'ه': 'i', 'خ': 'o', 'ح': 'p', 'ج': '[', 'د': ']',
  'ش': 'a', 'س': 's', 'ي': 'd', 'ب': 'f', 'ل': 'g', 'ا': 'h', 'ت': 'j', 'ن': 'k', 'م': 'l', 'ك': ';', 'ط': "'",
  'ئ': 'z', 'ء': 'x', 'ؤ': 'c', 'ر': 'v', 'ى': 'n', 'ة': 'm', 'و': ',', 'ز': '.', 'ظ': '/',
  'أ': 'h', 'إ': 'y', 'آ': 'h', 'ﻵ': 'b', 'ﻷ': 'b', 'ﻹ': 'b', 'ﻻ': 'b',
};

function transliterateArabicKeyboard(value: string): string {
  let out = '';
  for (const ch of value) out += AR101_TO_LATIN[ch] ?? ch;
  return out;
}

function looksBarcodeLike(value: string): boolean {
  const ascii = value.replace(/[^\x20-\x7E]/g, '');
  return ascii.length === value.length && /[0-9]/.test(value) && /^[0-9A-Za-z\[\]`;,'./\\\-()]+$/.test(value);
}

export function normalizeScannerValue(rawScan: string, prefix = scannerPrefix(), suffix = scannerSuffix()): string {
  let value = rawScan;
  if (prefix && value.startsWith(prefix)) value = value.slice(prefix.length);
  if (suffix && value.endsWith(suffix)) value = value.slice(0, -suffix.length);
  // Fix keyboard-layout mismatch (scanner typed while OS keyboard was Arabic).
  if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(value)) {
    const latin = transliterateArabicKeyboard(value);
    if (looksBarcodeLike(latin)) value = latin;
  }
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
