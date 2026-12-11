export type CustomerDisplayInput = {
  paymentOpen: boolean;
  linesCount: number;
  totalInclVat: number;
  patientDue: number;
  idleLine1?: string;
  // Last scanned/selected cart line: shown as item + its price while the cart is built.
  lastItemName?: string;
  lastItemAmount?: number;
  // Hardware line width in characters (16-40, 20 is the common 2x20 VFD).
  columns?: number;
};

function money(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

// Pole displays are ASCII-only: uppercase, strip unsupported glyphs, fit the line width.
function itemLine(name: string, columns: number): string {
  const cleaned = name.toUpperCase().replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, Math.max(8, columns));
}

// Current `dotnet-pos` hardware contract is only TWO fixed-width ASCII lines. This helper
// produces honest useful frames; it does not pretend a logo, item list or Arabic glyph support.
export function customerDisplayLines(input: CustomerDisplayInput): [string, string] {
  if (input.paymentOpen) return ['TOTAL DUE', `SAR ${money(input.patientDue)}`];
  if (input.linesCount <= 0) return [input.idleLine1?.trim() || 'WELCOME', 'SCAN ITEM'];
  if (input.lastItemName?.trim()) {
    return [itemLine(input.lastItemName, input.columns ?? 20), `SAR ${money(input.lastItemAmount ?? 0)}`];
  }
  const count = Math.max(0, Math.floor(input.linesCount));
  return [`${count} ITEM${count === 1 ? '' : 'S'}`, `TOTAL SAR ${money(input.totalInclVat)}`];
}

// Shown after the invoice is saved and payment settled (never on merely opening payment):
// the 2-line equivalent of the full-screen thank-you page.
export function customerDisplayThankYouFrame(totalInclVat: number): [string, string] {
  return ['THANK YOU', `PAID SAR ${money(totalInclVat)}`];
}

export function customerDisplayPaymentFrames(invoiceTotal: number, patientDue: number, wasfatyCovered = false): Array<[string, string]> {
  const frames: Array<[string, string]> = [['TOTAL DUE', `SAR ${money(patientDue)}`]];
  if (wasfatyCovered && invoiceTotal > patientDue + 0.005) {
    frames.push(['INVOICE TOTAL', `SAR ${money(invoiceTotal)}`]);
    frames.push(['PATIENT PAYS', `SAR ${money(patientDue)}`]);
  }
  return frames;
}
