// Code 128 encoder (subsets B and C, with optimal B<->C switching for digit runs).
//
// Why hand-rolled when jsbarcode is installed: the label dialog renders the barcode as an
// inline SVG (crisp at any printer DPI, no canvas timing), and a pure encoder is unit-testable
// against the standard code table - jsbarcode stays available for canvas uses. The encoding
// rules (code values, latch codes 99/100, weighted checksum, stop 106) follow the Code 128
// specification as tabulated on Wikipedia ("Code 128" - character encodings & checksums).
//
// Only printable ASCII (32-126) is encodable; anything else (Arabic text, empty strings)
// throws so a label can never silently print a barcode that scans as something else.

const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const CODE_B = 100;
const STOP = 106;

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

// Length of the digit run starting at `from` (0 when the char there is not a digit).
function digitRun(value: string, from: number): number {
  let end = from;
  while (end < value.length && isDigit(value[end])) end += 1;
  return end - from;
}

export function isEncodable(value: string): boolean {
  if (!value) return false;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || code > 126) return false;
  }
  return true;
}

// Encodes `value` to Code 128 symbol values: [start, ...data/switches, checksum, stop].
// Strategy: start in C when the value begins with an even digit run of >= 4, else in B;
// inside B, latch to C for digit runs of >= 4 (even part), and inside C latch back to B
// when a non-digit or an odd trailing digit appears. Leading single digits in B-subset
// text encode as ordinary B characters.
export function encodeCode128(value: string): number[] {
  if (!value) throw new Error('Cannot encode an empty barcode.');
  if (!isEncodable(value)) {
    throw new Error(`Barcode "${value}" contains characters outside printable ASCII and cannot be encoded as Code 128.`);
  }

  const symbols: number[] = [];
  let i = 0;
  const leadingRun = digitRun(value, 0);
  // An all-digit value of even length is pure CODE128C (half the width of B); a leading run
  // of >= 4 even digits starts in C too. Shorter values stay in B (a C start + latch would
  // cost more symbols than it saves).
  let inC = leadingRun >= 2 && leadingRun % 2 === 0 && (leadingRun === value.length || leadingRun >= 4);
  symbols.push(inC ? START_C : START_B);

  while (i < value.length) {
    if (inC) {
      if (isDigit(value[i]) && isDigit(value[i + 1] ?? '')) {
        symbols.push(Number(value.slice(i, i + 2)));
        i += 2;
      } else {
        symbols.push(CODE_B);
        inC = false;
      }
      continue;
    }
    // Subset B
    const run = digitRun(value, i);
    if (run >= 4) {
      // Encode an initial odd digit in B so the C run starts on an even boundary.
      if (run % 2 === 1) {
        symbols.push(value.charCodeAt(i) - 32);
        i += 1;
      }
      symbols.push(CODE_C);
      inC = true;
      continue;
    }
    symbols.push(value.charCodeAt(i) - 32);
    i += 1;
  }

  let checksum = symbols[0];
  for (let pos = 1; pos < symbols.length; pos += 1) {
    checksum += symbols[pos] * pos;
  }
  symbols.push(checksum % 103, STOP);
  return symbols;
}
