// Server-side identity for Excel rows with no barcode/GTIN. The browser deliberately shows a blank
// preview: only SQL knows which internal Item No and codes are already taken on every terminal.
import { autoBarcodeFor, MAX_ITEM_NO, type ItemImportInput } from './import.js';

type AppDatabase = typeof import('../db/prisma.js')['prisma'];
type LegacyDatabase = typeof import('../db/dotnetPosPrisma.js')['dotnetPos'];

export class AutoCodeConflict extends Error {}

const STARTING_ITEM_NO = 1001;

// Mutates the validated import rows before the main preflight lookups, so generated codes go through
// the same duplicate/ownership checks as barcodes that came from the sheet.
export async function assignAutoImportCodes(
  appDb: AppDatabase,
  legacyDb: LegacyDatabase,
  inputs: ItemImportInput[],
): Promise<void> {
  if (!inputs.some((row) => row.autoBarcode)) return;

  const max = await appDb.item.aggregate({ _max: { itemNo: true } });
  // itemNo is DECIMAL(8,0); Prisma returns a Decimal, but the generator only needs a whole number.
  const maxItemNo = max._max.itemNo === null ? 0 : Number(max._max.itemNo.toString());
  let nextItemNo = Math.max(STARTING_ITEM_NO, maxItemNo + 1);
  const usedItemNos = new Set<number>();
  // A real barcode with a supplied Item No already owns that number. Auto rows with an explicit
  // Item No are checked when their own turn comes, so their requested value is not counted twice.
  for (const row of inputs) {
    if (!row.autoBarcode && row.itemNo !== undefined) usedItemNos.add(row.itemNo);
  }
  const generatedCodes = new Set<string>();

  for (const row of inputs) {
    if (!row.autoBarcode) continue;
    const requested = row.itemNo;
    let candidate = requested ?? nextItemNo;
    while (candidate <= MAX_ITEM_NO) {
      const code = autoBarcodeFor(candidate);
      const key = code.toLowerCase();
      if (!usedItemNos.has(candidate) && !generatedCodes.has(key)) {
        const [appByCode, appByItemNo, legacyByCode] = await Promise.all([
          appDb.item.findFirst({ where: { barcode: code }, select: { id: true } }),
          appDb.item.findFirst({ where: { itemNo: candidate }, select: { id: true } }),
          legacyDb.item.findFirst({ where: { code }, select: { id: true } }),
        ]);
        if (!appByCode && !appByItemNo && !legacyByCode) {
          row.itemNo = candidate;
          row.barcode = code;
          row.gtin = code;
          usedItemNos.add(candidate);
          generatedCodes.add(key);
          nextItemNo = candidate + 1;
          break;
        }
      }
      if (requested !== undefined) {
        throw new AutoCodeConflict(`Item No ${candidate} is already used; choose a free Item No.`);
      }
      candidate += 1;
    }
    if (candidate > MAX_ITEM_NO) throw new Error('No free Item No is available for a generated barcode.');
  }
}
