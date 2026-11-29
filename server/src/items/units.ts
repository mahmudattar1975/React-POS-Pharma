// Excel item import: resolve the free-text Unit cell to dbo.Units.UnitID. The text is never
// rewritten - POS labels and legacy ERP rows such as BUTTL keep working - but the FK is stored so
// reporting can join items to the master. Current codes, bilingual names and legacy aliases all
// resolve to the same row.
import type { ItemImportInput } from './import.js';

type Database = typeof import('../db/prisma.js')['prisma'];

export interface ResolvedImportUnits {
  // Key is the lower-cased text from the sheet; value is the stable Units.UnitID.
  byText: Map<string, number>;
  // Explicit ids supplied by a caller (e.g. the Item Master) are validated against this set.
  validIds: Set<number>;
}

const textKey = (value: string) => value.trim().toLowerCase();

export async function resolveImportUnits(
  db: Database,
  inputs: ItemImportInput[],
): Promise<ResolvedImportUnits> {
  const rows = await db.unit.findMany({
    orderBy: { unitId: 'asc' },
    select: {
      unitId: true,
      unitCode: true,
      nameAr: true,
      nameEn: true,
      legacyCodes: { select: { legacyCode: true }, orderBy: { legacyCode: 'asc' } },
    },
  });

  const byText = new Map<string, number>();
  const validIds = new Set<number>();
  for (const row of rows) {
    validIds.add(row.unitId);
    for (const candidate of [
      row.unitCode,
      row.nameEn,
      row.nameAr,
      ...row.legacyCodes.map((entry) => entry.legacyCode),
    ]) {
      const key = textKey(candidate);
      // The lowest UnitID wins if two rows ever share a label; deterministic beats guessing.
      if (key && !byText.has(key)) byText.set(key, row.unitId);
    }
  }

  for (const input of inputs) {
    if (input.unitId !== undefined && !validIds.has(input.unitId)) {
      throw new Error(`Unknown Units id ${input.unitId}; resolve the unit master first.`);
    }
  }

  return { byText, validIds };
}
