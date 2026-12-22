// Owner decision (option C): shelf labels print Code128 with the FULL stored barcode/GTIN
// value, verbatim - never a recomputed-check EAN-13. Catalogue codes are sequential internal
// codes whose last digit is not a GS1 check digit (Paracetamol 6281007320014 checks to 6), so
// an EAN-13 symbol would scan as a DIFFERENT value than the one stored and fail the till
// lookup. Code128 carrying the exact stored value always scans back to the same item.
import { encodeCode128, isEncodable } from './barcode128';

export type LabelBarcode =
  | { format: 'code128'; display: string; symbols: number[] }
  | { format: 'none'; display: string };

export function labelBarcode(value: string): LabelBarcode {
  const trimmed = value.trim();
  if (!trimmed) return { format: 'none', display: '' };
  if (isEncodable(trimmed)) {
    return { format: 'code128', display: trimmed, symbols: encodeCode128(trimmed) };
  }
  return { format: 'none', display: trimmed };
}

// GS1 quiet-zone requirement (General Specifications): Code128 needs >= 10 modules of white
// space on each side or scanners may fail to read the start/stop. The label SVG draws these
// as empty modules so the printed symbol always carries its quiet zones.
export const QUIET_ZONE_MODULES = 10;
