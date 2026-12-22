// EAN-13 symbols must scan back to the printed digits: encoding is pinned against the GS1
// reference example 5901234123457 (Wikipedia "EAN-13" worked example) and the catalogue's
// real GTIN-14 shape (62815xxxxxxxxx + check handling).
import { describe, expect, it } from 'vitest';
import { ean13CheckDigit, encodeEan13, isValidEan13, toEan13Digits } from './barcodeEan';
import { encodeCode128 } from './barcode128';
import { labelBarcode } from './labelBarcode';

describe('EAN-13 check digit (GS1 mod-10)', () => {
  it('matches the reference example 5901234123457', () => {
    expect(ean13CheckDigit('590123412345')).toBe(7);
    expect(isValidEan13('5901234123457')).toBe(true);
    expect(isValidEan13('5901234123458')).toBe(false); // corrupted check digit
  });

  it('computes the check digit for a Saudi GTIN prefix', () => {
    // 628100732001: odd positions x1 sum 23, even x3 sum 21, total 44 -> check 6.
    // (The catalogue's own seed code 6281007320014 ends in 4 - it is a sequential internal
    // code, not a GS1 GTIN, so it correctly fails validation and labels use Code128.)
    expect(ean13CheckDigit('628100732001')).toBe(6);
    expect(isValidEan13('6281007320016')).toBe(true);
    expect(isValidEan13('6281007320014')).toBe(false);
  });
});

describe('toEan13Digits', () => {
  it('accepts a valid 13-digit GTIN as-is', () => {
    expect(toEan13Digits('6281007320016')).toEqual({ ok: true, digits13: '6281007320016', kind: 'ean13' });
    expect(toEan13Digits('5901234123457')).toEqual({ ok: true, digits13: '5901234123457', kind: 'ean13' });
  });

  it('reads a 14-digit GTIN-14 via its trailing 13 digits', () => {
    // Indicator digit + valid EAN-13 = ITF-14 outer-pack GTIN.
    expect(toEan13Digits('16281007320016')).toEqual({ ok: true, digits13: '6281007320016', kind: 'gtin14' });
  });

  it('widens UPC-A (12 digits) with a leading zero and rejects anything else', () => {
    // 036000291452 is the classic UPC-A example; widened check digit stays valid.
    expect(toEan13Digits('036000291452')).toEqual({ ok: true, digits13: '0036000291452', kind: 'upca' });
    // DICLON's own 14-digit code "05413868100693" reads as GTIN-14 indicator 0 + trailing
    // 541386810069, whose GS1 check is 3 - the stored final digit 3 matches. (Earlier hand
    // calculation said 7; the verified sum is 27 -> check 3.)
    expect(ean13CheckDigit('541386810069')).toBe(3);
    expect(toEan13Digits('05413868100693')).toEqual({ ok: true, digits13: '5413868100693', kind: 'gtin14' });
    expect(toEan13Digits('ITEM-100008')).toEqual({ ok: false });
    expect(toEan13Digits('628100732001')).toEqual({ ok: true, digits13: '0628100732005', kind: 'upca' });
  });
});

describe('encodeEan13', () => {
  it('builds the 95-module pattern for the reference example', () => {
    const bits = encodeEan13('5901234123457');
    expect(bits).toHaveLength(95);
    expect(bits.startsWith('101')).toBe(true);
    expect(bits.endsWith('101')).toBe(true);
    expect(bits.slice(45, 50)).toBe('01010'); // centre guard
    // First digit 5 -> parity LGGLLG: digits 9(L) 0(G) 1(G) 2(L) 3(L) 4(G)
    expect(bits.slice(3, 10)).toBe('0001011'); // L(9)
    expect(bits.slice(10, 17)).toBe('0100111'); // G(0)
    // Right side digit 1 -> R(1)
    expect(bits.slice(50, 57)).toBe('1100110');
  });

  it('throws for a bad check digit instead of printing an unscannable symbol', () => {
    expect(() => encodeEan13('5901234123458')).toThrow(/check digit/);
  });
});

describe('labelBarcode (owner option C: Code128 verbatim for every code)', () => {
  it('prints the FULL stored value as Code128 for every catalogue code, never a recomputed EAN', () => {
    // Option C (owner decision): catalogue codes are sequential internals whose last digit
    // is not a GS1 check digit, so an EAN-13 symbol would scan as a different value than
    // the stored one. Code128 with the exact stored value always finds the same item.
    for (const code of ['6281007320014', '6281007320021', '05413868100693', '5901234123457', 'ITEM-100008']) {
      const labelled = labelBarcode(code);
      expect(labelled.format).toBe('code128');
      expect(labelled.display).toBe(code);
      if (labelled.format === 'code128') {
        expect(labelled.symbols).toEqual(encodeCode128(code));
      }
    }
    expect(labelBarcode('').format).toBe('none');
  });
});
