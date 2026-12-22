// EAN-13 / GTIN-14 encoding for shelf labels (Saudi pharmacy retail standard).
//
// EAN-13 layout (95 modules): left guard 101, six left digits (L/G parity by first digit),
// centre guard 01010, six right digits (R), right guard 101. The check digit is GS1 mod-10
// (odd positions x1, even x3 from the left; check = (10 - sum mod 10) mod 10). A 14-digit
// GTIN (ITF-14 outer packs) prints its last 13 digits when the leading digit is the pack
// indicator and the 13-digit remainder has a valid check digit; otherwise it is not EAN-13
// encodable and callers fall back to Code128 (see labelBarcode).
//
// Numeric input only: a 12-digit UPC-A is widened with a leading 0 (identical encoding).

const L = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
] as const;
const G = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
] as const;
const R = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
] as const;
const PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGLG', 'LGGLGL',
] as const;

export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(first12[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(value: string): boolean {
  return /^\d{13}$/.test(value) && ean13CheckDigit(value.slice(0, 12)) === Number(value[12]);
}

export type Ean13Result =
  | { ok: true; digits13: string; kind: 'ean13' | 'gtin14' | 'upca' }
  | { ok: false };

// Normalizes a stored barcode/GTIN to the 13 digits an EAN-13 symbol must encode so scanners
// accept it: exactly 13 digits, a 14-digit GTIN (trailing 13), or a 12-digit UPC-A (leading
// zero). Catalogue codes are often sequential internals whose final digit is NOT a GS1 check
// digit (Paracetamol 6281007320014 checks to 6, not 4) - EAN-13 needs a correct one or every
// scanner rejects the symbol, so the check digit is ALWAYS recomputed here from the first 12
// digits; the body's identity (what the till looks up) is untouched.
export function toEan13Digits(value: string): Ean13Result {
  const digits = value.trim();
  const payload =
    /^\d{13}$/.test(digits) ? digits.slice(0, 12)
    : /^\d{14}$/.test(digits) ? digits.slice(1, 13)
    : /^\d{12}$/.test(digits) ? `0${digits.slice(0, 11)}`
    : null;
  if (payload === null) return { ok: false };
  const kind = /^\d{13}$/.test(digits) ? 'ean13' : /^\d{14}$/.test(digits) ? 'gtin14' : 'upca';
  return { ok: true, digits13: `${payload}${ean13CheckDigit(payload)}`, kind };
}

export function encodeEan13(digits13: string): string {
  if (!isValidEan13(digits13)) {
    throw new Error(`"${digits13}" is not a valid 13-digit EAN (GS1 check digit mismatch).`);
  }
  const parity = PARITY[Number(digits13[0])];
  let bits = '101';
  for (let i = 1; i <= 6; i += 1) {
    bits += parity[i - 1] === 'L' ? L[Number(digits13[i])] : G[Number(digits13[i])];
  }
  bits += '01010';
  for (let i = 7; i <= 12; i += 1) {
    bits += R[Number(digits13[i])];
  }
  bits += '101';
  return bits;
}
