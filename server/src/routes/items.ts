import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { requireAdmin } from '../auth/middleware.js';
import { prisma } from '../db/prisma.js';
import { dotnetPos } from '../db/dotnetPosPrisma.js';
import { barcodeKey, ITEM_IMPORT_NONE, validateItemImportBody, type ItemImportInput } from '../items/import.js';
import { assignAutoImportCodes, AutoCodeConflict } from '../items/autoCodes.js';
import { resolveImportMasters, rollbackImportMasters, type ImportMasterSnapshot } from '../items/masters.js';
import { resolveImportUnits } from '../items/units.js';
import { formatItemCode, nextItemCodes } from '../items/codes.js';
import { browserItemId, itemIdToDecimal, itemIdToNumber, nextItemId } from '../items/ids.js';

// Excel → item master. The browser owns file parsing and the review screen, but this endpoint is the
// only writer: it validates again, then upserts by barcode into BOTH catalogues -
//   dotnet_pos.dbo.items  the app's POS catalogue (Prisma client `prisma`)
//   dotnet_pos.dbo.item   the .NET commission master (separate Prisma client `dotnetPos`)
// Re-importing the same file updates the same rows, so the operation is safe to repeat. The two
// databases cannot share one transaction, so each write is snapshotted and rolled back if either
// side fails; the caller gets an explicit error instead of half a file being applied.
export const itemsRouter = Router();

interface AppRow {
  id: number;
  legacyId: string;
  barcode: string;
  itemNo: number | null;
  itemCode: string | null;
  gtin: string | null;
  nameAr: string;
  nameEn: string;
  unit: string;
  unitId: number | null;
  category: string;
  categoryId: number | null;
  basePrice: number;
  costPrice: number | null;
  vatRate: number;
  controlledStatus: string | null;
  requiresBatchTracking: boolean;
  requiresExpiryDate: boolean;
  requiresSerialNumber: boolean;
  requiresPrescription: boolean;
  isControlledDrug: boolean;
  isNarcotic: boolean;
  isTaxable: boolean;
  isTemperatureSensitive: boolean;
  reorderLevel: number;
  sfdaRegistrationNo: string | null;
  vendorNo: string | null;
  manufacturerNo: string | null;
}

interface LegacyRow {
  id: number;
  code: string | null;
  name: string;
  salePrice: number;
  vatRate: number;
  isActive: boolean;
}

type AppSnapshot =
  | { kind: 'create'; id: number }
  | { kind: 'update'; id: number; before: AppRow };

type LegacySnapshot =
  | { kind: 'create'; id: number }
  | { kind: 'update'; id: number; before: LegacyRow };

interface AliasRow {
  Id: number;
  ItemId: Prisma.Decimal;
  Barcode: string;
}

interface AliasSnapshot {
  itemId: number;
  before: AliasRow[];
}

// A barcode claimed by a different item is a data error, not something to guess past: tell the
// owner which code to fix instead of silently reassigning a scannable identity.
class ImportConflict extends Error {}

async function aliasesForItems(itemIds: number[]): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  for (let i = 0; i < itemIds.length; i += 500) {
    const rows = await prisma.$queryRaw<AliasRow[]>`
      SELECT [Id], [ItemId], [Barcode] FROM [dbo].[ItemBarcodes]
      WHERE [ItemId] IN (${Prisma.join(itemIds.slice(i, i + 500))})
      ORDER BY [Id]
    `;
    for (const row of rows) {
      const key = itemIdToNumber(row.ItemId);
      const codes = result.get(key) ?? [];
      codes.push(row.Barcode);
      result.set(key, codes);
    }
  }
  return result;
}

async function aliasOwners(codes: string[]): Promise<AliasRow[]> {
  const all: AliasRow[] = [];
  for (let i = 0; i < codes.length; i += 500) {
    const chunk = codes.slice(i, i + 500).map((code) => code.toLowerCase());
    all.push(...await prisma.$queryRaw<AliasRow[]>`
      SELECT [Id], [ItemId], [Barcode] FROM [dbo].[ItemBarcodes]
      WHERE LOWER([Barcode]) IN (${Prisma.join(chunk)})
    `);
  }
  return all;
}

async function replaceAliases(itemId: number, codes: string[]): Promise<AliasSnapshot> {
  const before = await prisma.$queryRaw<AliasRow[]>`
    SELECT [Id], [ItemId], [Barcode] FROM [dbo].[ItemBarcodes]
    WHERE [ItemId] = ${itemId} ORDER BY [Id]
  `;
  await prisma.$executeRaw`DELETE FROM [dbo].[ItemBarcodes] WHERE [ItemId] = ${itemId}`;
  for (const code of codes) {
    await prisma.$executeRaw`
      INSERT INTO [dbo].[ItemBarcodes] ([ItemId], [Barcode]) VALUES (${itemId}, ${code})
    `;
  }
  return { itemId, before };
}

async function inChunks<T>(values: string[], find: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let i = 0; i < values.length; i += 500) {
    all.push(...(await find(values.slice(i, i + 500))));
  }
  return all;
}

function byBarcode<T extends { barcode: string }>(rows: T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) map.set(barcodeKey(row.barcode), row);
  return map;
}

function byLegacyCode<T extends { code: string | null }>(rows: T[]): Map<string, T> {
  const map = new Map<string, T>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.code?.trim()) continue;
    const key = barcodeKey(row.code);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    map.set(key, row);
  }
  for (const [key, count] of counts) {
    if (count > 1) throw new Error(`The .NET item master has ${count} rows with code ${key}; resolve the duplicate before importing.`);
  }
  return map;
}

// Shared item catalogue for branch terminals. The browser is offline-first and keeps its own copy
// in localStorage; this read-only endpoint lets a terminal adopt master rows that another branch
// imported without copying that branch's stock (batches are never returned here).
itemsRouter.get('/', async (_req, res) => {
  try {
    const rows = await prisma.item.findMany({
      orderBy: { nameEn: 'asc' },
      select: {
        id: true, legacyId: true, barcode: true, itemNo: true, itemCode: true, gtin: true, nameAr: true, nameEn: true, unit: true, unitId: true, category: true,
        categoryId: true, brandId: true, basePrice: true, costPrice: true, vatRate: true, controlledStatus: true,
        requiresBatchTracking: true, requiresExpiryDate: true, reorderLevel: true,
        requiresPrescription: true, isControlledDrug: true, isTaxable: true,
        isTemperatureSensitive: true, requiresSerialNumber: true, isNarcotic: true,
        sfdaRegistrationNo: true, vendorNo: true, manufacturerNo: true,
      },
    });
    // Alternate codes are part of the shared catalogue too: a branch that never imported the file
    // must still recognise a scanned alias on boot.
    const aliases = await aliasesForItems(rows.map((row) => itemIdToNumber(row.id)));
    res.json({
      items: rows.map((row) => ({
        // SQL uses a numeric row number; terminals keep their existing string id via legacyId.
        id: browserItemId(row),
        barcode: row.barcode,
        itemNo: row.itemNo === null ? null : Number(row.itemNo),
        itemCode: row.itemCode,
        gtin: row.gtin,
        barcodes: aliases.get(itemIdToNumber(row.id)) ?? [],
        nameAr: row.nameAr,
        nameEn: row.nameEn,
        unit: row.unit,
        unitId: row.unitId,
        category: row.category,
        categoryId: row.categoryId,
        brandId: row.brandId,
        basePrice: row.basePrice.toNumber(),
        costPrice: row.costPrice?.toNumber() ?? null,
        vatRate: row.vatRate.toNumber(),
        requiresBatchTracking: row.requiresBatchTracking,
        // The form uses hasExpiry (positive), SQL stores requiresExpiryDate (inverse).
        hasExpiry: row.requiresExpiryDate,
        reorderLevel: row.reorderLevel,
        controlledStatus: row.controlledStatus,
        requiresPrescription: row.requiresPrescription,
        isControlledDrug: row.isControlledDrug,
        isTaxable: row.isTaxable,
        isTemperatureSensitive: row.isTemperatureSensitive,
        requiresSerialNumber: row.requiresSerialNumber,
        isNarcotic: row.isNarcotic,
        // Item Master alias for dbo.items.sfdaRegistrationNo; every terminal sees the same value.
        registrationNo: row.sfdaRegistrationNo,
        vendorNo: row.vendorNo,
        manufacturerNo: row.manufacturerNo,
        // isActive is branch-local pharmacy data (the SQL mirror has no column for it), so it is
        // intentionally omitted: the browser keeps its own flag and defaults new rows to active.
      })),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

itemsRouter.post('/import', requireAdmin, async (req, res) => {
  let inputs: ItemImportInput[];
  try {
    inputs = validateItemImportBody(req.body).items;
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }

  const requestedCategoryIds = [...new Set(
    inputs.map((item) => item.categoryId).filter((id): id is number => id !== undefined)
  )];
  const validCategoryIds = new Set<number>();
  const categoryLabels = new Map<number, string>();
  if (requestedCategoryIds.length > 0) {
    try {
      const found = await prisma.itemCategory.findMany({
        where: { categoryId: { in: requestedCategoryIds } },
        select: { categoryId: true, nameEn: true },
      });
      for (const row of found) {
        validCategoryIds.add(row.categoryId);
        categoryLabels.set(row.categoryId, row.nameEn);
      }
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }
    const missing = requestedCategoryIds.filter((id) => !validCategoryIds.has(id));
    if (missing.length > 0) {
      res.status(400).json({ error: `Unknown Categories id(s): ${missing.join(', ')}.` });
      return;
    }
  }

  const masterSnapshots: ImportMasterSnapshot[] = [];
  let mastersCreated = { vendors: 0, manufacturers: 0 };
  // Master rows are created before the item writes so their stable keys can be stored on every row.
  // If anything later fails, they are removed too; a failed import must leave no new master behind.
  const rollBackMasters = async (): Promise<string[]> => {
    if (masterSnapshots.length === 0) return [];
    const errors = await rollbackImportMasters(prisma, masterSnapshots);
    masterSnapshots.length = 0;
    return errors;
  };

  try {
    // Blank text cells migrate as "None" rather than staying NULL; a missing Vendor/Manufactured
    // value becomes a real master row so the Item Master form never shows "not in master".
    // Numeric cells stay 0 and optional switches keep the SQL default/existing value. Active is
    // always true and taxable is derived from VAT by validateItemImportBody. A generated barcode's
    // GTIN is filled by assignAutoImportCodes below, so leave that one undefined here.
    for (const input of inputs) {
      if (!input.nameAr) input.nameAr = ITEM_IMPORT_NONE;
      if (!input.unit) input.unit = ITEM_IMPORT_NONE;
      if (!input.category) input.category = ITEM_IMPORT_NONE;
      if (!input.autoBarcode && !input.gtin) input.gtin = ITEM_IMPORT_NONE;
      if (!input.registrationNo) input.registrationNo = ITEM_IMPORT_NONE;
      if (!input.vendorNo) input.vendorNo = ITEM_IMPORT_NONE;
      if (!input.manufacturerNo) input.manufacturerNo = ITEM_IMPORT_NONE;
    }
    const masters = await resolveImportMasters(prisma, inputs);
    masterSnapshots.push(...masters.snapshots);
    mastersCreated = { vendors: masters.createdVendors, manufacturers: masters.createdManufacturers };
    for (const input of inputs) {
      const vendorKey = (input.vendorNo ?? ITEM_IMPORT_NONE).trim().toLowerCase();
      const manufacturerKey = (input.manufacturerNo ?? ITEM_IMPORT_NONE).trim().toLowerCase();
      input.vendorNo = masters.vendors.get(vendorKey) ?? input.vendorNo;
      input.manufacturerNo = masters.manufacturers.get(manufacturerKey) ?? input.manufacturerNo;
    }

    // The sheet carries unit text, not an id. Resolve each distinct label once so BOX, UNT-001 and
    // the legacy BUTTL alias all land on the same master row; an explicit Item Master id wins but is
    // validated here before any item write.
    const units = await resolveImportUnits(prisma, inputs);

    // Only SQL can pick a free Item No / cosmetic barcode; the browser preview stays blank instead
    // of inventing a code another branch might already own.
    await assignAutoImportCodes(prisma, dotnetPos, inputs);

    // SEC-07: dbo.item is a globally shared barcode catalogue by owner decision. The duplicate-code
    // guard below is intentionally global; tenant-owned commission rules live in commission_item.
    const codes = inputs.map((item) => item.barcode);
    const [appRowsRaw, legacyRowsRaw] = await Promise.all([
      inChunks(codes, (chunk) =>
        prisma.item.findMany({
          where: { barcode: { in: chunk } },
          select: {
            id: true, legacyId: true, barcode: true, itemNo: true, itemCode: true, gtin: true,
            nameAr: true, nameEn: true, unit: true, unitId: true, category: true,
            categoryId: true, basePrice: true, costPrice: true, vatRate: true, controlledStatus: true,
            requiresBatchTracking: true, requiresExpiryDate: true, requiresSerialNumber: true,
            requiresPrescription: true, isControlledDrug: true, isNarcotic: true, isTaxable: true,
            isTemperatureSensitive: true, reorderLevel: true,
            sfdaRegistrationNo: true, vendorNo: true, manufacturerNo: true,
          },
        }),
      ),
      inChunks(codes, (chunk) =>
        dotnetPos.item.findMany({
          where: { code: { in: chunk } },
          select: { id: true, code: true, name: true, salePrice: true, vatRate: true, isActive: true },
        }),
      ),
    ]);
    // Prisma returns Decimal objects; the snapshot/rollback path works with plain numbers.
    const appRows: AppRow[] = appRowsRaw.map((row) => ({
      ...row,
      id: itemIdToNumber(row.id),
      legacyId: row.legacyId ?? `itm-${row.id.toString()}`,
      itemNo: row.itemNo === null ? null : Number(row.itemNo),
      basePrice: row.basePrice.toNumber(),
      costPrice: row.costPrice?.toNumber() ?? null,
      vatRate: row.vatRate.toNumber(),
    }));
    const legacyRows: LegacyRow[] = legacyRowsRaw.map((row) => ({
      ...row,
      salePrice: row.salePrice.toNumber(),
      vatRate: row.vatRate.toNumber(),
    }));

    const appByCode = byBarcode(appRows);
    const legacyByCode = byLegacyCode(legacyRows);
    const appById = new Map(appRows.map((row) => [row.id, row]));
    const appByLegacyId = new Map(appRows.map((row) => [row.legacyId, row]));
    const usedRowNumbers = new Set(appById.keys());
    const usedLegacyIds = new Set(appByLegacyId.keys());
    let nextRowNumber = await nextItemId(prisma);
    const allocateRowNumber = (): number => {
      while (usedRowNumbers.has(nextRowNumber)) nextRowNumber += 1;
      const allocated = nextRowNumber;
      usedRowNumbers.add(allocated);
      nextRowNumber += 1;
      return allocated;
    };
    const allocateLegacyId = (preferred?: string): string => {
      let candidate = (preferred?.trim() || `imp-${randomUUID()}`).slice(0, 100);
      // A legacy id already used by another item must never be claimed a second time.
      while (usedLegacyIds.has(candidate)) candidate = `imp-${randomUUID()}`;
      usedLegacyIds.add(candidate);
      return candidate;
    };

    // Choose the identity once, before any write. Rows already in SQL keep their numeric row number
    // and their browser-facing legacy id, so local batches/sales still point at the same master row.
    const prepared = inputs.map((input) => {
      const key = barcodeKey(input.barcode);
      const existing = appByCode.get(key);
      const id = existing?.id ?? allocateRowNumber();
      const legacyId = existing?.legacyId ?? allocateLegacyId(input.preferredId);
      return { ...input, id, legacyId, appExisting: existing, legacyExisting: legacyByCode.get(key) };
    });

    // Every item needs a stable ITM-001 code. Created rows (and older rows that still have none) get
    // one from the highest suffix already in SQL, so two branches cannot invent the same code.
    const codeNeeded = prepared.filter((row) => !formatItemCode(row.appExisting?.itemCode));
    const generatedCodes = await nextItemCodes(prisma, codeNeeded.length);
    const itemCodesById = new Map<number, string>(codeNeeded.map((row, index) => [row.id, generatedCodes[index]]));

    // A scanned code must name exactly one product. Check every code in the file - primary and
    // alias - against both the main-Barcode column and the ItemBarcodes table before writing.
    const incomingCodes = [
      ...inputs.map((item) => item.barcode),
      ...inputs.flatMap((item) => item.barcodes ?? []),
    ];
    if (incomingCodes.length > 0) {
      const [aliases, mains] = await Promise.all([
        aliasOwners(incomingCodes),
        inChunks(incomingCodes, (chunk) => prisma.item.findMany({
          where: { barcode: { in: chunk } },
          select: { id: true, barcode: true },
        })),
      ]);
      const aliasByCode = new Map(aliases.map((row) => [barcodeKey(row.Barcode), row.ItemId]));
      const mainByCode = new Map(mains.map((row) => [barcodeKey(row.barcode), itemIdToNumber(row.id)]));
      for (const row of prepared) {
        for (const code of [row.barcode, ...(row.barcodes ?? [])]) {
          const ownerId = aliasByCode.get(barcodeKey(code)) ?? mainByCode.get(barcodeKey(code));
          if (ownerId && ownerId !== row.appExisting?.id) {
            throw new ImportConflict(
              `Barcode ${code} already belongs to another item; resolve that clash before importing.`
            );
          }
        }
      }
    }

    const appSnapshots: AppSnapshot[] = [];
    const legacySnapshots: LegacySnapshot[] = [];
    const aliasSnapshots: AliasSnapshot[] = [];
    let appCreated = 0;
    let appUpdated = 0;
    let legacyCreated = 0;
    let legacyUpdated = 0;

    try {
      for (const row of prepared) {
        // The server is the writer even when a caller bypasses the browser planner: a supplied
        // CategoryID always owns the free-text label used by POS/cost-center rules.
        const category = row.categoryId !== undefined
          ? categoryLabels.get(row.categoryId) ?? row.category
          : row.category;
        const unitId = row.unitId ?? units.byText.get(row.unit.trim().toLowerCase());
        const data = {
          nameAr: row.nameAr,
          nameEn: row.nameEn,
          unit: row.unit,
          // Unmatched free text clears a stale link instead of leaving an item pointing at a unit
          // that no longer matches what the cashier sees.
          unitId: unitId ?? null,
          category,
          // A blank cell keeps an existing link; a supplied id replaces it. Creates leave it null.
          ...(row.categoryId !== undefined ? { categoryId: row.categoryId } : {}),
          // Generated codes arrive with an Item No and GTIN. A direct POST without them leaves an
          // existing identity untouched; a new row simply stores SQL NULL in those columns.
          ...(row.itemNo !== undefined ? { itemNo: row.itemNo } : {}),
          // Cosmetic code assigned above; an existing code is never rewritten by a re-import.
          ...(itemCodesById.has(row.id) ? { itemCode: itemCodesById.get(row.id) } : {}),
          ...(row.gtin !== undefined ? { gtin: row.gtin } : {}),
          basePrice: row.basePrice,
          // A blank Excel cell leaves an existing cost alone; a supplied value replaces it.
          ...(row.costPrice !== undefined ? { costPrice: row.costPrice } : {}),
          vatRate: row.vatRate,
          // A blank controlled-status cell means "not supplied", not "clear a restriction that was
          // set in the app", so an update leaves an existing value alone.
          controlledStatus: row.controlledStatus ?? undefined,
          requiresBatchTracking: row.requiresBatchTracking,
          // Blank switch cells are absent from `data`: Prisma keeps the existing SQL value on update
          // and the column default on create. hasExpiry is the wire name for requiresExpiryDate.
          ...(row.hasExpiry !== undefined ? { requiresExpiryDate: row.hasExpiry } : {}),
          ...(row.requiresSerialNumber !== undefined ? { requiresSerialNumber: row.requiresSerialNumber } : {}),
          ...(row.requiresPrescription !== undefined ? { requiresPrescription: row.requiresPrescription } : {}),
          ...(row.isControlledDrug !== undefined ? { isControlledDrug: row.isControlledDrug } : {}),
          ...(row.isNarcotic !== undefined ? { isNarcotic: row.isNarcotic } : {}),
          // Always written: derived by the validator, never left to the SQL default on an import.
          isTaxable: row.isTaxable,
          ...(row.isTemperatureSensitive !== undefined ? { isTemperatureSensitive: row.isTemperatureSensitive } : {}),
          reorderLevel: row.reorderLevel,
          // REGISTRATION_NO maps to dbo.items.sfdaRegistrationNo; blank cells arrive here as "None".
          ...(row.registrationNo !== undefined ? { sfdaRegistrationNo: row.registrationNo } : {}),
          // Blank text cells were normalised to "None" above; vendor/manufacturer keys have also
          // been resolved to their master rows by resolveImportMasters.
          ...(row.vendorNo !== undefined ? { vendorNo: row.vendorNo } : {}),
          ...(row.manufacturerNo !== undefined ? { manufacturerNo: row.manufacturerNo } : {}),
        };
        if (row.appExisting) {
          appSnapshots.push({ kind: 'update', id: row.appExisting.id, before: row.appExisting });
          await prisma.item.update({ where: { id: itemIdToDecimal(row.appExisting.id) }, data });
          appUpdated += 1;
        } else {
          appSnapshots.push({ kind: 'create', id: row.id });
          await prisma.item.create({
            data: {
              id: itemIdToDecimal(row.id), legacyId: row.legacyId, barcode: row.barcode, ...data,
            },
          });
          appCreated += 1;
        }
        // The extra-barcode column is optional. When present it replaces that item's alias list;
        // when absent, aliases already in SQL are left alone. The .NET master keeps its single Code.
        if (row.barcodes !== undefined) {
          aliasSnapshots.push(await replaceAliases(row.appExisting?.id ?? row.id, row.barcodes));
        }
      }

      for (const row of prepared) {
        const code = row.barcode;
        const name = row.nameEn;
        if (row.legacyExisting) {
          legacySnapshots.push({ kind: 'update', id: row.legacyExisting.id, before: row.legacyExisting });
          await dotnetPos.item.update({
            where: { id: row.legacyExisting.id },
            data: { code, name, salePrice: row.basePrice, vatRate: row.vatRate, isActive: row.isActive },
          });
          legacyUpdated += 1;
        } else {
          // Id is an IDENTITY in the .NET table - let SQL assign it so the .NET application and
          // this importer can never race for the same number.
          const inserted = await dotnetPos.$queryRaw<Array<{ Id: number }>>`
            INSERT INTO dbo.item (Code, Name, SalePrice, VatRate, IsActive)
            OUTPUT INSERTED.Id
            VALUES (${code}, ${name}, ${row.basePrice}, ${row.vatRate}, ${row.isActive ? 1 : 0})
          `;
          legacySnapshots.push({ kind: 'create', id: inserted[0].Id });
          legacyCreated += 1;
        }
      }
    } catch (err) {
      // Reverse in the opposite order so a failed re-import restores the exact previous values.
      // If a compensating write itself fails, include it in the response rather than hiding it.
      const rollbackErrors: string[] = [];
      for (const snapshot of aliasSnapshots.reverse()) {
        try {
          await prisma.$executeRaw`DELETE FROM [dbo].[ItemBarcodes] WHERE [ItemId] = ${snapshot.itemId}`;
          for (const row of snapshot.before) {
            await prisma.$executeRaw`
              INSERT INTO [dbo].[ItemBarcodes] ([ItemId], [Barcode]) VALUES (${row.ItemId}, ${row.Barcode})
            `;
          }
        } catch (rollbackErr) {
          rollbackErrors.push(`ItemBarcodes ${snapshot.itemId}: ${String(rollbackErr)}`);
        }
      }
      for (const snapshot of legacySnapshots.reverse()) {
        try {
          if (snapshot.kind === 'create') {
            await dotnetPos.$executeRaw`DELETE FROM dbo.item WHERE Id = ${snapshot.id}`;
          } else {
            const b = snapshot.before;
            await dotnetPos.item.update({
              where: { id: snapshot.id },
              data: { code: b.code ?? '', name: b.name, salePrice: b.salePrice, vatRate: b.vatRate, isActive: b.isActive },
            });
          }
        } catch (rollbackErr) {
          rollbackErrors.push(`.NET item ${snapshot.id}: ${String(rollbackErr)}`);
        }
      }
      for (const snapshot of appSnapshots.reverse()) {
        try {
          if (snapshot.kind === 'create') {
            await prisma.item.delete({ where: { id: itemIdToDecimal(snapshot.id) } });
          } else {
            const b = snapshot.before;
            await prisma.item.update({
              where: { id: itemIdToDecimal(snapshot.id) },
              data: {
                barcode: b.barcode, itemNo: b.itemNo, itemCode: b.itemCode, gtin: b.gtin,
                nameAr: b.nameAr, nameEn: b.nameEn, unit: b.unit, unitId: b.unitId,
                category: b.category, categoryId: b.categoryId, basePrice: b.basePrice,
                costPrice: b.costPrice, vatRate: b.vatRate,
                controlledStatus: b.controlledStatus ?? undefined, requiresBatchTracking: b.requiresBatchTracking,
                requiresExpiryDate: b.requiresExpiryDate, requiresSerialNumber: b.requiresSerialNumber,
                requiresPrescription: b.requiresPrescription, isControlledDrug: b.isControlledDrug,
                isNarcotic: b.isNarcotic, isTaxable: b.isTaxable,
                isTemperatureSensitive: b.isTemperatureSensitive,
                reorderLevel: b.reorderLevel,
                sfdaRegistrationNo: b.sfdaRegistrationNo,
                vendorNo: b.vendorNo, manufacturerNo: b.manufacturerNo,
              },
            });
          }
        } catch (rollbackErr) {
          rollbackErrors.push(`App item ${snapshot.id}: ${String(rollbackErr)}`);
        }
      }
      rollbackErrors.push(...await rollBackMasters());
      res.status(502).json({
        error: err instanceof Error ? err.message : String(err),
        rollbackErrors,
      });
      return;
    }

    res.json({
      created: appCreated,
      updated: appUpdated,
      app: { created: appCreated, updated: appUpdated },
      legacy: { created: legacyCreated, updated: legacyUpdated },
      // Counts are informative: a master created here is already reflected in each item's stable key.
      mastersCreated,
      items: prepared.map((row) => ({
        // Terminals keep their string id; the numeric SQL key is an internal row number.
        id: row.legacyId,
        barcode: row.barcode,
        itemNo: row.itemNo ?? null,
        itemCode: itemCodesById.get(row.id) ?? row.appExisting?.itemCode ?? null,
        gtin: row.gtin ?? null,
        nameAr: row.nameAr,
        nameEn: row.nameEn,
        unit: row.unit,
        unitId: row.unitId ?? units.byText.get(row.unit.trim().toLowerCase()) ?? null,
        category: row.categoryId !== undefined
          ? categoryLabels.get(row.categoryId) ?? row.category
          : row.category,
        categoryId: row.categoryId ?? null,
        basePrice: row.basePrice,
        costPrice: row.costPrice ?? null,
        vatRate: row.vatRate,
        requiresBatchTracking: row.requiresBatchTracking,
        // Wire name matches /api/items and the offline store (positive "has expiry").
        hasExpiry: row.hasExpiry,
        requiresSerialNumber: row.requiresSerialNumber,
        requiresPrescription: row.requiresPrescription,
        isControlledDrug: row.isControlledDrug,
        isNarcotic: row.isNarcotic,
        isTaxable: row.isTaxable,
        isTemperatureSensitive: row.isTemperatureSensitive,
        reorderLevel: row.reorderLevel,
        controlledStatus: row.controlledStatus ?? null,
        isActive: row.isActive,
        registrationNo: row.registrationNo,
        vendorNo: row.vendorNo,
        manufacturerNo: row.manufacturerNo,
        barcodes: row.barcodes ?? [],
      })),
    });
  } catch (err) {
    // A code owned by a different item or an unavailable Item No is the owner's data to fix;
    // everything else (SQL/network failure) is an infrastructure error and keeps the 502 contract.
    const rollbackErrors = await rollBackMasters();
    res.status(err instanceof ImportConflict || err instanceof AutoCodeConflict ? 400 : 502)
      .json({
        error: err instanceof Error ? err.message : String(err),
        ...(rollbackErrors.length > 0 ? { rollbackErrors } : {}),
      });
  }
});
