// Unit master matching. Item.unit is deliberately free text: older rows carry the English label
// (Box, Strip, ...), imported ERP rows carry BUTTL, and the master itself now uses UNT-001-style
// codes. All three must resolve to the same dropdown row so opening an old item never invents a new
// "legacy" unit or silently changes what the cashier sees.
import type { Unit } from '../types/unit';

export function matchesUnitText(unit: Unit, value: string): boolean {
  const text = value.trim().toLowerCase();
  if (!text) return false;
  return [unit.nameEn, unit.unitCode, ...(unit.legacyCodes ?? [])]
    .some((candidate) => candidate.trim().toLowerCase() === text);
}

export function findUnitByText(units: Unit[], value: string): Unit | undefined {
  return units.find((unit) => matchesUnitText(unit, value));
}
