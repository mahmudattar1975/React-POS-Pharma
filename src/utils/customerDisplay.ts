export type CustomerDisplayInput = {
  paymentOpen: boolean;
  linesCount: number;
  totalInclVat: number;
  patientDue: number;
  idleLine1?: string;
};

function money(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

// Current `dotnet-pos` hardware contract is only TWO fixed-width ASCII lines. This helper
// produces honest useful frames; it does not pretend a logo, item list or Arabic glyph support.
export function customerDisplayLines(input: CustomerDisplayInput): [string, string] {
  if (input.paymentOpen) return ['TOTAL DUE', `SAR ${money(input.patientDue)}`];
  if (input.linesCount <= 0) return [input.idleLine1?.trim() || 'WELCOME', 'SCAN ITEM'];
  const count = Math.max(0, Math.floor(input.linesCount));
  return [`${count} ITEM${count === 1 ? '' : 'S'}`, `TOTAL SAR ${money(input.totalInclVat)}`];
}

export function customerDisplayPaymentFrames(invoiceTotal: number, patientDue: number, wasfatyCovered = false): Array<[string, string]> {
  const frames: Array<[string, string]> = [['TOTAL DUE', `SAR ${money(patientDue)}`]];
  if (wasfatyCovered && invoiceTotal > patientDue + 0.005) {
    frames.push(['INVOICE TOTAL', `SAR ${money(invoiceTotal)}`]);
    frames.push(['PATIENT PAYS', `SAR ${money(patientDue)}`]);
  }
  return frames;
}
