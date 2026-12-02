// Boundary translation between the offline browser's string item ids and SQL's numeric row numbers.
//
// dbo.items.id is DECIMAL(8,0) = 1, 2, 3... The browser is offline-first and keeps its own
// localStorage ids ('itm-1', 'erp-<itemNo>', 'imp-<uuid>'), so every request that carries an item id
// must resolve it through items.legacyId / itemCode before touching SQL, and every SQL row returned
// to the browser must be mapped back to its legacy string id.
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { nextItemCodes } from './codes.js';

export const MAX_ITEM_ID = 99_999_999;

interface ItemRow {
  id: Prisma.Decimal;
  legacyId: string | null;
  itemCode: string | null;
  barcode: string;
}

// Minimal structural client so the same helpers work with prisma and with a $transaction client.
export interface ItemIdDb {
  item: {
    findFirst(args: {
      where: Prisma.ItemWhereInput;
      select: { id: true; legacyId: true; itemCode: true; barcode: true };
    }): Promise<ItemRow | null>;
    findMany(args: { select: { itemCode: true } }): Promise<Array<{ itemCode: string | null }>>;
    aggregate(args: { _max: { id: true } }): Promise<{ _max: { id: Prisma.Decimal | null } }>;
    create(args: { data: Prisma.ItemCreateInput; select: { id: true; legacyId: true; itemCode: true; barcode: true } }): Promise<ItemRow>;
  };
}

const SELECT = { id: true, legacyId: true, itemCode: true, barcode: true } as const;

export function itemIdToNumber(id: Prisma.Decimal | number): number {
  return typeof id === 'number' ? id : id.toNumber();
}

export function itemIdToDecimal(id: number): Prisma.Decimal {
  if (!Number.isSafeInteger(id) || id < 1 || id > MAX_ITEM_ID) {
    throw new Error(`Item row number ${id} is outside DECIMAL(8,0).`);
  }
  return new Prisma.Decimal(id);
}

// A numeric string is already a row number (e.g. a terminal that synced after the conversion).
export function parseItemRowNumber(value: string): number | undefined {
  const text = value.trim();
  if (!/^\d{1,8}$/.test(text)) return undefined;
  const parsed = Number(text);
  return parsed >= 1 && parsed <= MAX_ITEM_ID ? parsed : undefined;
}

export async function resolveItemId(db: ItemIdDb, browserId: string): Promise<number | undefined> {
  const value = browserId.trim();
  if (!value) return undefined;
  const rowNumber = parseItemRowNumber(value);
  const row = await db.item.findFirst({
    where: {
      OR: [
        { legacyId: value },
        { itemCode: value },
        { itemCode: value.toUpperCase() },
        { barcode: value },
        ...(rowNumber === undefined ? [] : [{ id: itemIdToDecimal(rowNumber) }]),
      ],
    },
    select: SELECT,
  });
  return row ? itemIdToNumber(row.id) : undefined;
}

// The next free row number. The unique primary key is the final guard if two terminals race.
export async function nextItemId(db: ItemIdDb): Promise<number> {
  const aggregate = await db.item.aggregate({ _max: { id: true } });
  const rowNumber = Math.max(1, (aggregate._max.id ? itemIdToNumber(aggregate._max.id) : 0) + 1);
  itemIdToDecimal(rowNumber); // fail before the write if DECIMAL(8,0) would overflow
  return rowNumber;
}

// Resolve or create the master row the first time a terminal mentions an item. `create` receives the
// free row number and the preserved string id; it must not set `id` or `legacyId` itself.
export async function ensureItemId(
  db: ItemIdDb,
  browserId: string,
  create: (rowNumber: number, legacyId: string) => Omit<Prisma.ItemCreateInput, 'id' | 'legacyId'>,
): Promise<number> {
  const existing = await resolveItemId(db, browserId);
  if (existing !== undefined) return existing;

  const rowNumber = await nextItemId(db);
  const legacyId = browserId.trim().slice(0, 100) || `imp-${randomUUID()}`;
  const [itemCode] = await nextItemCodes(db, 1);

  try {
    await db.item.create({
      data: { ...create(rowNumber, legacyId), id: itemIdToDecimal(rowNumber), legacyId, itemCode },
      select: SELECT,
    });
  } catch (err) {
    // A concurrent terminal may have created the same item between resolve and create. A unique
    // conflict on barcode/legacyId means the row now exists; re-read it instead of failing the sale.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const raced = await resolveItemId(db, browserId);
      if (raced !== undefined) return raced;
    }
    throw err;
  }
  return rowNumber;
}

// Public display id for a SQL row: the string id the browser already knows. `ITM-001` codes and row
// numbers are valid inputs too, but legacyId is returned so an existing offline row never changes key.
export function browserItemId(row: { id: Prisma.Decimal | number; legacyId: string | null; itemCode?: string | null; barcode: string }): string {
  return row.legacyId?.trim() || row.itemCode?.trim() || row.barcode || String(itemIdToNumber(row.id));
}
