import type { DenominationLine } from '../types/auth';

// SAR notes and coins offered for physical cash counts (opening float and closing count).
// Quantities are sent to dotnet-pos, which recomputes totals in exact decimal and requires
// them to match the amount being opened/closed - these helpers are display-side only.
export const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.1, 0.05];

export function denominationLinesFromQuantities(quantities: Record<number, string>): DenominationLine[] {
  return DENOMINATIONS
    .map((denomination) => ({ denomination, quantity: Number(quantities[denomination]) || 0 }))
    .filter((line) => line.quantity > 0);
}

// Cents-rounded total for display/mismatch checks (server enforces exact decimal equality).
export function denominationTotal(lines: DenominationLine[]): number {
  return Math.round(lines.reduce((sum, l) => sum + l.denomination * l.quantity, 0) * 100) / 100;
}
