import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { prisma } from '../db/prisma.js';
import {
  barcodeKey, isCosmeticCategory, isCosmeticImport, ITEM_IMPORT_NONE, validateItemImportBody,
  type ItemImportInput,
} from '../items/import.js';
import { assignAutoImportCodes, AutoCodeConflict } from '../items/autoCodes.js';
import { resolveImportMasters, rollbackImportMasters, type ImportMasterSnapshot } from '../items/masters.js';
import { resolveImportUnits } from '../items/units.js';
import { formatItemCode, nextItemCodes } from '../items/codes.js';
import { browserItemId, itemIdToDecimal, itemIdToNumber, nextItemId } from '../items/ids.js';
import { currentActor } from '../auditContext.js';
import { tenantOf } from '../tenant.js';
import { recordMasterDataChanges } from '../sync/changelog.js';

// Excel → item master. The browser owns file parsing and the review screen, but this endpoint is the
// only writer: it validates again, then upserts by barcode into dbo.items, the single POS catalogue.
// dbo.item is no longer written (removed 2026-12-07 so there is only one item master). Re-importing
// the same file updates the same rows, so the operation is safe to repeat; each write is
// snapshotted and rolled back on failure so the caller never gets half a file applied.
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
  packCartonSize: number | null;
  packBoxSize: number | null;
  packStripSize: number | null;
}

type AppSnapshot =
  | { kind: 'create'; id: number }
  | { kind: 'update'; id: number; before: AppRow };

interface AliasRow {
  Id: number;
  ItemId: Prisma.Decimal;
  Barcode: string;
}

interface AliasSnapshot {
  itemId: number;
  before: AliasRow[];
}

interface MaterialLinkSnapshot {
  itemId: number;
  before: Array<{ materialId: number; strengthValue: Prisma.Decimal | null; strengthUnit: string | null; sequence: number }>;
}

// A barcode claimed by a different item is a data error, not something to guess past: tell the
// owner which code to fix instead of silently reassigning a scannable identity.
class ImportConflict extends Error {}

// The alias table is small (it holds only extra codes, not primary barcodes). Reading it once is
// far cheaper than passing 6,900 ids to SQL Server: a chunked IN(...) list took ~2.4s to compile
// even when the table was empty.
async function allAliases(): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  const rows = await prisma.$queryRaw<AliasRow[]>`
    SELECT [Id], [ItemId], [Barcode] FROM [dbo].[ItemBarcodes]
    ORDER BY [Id]
  `;
  for (const row of rows) {
    const key = itemIdToNumber(row.ItemId);
    const codes = result.get(key) ?? [];
    codes.push(row.Barcode);
    result.set(key, codes);
  }
  return result;
}

// Shared row shape for the full catalogue, the paginated search and the exact barcode
// lookup. One mapper keeps the wire format identical across all three read paths.
const catalogueSelect = {
  id: true, legacyId: true, barcode: true, itemNo: true, itemCode: true, gtin: true, nameAr: true, nameEn: true, unit: true, unitId: true, category: true,
  categoryId: true, brandId: true, basePrice: true, costPrice: true, vatRate: true, controlledStatus: true,
  requiresBatchTracking: true, requiresExpiryDate: true, reorderLevel: true,
  requiresPrescription: true, isControlledDrug: true, isTaxable: true,
  isTemperatureSensitive: true, requiresSerialNumber: true, isNarcotic: true,
  sfdaRegistrationNo: true, vendorNo: true, manufacturerNo: true,
  packCartonSize: true, packBoxSize: true, packStripSize: true,
} as const;

type CatalogueRow = Prisma.ItemGetPayload<{ select: typeof catalogueSelect }>;

export interface ScientificLinkWire {
  materialId: number;
  materialCode: string;
  nameEn: string;
  nameAr: string;
  strengthValue: number | null;
  strengthUnit: string | null;
  sequence: number;
}

function toSharedCatalogItem(row: CatalogueRow, aliases: string[], scientificMaterials?: ScientificLinkWire[]) {
  // Money columns arrive as Decimal from Prisma model reads and as plain numbers from the raw
  // catalogue query below (CAST AS FLOAT) — accept both so one mapper serves both paths.
  const asNumber = (value: unknown): number =>
    typeof value === 'number' ? value : Number((value as { toNumber(): number }).toNumber());
  return {
    // SQL uses a numeric row number; terminals keep their existing string id via legacyId.
    id: browserItemId(row),
    barcode: row.barcode,
    itemNo: row.itemNo === null ? null : asNumber(row.itemNo),
    itemCode: row.itemCode,
    // Legacy rows can still carry the literal "None" placeholder in gtin (blank Excel cells
    // migrated verbatim). It is not a code - report it as no GTIN so terminals never fold it
    // into their barcode list as a phantom GTIN 2.
    gtin: row.gtin === null || row.gtin.trim().toLowerCase() === 'none' ? null : row.gtin,
    barcodes: aliases,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    unit: row.unit,
    unitId: row.unitId,
    category: row.category,
    categoryId: row.categoryId,
    brandId: row.brandId,
    basePrice: asNumber(row.basePrice),
    costPrice: row.costPrice === null ? null : asNumber(row.costPrice),
    vatRate: asNumber(row.vatRate),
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
    // Multi-level pack ladder (1 box = packBoxSize strips, 1 strip = packStripSize tablets).
    // Always present (null = no ladder) so terminals can tell "cleared on the server" apart
    // from an older payload that predates the ladder and must keep its local value.
    pack: row.packBoxSize !== null && row.packBoxSize !== undefined &&
      row.packStripSize !== null && row.packStripSize !== undefined
      ? {
          cartonSize: row.packCartonSize ?? 1,
          boxSize: row.packBoxSize,
          stripSize: row.packStripSize,
        }
      : null,
    // Scientific-material links ride the catalogue so POS search can match by material
    // name/code offline. Omitted (not empty) for items without links to keep the payload lean.
    ...(scientificMaterials && scientificMaterials.length > 0 ? { scientificMaterials } : {}),
    // isActive is branch-local pharmacy data (the SQL mirror has no column for it), so it is
    // intentionally omitted: the browser keeps its own flag and defaults new rows to active.
  };
}

// Alias codes for one page of items, instead of loading the whole alias table. Chunked
// like the import conflict checks above.
async function aliasesForItemIds(ids: number[]): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    const rows = await prisma.$queryRaw<AliasRow[]>`
      SELECT [Id], [ItemId], [Barcode] FROM [dbo].[ItemBarcodes]
      WHERE [ItemId] IN (${Prisma.join(chunk)}) ORDER BY [Id]
    `;
    for (const row of rows) {
      const key = itemIdToNumber(row.ItemId);
      result.set(key, [...(result.get(key) ?? []), row.Barcode]);
    }
  }
  return result;
}

// Scientific-material links for a set of item row numbers, grouped by item (chunked like
// aliases). Material names ride along denormalized so terminals can search by them offline.
async function scientificLinksForItemIds(ids: number[]): Promise<Map<number, ScientificLinkWire[]>> {
  const result = new Map<number, ScientificLinkWire[]>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    const rows = await prisma.itemScientificMaterial.findMany({
      where: { itemId: { in: chunk.map((id) => itemIdToDecimal(id)) } },
      orderBy: [{ sequence: 'asc' }, { material: { nameEn: 'asc' } }],
      select: {
        itemId: true, materialId: true, strengthValue: true, strengthUnit: true, sequence: true,
        material: { select: { materialCode: true, nameEn: true, nameAr: true } },
      },
    });
    for (const row of rows) {
      const key = itemIdToNumber(row.itemId);
      result.set(key, [...(result.get(key) ?? []), {
        materialId: row.materialId,
        materialCode: row.material.materialCode,
        nameEn: row.material.nameEn,
        nameAr: row.material.nameAr,
        strengthValue: row.strengthValue?.toNumber() ?? null,
        strengthUnit: row.strengthUnit,
        sequence: row.sequence,
      }]);
    }
  }
  return result;
}

// Link/material writes do not touch dbo.items, so the CatalogueVersion trigger never fires for
// them - bump the version explicitly or terminals would answer 304 and keep stale links/search.
export async function bumpCatalogueVersion(): Promise<void> {
  try {
    await prisma.$executeRaw`UPDATE [dbo].[CatalogueVersion] SET [Version] = [Version] + 1 WHERE [Id] = 1`;
  } catch {
    // Fallback fingerprint (table checksums) still changes with the writes themselves.
  }
}

// Escape LIKE wildcards in user search text; the backslash escape char is declared in SQL.
function escapeLikePattern(value: string): string {
  return value.replace(/[%_[\]\\]/g, (ch) => `\\${ch}`);
}

// Short-lived search-result cache keyed by catalogue version: any item write bumps the
// version (CatalogueVersion trigger), so a cached page can never outlive a write.
const searchCache = new Map<string, string>();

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
      INSERT INTO [dbo].[ItemBarcodes] ([ItemId], [Barcode], [CreatedBy], [CreatedById]) VALUES (${itemId}, ${code}, ${currentActor().username}, ${currentActor().id})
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

// A cosmetic primary barcode may belong to more than one item, so dbo.items is indexed to every
// owner. The import then resolves the intended row by preferredId/name instead of last-wins.
function byBarcode<T extends { barcode: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = barcodeKey(row.barcode);
    const owners = map.get(key) ?? [];
    owners.push(row);
    map.set(key, owners);
  }
  return map;
}

function sameItemName(a: string, b: string): boolean {
  return a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
}

// A cosmetic product may share its printed primary code with another cosmetic product. Anything
// else - a drug, an alias code, a GTIN - must resolve to exactly one item.
function sharedCosmeticPrimary<T extends { barcode: string; category: string; categoryId: number | null }>(
  owners: T[],
  incoming: ItemImportInput,
  code: string,
): boolean {
  return (
    isCosmeticImport(incoming) &&
    owners.length > 0 &&
    owners.every(
      (owner) =>
        barcodeKey(owner.barcode) === barcodeKey(code) &&
        isCosmeticCategory(owner.categoryId, owner.category),
    )
  );
}

// Rebuilding the catalogue costs seconds (rows + JSON encoding), but it only changes when
// an import runs or someone edits SQL directly. A trigger-maintained singleton version row
// (dbo.CatalogueVersion, bumped by AFTER triggers on dbo.items/ItemBarcodes) gives an O(1)
// version token: unchanged catalogues are served from this in-process cache, and a terminal
// that already has that version sends ?v=<token> and receives 304 before any rows are read.
// Databases without the version table fall back to the full-table checksum scan, and any
// failure falls back to a normal rebuild rather than failing the read.
interface CatalogueCache {
  version: string;
  body: string;
  /** Pre-compressed once at build time: re-gzipping 21MB per request cost ~0.8s CPU per hit. */
  gzipped: Buffer;
}

interface TableFingerprint {
  n: bigint;
  v: number | null;
}

let catalogueCache: CatalogueCache | null = null;

interface CatalogueFingerprint {
  version: string;
  // Number of dbo.items rows, returned so the browser can verify that the count it committed
  // alongside a version still matches the server. A version whose multi-MB row write never
  // persisted is repaired on the next boot instead of answering 304 forever.
  count: number;
}

async function catalogueFingerprint(): Promise<CatalogueFingerprint | null> {
  try {
    const rows = await prisma.$queryRaw<Array<{ version: bigint; itemsCount: bigint; aliasesCount: bigint }>>`
      SELECT [Version] AS version, [ItemsCount] AS itemsCount, [AliasesCount] AS aliasesCount
      FROM [dbo].[CatalogueVersion] WHERE [Id] = 1
    `;
    const row = rows[0];
    if (!row) throw new Error('catalogue version row missing');
    return {
      version: `cv${row.version}-i${row.itemsCount}-a${row.aliasesCount}`,
      count: Number(row.itemsCount),
    };
  } catch {
    try {
      const [items, aliases] = await Promise.all([
        prisma.$queryRaw<TableFingerprint[]>`
          SELECT COUNT_BIG(*) AS n, CHECKSUM_AGG(BINARY_CHECKSUM(*)) AS v FROM [dbo].[items]
        `,
        prisma.$queryRaw<TableFingerprint[]>`
          SELECT COUNT_BIG(*) AS n, CHECKSUM_AGG(BINARY_CHECKSUM(*)) AS v FROM [dbo].[ItemBarcodes]
        `,
      ]);
      const part = (row: TableFingerprint | undefined) => `${row?.n ?? 0}-${row?.v ?? 'null'}`;
      return {
        version: `${part(items[0])}.${part(aliases[0])}`,
        count: Number(items[0]?.n ?? 0),
      };
    } catch {
      return null;
    }
  }
}

/** Serve the cached catalogue body, pre-gzipped when the client accepts it (no per-hit gzip CPU). */
function sendCatalogue(
  req: { acceptsEncodings(...encodings: string[]): string | false },
  res: {
    set(field: string, value: string): unknown;
    type(kind: string): { send(body: Buffer | string): unknown };
  },
  cache: CatalogueCache,
): void {
  if (req.acceptsEncodings('gzip')) {
    res.set('Content-Encoding', 'gzip');
    res.type('application/json').send(cache.gzipped);
    return;
  }
  res.type('application/json').send(cache.body);
}

// Shared item catalogue for branch terminals. The browser is offline-first and keeps its own copy
// in localStorage; this read-only endpoint lets a terminal adopt master rows that another branch
// imported without copying that branch's stock (batches are never returned here).
itemsRouter.get('/', async (req, res) => {
  try {
    const fingerprint = await catalogueFingerprint();
    const version = fingerprint?.version ?? null;
    const requested = typeof req.query.v === 'string' ? req.query.v : null;
    if (fingerprint) {
      // The version doubles as a quoted ETag so the browser's own cache can revalidate too.
      res.set('ETag', `"${fingerprint.version}"`).set('X-Catalogue-Version', fingerprint.version);
      // Sent on 304 too: the sync only trusts a token when the count it recorded with that token
      // still matches the server, so a previous multi-MB write that never persisted forces a
      // refetch instead of an endless 304.
      res.set('X-Catalogue-Count', String(fingerprint.count));
    }
    res.set('Cache-Control', 'no-cache');
    if (version && requested === version) {
      // This terminal already has this exact catalogue. Sending 304 here avoids the rows, the JSON
      // encode and the client-side merge entirely.
      res.status(304).end();
      return;
    }
    if (version && catalogueCache?.version === version) {
      sendCatalogue(req, res, catalogueCache);
      return;
    }

    // Raw read path for the full catalogue only: Prisma hydration of 31k rows x 31 columns with
    // Decimal objects took ~5.5s; the same rows via $queryRaw with money CAST AS FLOAT (the wire
    // format converts to JS numbers anyway) measured ~3.7s against the covering index above.
    // itemNo is Decimal(8,0) by schema, so CAST AS INT is exact (max 99,999,999).
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT CAST([id] AS INT) AS [id], [legacyId], [barcode], CAST([itemNo] AS INT) AS [itemNo],
        [itemCode], [gtin], [nameAr], [nameEn], [unit], [unitId], [category], [categoryId], [brandId],
        CAST([basePrice] AS FLOAT) AS [basePrice], CAST([costPrice] AS FLOAT) AS [costPrice],
        CAST([vatRate] AS FLOAT) AS [vatRate], [controlledStatus], [requiresBatchTracking],
        [requiresExpiryDate], [reorderLevel], [requiresPrescription], [isControlledDrug], [isTaxable],
        [isTemperatureSensitive], [requiresSerialNumber], [isNarcotic], [sfdaRegistrationNo],
        [vendorNo], [manufacturerNo], [packCartonSize], [packBoxSize], [packStripSize]
      FROM [dbo].[items] ORDER BY [nameEn] ASC
    `;
    // Alternate codes are part of the shared catalogue too: a branch that never imported the file
    // must still recognise a scanned alias on boot.
    const aliases = await allAliases();
    const linksByItem = await scientificLinksForItemIds(rows.map((row) => Number(row.id)));
    const body = JSON.stringify({
      items: rows.map((row) =>
        toSharedCatalogItem(row as unknown as CatalogueRow, aliases.get(Number(row.id)) ?? [], linksByItem.get(Number(row.id))),
      ),
    });
    if (version) {
      catalogueCache = { version, body, gzipped: gzipSync(body) };
      sendCatalogue(req, res, catalogueCache);
      return;
    }
    res.type('application/json').send(body);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Paginated server-side search for screens that only need one page of the catalogue
// instead of the full multi-MB download. Code-shaped queries (barcode / itemCode / GTIN /
// Item No / alias prefixes) seek existing indexes; free-text queries fall back to a name
// contains scan, which is still far cheaper than transferring the whole catalogue.
// Results are cached per catalogue version, so any item write invalidates every page.
itemsRouter.get('/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    // Scientific-material filter (alternatives lookup): by material id, code, or name text.
    const materialIdRaw = Number.parseInt(String(req.query.materialId ?? ''), 10);
    const materialIdParam = Number.isInteger(materialIdRaw) && materialIdRaw > 0 ? materialIdRaw : null;
    const materialCodeParam = typeof req.query.materialCode === 'string' ? req.query.materialCode.trim() : '';
    const materialQ = typeof req.query.materialQ === 'string' ? req.query.materialQ.trim() : '';
    const materialRequested = materialIdParam !== null || materialCodeParam !== '' || materialQ !== '';
    const pageParsed = Number.parseInt(String(req.query.page ?? '1'), 10);
    const sizeParsed = Number.parseInt(String(req.query.pageSize ?? '50'), 10);
    const page = Number.isFinite(pageParsed) && pageParsed >= 1 ? pageParsed : 1;
    const pageSize = Number.isFinite(sizeParsed) ? Math.min(200, Math.max(1, sizeParsed)) : 50;

    const fingerprint = await catalogueFingerprint();
    const cacheKey = `${fingerprint?.version ?? 'nocache'}|${q}|${page}|${pageSize}|${materialIdParam ?? ''}|${materialCodeParam}|${materialQ}`;
    if (fingerprint) {
      res.set('ETag', `"${fingerprint.version}"`).set('X-Catalogue-Version', fingerprint.version);
      res.set('X-Catalogue-Count', String(fingerprint.count));
      const cached = searchCache.get(cacheKey);
      if (cached) {
        res.type('application/json').send(cached);
        return;
      }
    }

    const escaped = escapeLikePattern(q);
    const prefixPattern = `${escaped}%`;
    const containsPattern = `%${escaped}%`;
    // A parameterized LIKE pattern cannot seek (the optimizer cannot see it is prefix-anchored),
    // so the pattern is embedded as a quote-escaped literal; wildcards were already escaped
    // above, and single quotes are doubled so user text can never break out of the literal.
    const likeLiteral = (pattern: string) => Prisma.raw(`N'${pattern.replace(/'/g, "''")}'`);
    const prefixSql = likeLiteral(prefixPattern);
    const containsSql = likeLiteral(containsPattern);
    const isNumeric = /^\d+$/.test(q);
    const isCodeLike = q.length >= 2 && !/\s/.test(q) && /^[0-9A-Za-z@._-]+$/.test(q);

    // Resolve alias-prefix matches up front (one seek over the tiny alias table) and pass
    // the resulting id list as a plain IN condition: an IN (SELECT ...) branch inside the
    // OR made the optimizer scan (measured ~1.4 s for the count vs ~3 ms without it).
    const aliasMatchRows = q
      ? await prisma.$queryRaw<Array<{ ItemId: Prisma.Decimal }>>`
          SELECT [ItemId] FROM [dbo].[ItemBarcodes] WHERE [Barcode] LIKE ${prefixSql} ESCAPE '\\'`
      : [];
    const aliasIds = [...new Set(aliasMatchRows.map((row) => itemIdToNumber(row.ItemId)))];

    // Same treatment for Item No digit prefixes: resolve them with seekable ranges in a
    // pre-query (CAST(itemNo) LIKE and in-OR ranges both forced scans). Digit prefixes are
    // exact ranges per total length (6281, 62810-62819, ... up to DECIMAL(8,0) width).
    const itemNoIds: number[] = [];
    if (isNumeric && q.length <= 8) {
      const base = Number(q);
      const ranges: Prisma.Sql[] = [];
      for (let digits = q.length; digits <= 8; digits++) {
        const multiplier = 10 ** (digits - q.length);
        const lo = base * multiplier;
        ranges.push(Prisma.sql`i.itemNo BETWEEN ${lo} AND ${lo + multiplier - 1}`);
      }
      const rangeRows = await prisma.$queryRaw<Array<{ id: Prisma.Decimal }>>`
        SELECT i.id FROM dbo.items i WHERE ${Prisma.join(ranges, ' OR ')}`;
      itemNoIds.push(...rangeRows.map((row) => itemIdToNumber(row.id)));
    } else if (isNumeric) {
      const exactRows = await prisma.$queryRaw<Array<{ id: Prisma.Decimal }>>`
        SELECT i.id FROM dbo.items i WHERE i.itemNo = CAST(${q} AS DECIMAL(18,0))`;
      itemNoIds.push(...exactRows.map((row) => itemIdToNumber(row.id)));
    }
    const extraIds = [...new Set([...aliasIds, ...itemNoIds])];

    // Resolve the material filter to item ids up front (same pre-query pattern as aliases, so
    // the UNION below stays seek-only): materials by id/code/name, then the junction index.
    let materialItemIds: number[] = [];
    if (materialRequested) {
      const mats = await prisma.scientificMaterial.findMany({
        where: materialIdParam !== null
          ? { materialId: materialIdParam }
          : materialCodeParam
            ? { materialCode: { equals: materialCodeParam } }
            : { OR: [{ nameEn: { contains: materialQ } }, { nameAr: { contains: materialQ } }] },
        select: { materialId: true },
        take: 200,
      });
      if (mats.length > 0) {
        const links = await prisma.itemScientificMaterial.findMany({
          where: { materialId: { in: mats.map((m) => m.materialId) } },
          select: { itemId: true },
        });
        materialItemIds = [...new Set(links.map((link) => itemIdToNumber(link.itemId)))];
      }
    }

    const runSearch = async (withNames: boolean) => {
      // One UNION branch per search field so each predicate keeps its own index seek;
      // a single OR over the same predicates collapsed to heap scans in practice.
      // Phase 1 resolves the ordered page of ids (+nameEn for ordering) only, phase 2
      // fetches full rows for those ids alone instead of every match.
      const idBranches: Prisma.Sql[] = [];
      if (q || materialItemIds.length > 0) {
        const branchConds: Prisma.Sql[] = [];
        if (q) {
          branchConds.push(
            Prisma.sql`i.barcode LIKE ${prefixSql} ESCAPE '\\'`,
            Prisma.sql`i.itemCode LIKE ${prefixSql} ESCAPE '\\'`,
            Prisma.sql`(i.gtin LIKE ${prefixSql} ESCAPE '\\' AND i.gtin <> N'None')`,
          );
        }
        if (extraIds.length > 0) branchConds.push(Prisma.sql`i.id IN (${Prisma.join(extraIds)})`);
        if (materialItemIds.length > 0) branchConds.push(Prisma.sql`i.id IN (${Prisma.join(materialItemIds)})`);
        if (withNames && q) {
          branchConds.push(
            Prisma.sql`i.nameEn LIKE ${containsSql} ESCAPE '\\'`,
            Prisma.sql`i.nameAr LIKE ${containsSql} ESCAPE '\\'`,
          );
        }
        for (const cond of branchConds) {
          idBranches.push(Prisma.sql`SELECT i.id, i.nameEn FROM dbo.items i WHERE ${cond}`);
        }
      } else if (materialRequested) {
        // A known-empty material filter must not fall back to the whole catalogue.
        idBranches.push(Prisma.sql`SELECT i.id, i.nameEn FROM dbo.items i WHERE 1 = 0`);
      } else {
        idBranches.push(Prisma.sql`SELECT i.id, i.nameEn FROM dbo.items i`);
      }
      const idUnionSql = Prisma.join(idBranches, ' UNION ');
      // One execution for count + page: the window COUNT_BIG() rides along with the ordered
      // page instead of re-running the whole UNION for a separate count query (contains-searches
      // paid the union — including the name scans — twice). Only when the requested page is
      // beyond the end (no rows to carry the count) do we fall back to a dedicated count.
      const offset = (page - 1) * pageSize;
      const pageIdRows: Array<{ id: Prisma.Decimal; total: bigint }> =
        await prisma.$queryRaw<Array<{ id: Prisma.Decimal; total: bigint }>>`
          SELECT u.id, COUNT_BIG(*) OVER () AS total FROM (${idUnionSql}) u
          ORDER BY u.nameEn ASC, u.id ASC
          OFFSET ${offset} ROWS FETCH NEXT ${pageSize} ROWS ONLY`;
      let total = Number(pageIdRows[0]?.total ?? 0);
      if (pageIdRows.length === 0 && total === 0) {
        const countRows = await prisma.$queryRaw<Array<{ total: bigint }>>`
          SELECT COUNT_BIG(*) AS total FROM (${idUnionSql}) u`;
        total = Number(countRows[0]?.total ?? 0);
      }
      const pageIds = pageIdRows.map((row) => itemIdToNumber(row.id));
      const fetched = pageIds.length === 0 ? [] : await prisma.item.findMany({
        where: { id: { in: pageIds.map((id) => itemIdToDecimal(id)) } },
        select: catalogueSelect,
      });
      const byNumericId = new Map(fetched.map((row) => [itemIdToNumber(row.id), row]));
      const rows = pageIds.flatMap((id) => {
        const row = byNumericId.get(id);
        return row ? [row] : [];
      });
      return { rows, total };
    };

    let result = q && !isCodeLike ? await runSearch(true) : await runSearch(false);
    if (q && isCodeLike && result.total === 0) result = await runSearch(true);

    const aliases = await aliasesForItemIds(result.rows.map((row) => itemIdToNumber(row.id)));
    const linksByItem = await scientificLinksForItemIds(result.rows.map((row) => itemIdToNumber(row.id)));
    const body = JSON.stringify({
      items: result.rows.map((row) => toSharedCatalogItem(row, aliases.get(itemIdToNumber(row.id)) ?? [], linksByItem.get(itemIdToNumber(row.id)))),
      total: result.total,
      page,
      pageSize,
      q,
    });
    if (fingerprint) {
      if (searchCache.size >= 200) {
        const oldest = searchCache.keys().next().value;
        if (oldest !== undefined) searchCache.delete(oldest);
      }
      searchCache.set(cacheKey, body);
    }
    res.type('application/json').send(body);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Exact scan lookup: primary barcode, GTIN (the imported placeholder "None" never matches)
// or an alias code in ItemBarcodes, resolved through the existing indexes. More than one
// row is only possible for a cosmetic primary barcode shared across products.
itemsRouter.get('/by-barcode/:code', async (req, res) => {
  try {
    const code = req.params.code.trim();
    if (!code) {
      res.status(400).json({ error: 'Barcode is required.' });
      return;
    }
    // An ITM item code (or numeric Item No) typed/scanned at the till resolves the same way.
    const numericCode = /^\d+$/.test(code) ? Number(code) : null;
    const [primaryRows, aliasRows] = await Promise.all([
      prisma.item.findMany({
        where: {
          OR: [
            { barcode: code },
            { gtin: { equals: code, not: 'None' } },
            { itemCode: { equals: code } },
            ...(numericCode !== null ? [{ itemNo: numericCode }] : []),
          ],
        },
        select: catalogueSelect,
      }),
      aliasOwners([code]),
    ]);
    const byNumericId = new Map<number, CatalogueRow>();
    for (const row of primaryRows) byNumericId.set(itemIdToNumber(row.id), row);
    const aliasIds = [...new Set(aliasRows.map((row) => itemIdToNumber(row.ItemId)))].filter((id) => !byNumericId.has(id));
    if (aliasIds.length > 0) {
      const aliasItems = await prisma.item.findMany({
        where: { id: { in: aliasIds.map((id) => itemIdToDecimal(id)) } },
        select: catalogueSelect,
      });
      for (const row of aliasItems) byNumericId.set(itemIdToNumber(row.id), row);
    }
    if (byNumericId.size === 0) {
      res.status(404).json({ error: 'item_not_found' });
      return;
    }
    const rows = [...byNumericId.values()];
    const aliases = await aliasesForItemIds(rows.map((row) => itemIdToNumber(row.id)));
    const linksByItem = await scientificLinksForItemIds(rows.map((row) => itemIdToNumber(row.id)));
    res.json({ items: rows.map((row) => toSharedCatalogItem(row, aliases.get(itemIdToNumber(row.id)) ?? [], linksByItem.get(itemIdToNumber(row.id)))) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// One item's scientific-material links, for the Item Master form (which edits items by their
// browser string id, so :id accepts the numeric row id or the legacyId). Ordered by sequence.
itemsRouter.get('/:id/scientific-materials', async (req, res) => {
  try {
    const param = req.params.id;
    const numericId = /^\d+$/.test(param) ? Number(param) : null;
    const item = await prisma.item.findFirst({
      where: {
        OR: [
          { legacyId: param },
          ...(numericId !== null ? [{ id: itemIdToDecimal(numericId) }] : []),
        ],
      },
      select: { id: true },
    });
    if (!item) {
      res.status(404).json({ error: 'item_not_found' });
      return;
    }
    const links = await prisma.itemScientificMaterial.findMany({
      where: { itemId: item.id },
      orderBy: [{ sequence: 'asc' }, { material: { nameEn: 'asc' } }],
      select: {
        materialId: true,
        strengthValue: true,
        strengthUnit: true,
        sequence: true,
        material: { select: { materialCode: true, nameEn: true, nameAr: true } },
      },
    });
    res.json({
      links: links.map((link) => ({
        materialId: link.materialId,
        materialCode: link.material.materialCode,
        nameEn: link.material.nameEn,
        nameAr: link.material.nameAr,
        strengthValue: link.strengthValue?.toNumber() ?? null,
        strengthUnit: link.strengthUnit,
        sequence: link.sequence,
      })),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

itemsRouter.post('/import', requirePermission('inventory.items.import'), async (req, res) => {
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

  // Scientific-material links are validated before any write, so a bad material id can never
  // leave an item half-saved; the link replacement itself is snapshot-rolled-back below.
  const requestedMaterialIds = [...new Set(inputs.flatMap((item) => item.scientificMaterials ?? []).map((l) => l.materialId))];
  if (requestedMaterialIds.length > 0) {
    const foundMaterials = await prisma.scientificMaterial.findMany({
      where: { materialId: { in: requestedMaterialIds } },
      select: { materialId: true },
    });
    const foundIds = new Set(foundMaterials.map((m) => m.materialId));
    const missingMaterials = requestedMaterialIds.filter((id) => !foundIds.has(id));
    if (missingMaterials.length > 0) {
      res.status(400).json({ error: `Unknown scientific material id(s): ${missingMaterials.join(', ')}.` });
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
    await assignAutoImportCodes(prisma, inputs);

    // dbo.items is the only item master, so the duplicate-code guard below is the complete guard.
    const codes = inputs.map((item) => item.barcode);
    const appRowsRaw = await inChunks(codes, (chunk) =>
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
          packCartonSize: true, packBoxSize: true, packStripSize: true,
        },
      }),
    );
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

    const appByCode = byBarcode(appRows);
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
      const owners = appByCode.get(key) ?? [];
      // The browser planner sends preferredId for a row it recognised as an update, even when the
      // same printed cosmetic code also belongs to another item.
      const preferred = input.preferredId ? appByLegacyId.get(input.preferredId) : undefined;
      const named = owners.find((owner) => sameItemName(owner.nameEn, input.nameEn));
      let existing: AppRow | undefined;
      if (preferred && barcodeKey(preferred.barcode) === key) {
        existing = preferred;
      } else if (owners.length === 1) {
        const owner = owners[0];
        // A different cosmetic name on the same printed primary code is a NEW product, not a rename
        // of the existing one. Everything else keeps the old "barcode match = update" behaviour.
        const newCosmetic =
          barcodeKey(owner.barcode) === key &&
          isCosmeticCategory(owner.categoryId, owner.category) &&
          isCosmeticImport(input) &&
          !sameItemName(owner.nameEn, input.nameEn);
        existing = newCosmetic ? undefined : owner;
      } else if (owners.length > 1) {
        if (named) existing = named;
        else if (!sharedCosmeticPrimary(owners, input, key)) {
          throw new ImportConflict(
            `Barcode ${input.barcode} belongs to more than one item and cannot be resolved safely; give this row a unique code.`,
          );
        }
      }

      const id = existing?.id ?? allocateRowNumber();
      const legacyId = existing?.legacyId ?? allocateLegacyId(input.preferredId);
      return { ...input, id, legacyId, appExisting: existing };
    });

    // Every item needs a stable ITM-001 code. Created rows (and older rows that still have none) get
    // one from the highest suffix already in SQL, so two branches cannot invent the same code.
    const codeNeeded = prepared.filter((row) => !formatItemCode(row.appExisting?.itemCode));
    const generatedCodes = await nextItemCodes(prisma, codeNeeded.length);
    const itemCodesById = new Map<number, string>(codeNeeded.map((row, index) => [row.id, generatedCodes[index]]));

    // A scanned code must name exactly one product - except a cosmetic PRIMARY barcode, which may
    // legitimately repeat. Check every code in the file (primary, alias and GTIN) against the
    // main-Barcode column, the GTIN column and the ItemBarcodes table before writing.
    const gtinCodes = inputs
      .map((item) => item.gtin?.trim() ?? '')
      .filter((code) => code !== '' && barcodeKey(code) !== barcodeKey(ITEM_IMPORT_NONE));
    const incomingCodes = [
      ...inputs.map((item) => item.barcode),
      ...inputs.flatMap((item) => item.barcodes ?? []),
      ...gtinCodes,
    ];
    if (incomingCodes.length > 0) {
      const [aliases, mains, gtins] = await Promise.all([
        aliasOwners(incomingCodes),
        inChunks(incomingCodes, (chunk) => prisma.item.findMany({
          where: { barcode: { in: chunk } },
          select: { id: true, barcode: true },
        })),
        inChunks(incomingCodes, (chunk) => prisma.item.findMany({
          where: { gtin: { in: chunk } },
          select: { id: true, gtin: true },
        })),
      ]);
      const addOwner = (map: Map<string, Set<number>>, code: string, id: number) => {
        const key = barcodeKey(code);
        const owners = map.get(key) ?? new Set<number>();
        owners.add(id);
        map.set(key, owners);
      };
      const aliasByCode = new Map<string, Set<number>>();
      for (const row of aliases) addOwner(aliasByCode, row.Barcode, itemIdToNumber(row.ItemId));
      const mainByCode = new Map<string, Set<number>>();
      for (const row of mains) addOwner(mainByCode, row.barcode, itemIdToNumber(row.id));
      const gtinByCode = new Map<string, Set<number>>();
      for (const row of gtins) {
        if (row.gtin) addOwner(gtinByCode, row.gtin, itemIdToNumber(row.id));
      }

      const otherOwners = (map: Map<string, Set<number>>, key: string, ownId?: number) => {
        const result = new Set<number>();
        for (const id of map.get(key) ?? []) if (id !== ownId) result.add(id);
        return result;
      };

      for (const row of prepared) {
        const ownId = row.appExisting?.id;
        const checks = [
          { code: row.barcode, primary: true },
          ...(row.barcodes ?? []).map((code) => ({ code, primary: false })),
          ...(row.gtin &&
          barcodeKey(row.gtin) !== barcodeKey(row.barcode) &&
          barcodeKey(row.gtin) !== barcodeKey(ITEM_IMPORT_NONE)
            ? [{ code: row.gtin, primary: false }]
            : []),
        ];
        for (const check of checks) {
          if (!check.code) continue;
          const key = barcodeKey(check.code);
          const aliasOthers = otherOwners(aliasByCode, key, ownId);
          const mainOthers = otherOwners(mainByCode, key, ownId);
          const gtinOthers = otherOwners(gtinByCode, key, ownId);
          if (aliasOthers.size === 0 && mainOthers.size === 0 && gtinOthers.size === 0) continue;

          const sharedCosmetic =
            check.primary &&
            aliasOthers.size === 0 &&
            gtinOthers.size === 0 &&
            isCosmeticImport(row) &&
            [...mainOthers].every((id) => {
              const owner = appById.get(id);
              return (
                !!owner &&
                barcodeKey(owner.barcode) === key &&
                isCosmeticCategory(owner.categoryId, owner.category)
              );
            });
          if (sharedCosmetic) continue;

          throw new ImportConflict(
            `Barcode ${check.code} already belongs to another item; only a cosmetic primary barcode may be shared.`,
          );
        }
      }
    }

    const appSnapshots: AppSnapshot[] = [];
    const aliasSnapshots: AliasSnapshot[] = [];
    const materialSnapshots: MaterialLinkSnapshot[] = [];
    let appCreated = 0;
    let appUpdated = 0;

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
          // Set explicitly for the filtered barcode index (an AFTER trigger is too late on INSERT).
          isCosmeticBarcode: isCosmeticCategory(row.categoryId, category),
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
          // Pack ladder: present (object or explicit null) replaces the SQL ladder - the Item
          // Master always sends it, Excel rows omit it and leave the existing ladder untouched.
          ...(row.pack !== undefined ? {
            packCartonSize: row.pack?.cartonSize ?? null,
            packBoxSize: row.pack?.boxSize ?? null,
            packStripSize: row.pack?.stripSize ?? null,
          } : {}),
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
        // when absent, aliases already in SQL are left alone.
        if (row.barcodes !== undefined) {
          aliasSnapshots.push(await replaceAliases(row.appExisting?.id ?? row.id, row.barcodes));
        }
        // Scientific-material links: present (possibly empty) replaces the item's links;
        // absent leaves them untouched. Snapshot first so a later failure restores them -
        // link rollback runs BEFORE item rollback below, or created items could not delete.
        if (row.scientificMaterials !== undefined) {
          const linkItemId = row.appExisting?.id ?? row.id;
          const before = await prisma.itemScientificMaterial.findMany({
            where: { itemId: itemIdToDecimal(linkItemId) },
            select: { materialId: true, strengthValue: true, strengthUnit: true, sequence: true },
          });
          materialSnapshots.push({ itemId: linkItemId, before });
          await prisma.itemScientificMaterial.deleteMany({ where: { itemId: itemIdToDecimal(linkItemId) } });
          if (row.scientificMaterials.length > 0) {
            const actor = currentActor();
            await prisma.itemScientificMaterial.createMany({
              data: row.scientificMaterials.map((link) => ({
                itemId: itemIdToDecimal(linkItemId),
                materialId: link.materialId,
                strengthValue: link.strengthValue !== undefined ? new Prisma.Decimal(link.strengthValue) : null,
                strengthUnit: link.strengthUnit ?? null,
                sequence: link.sequence,
                createdBy: actor.username,
                createdById: actor.id,
              })),
            });
          }
        }
      }
    } catch (err) {
      // Reverse in the opposite order so a failed re-import restores the exact previous values.
      // If a compensating write itself fails, include it in the response rather than hiding it.
      const rollbackErrors: string[] = [];
      for (const snapshot of materialSnapshots.reverse()) {
        try {
          await prisma.itemScientificMaterial.deleteMany({ where: { itemId: itemIdToDecimal(snapshot.itemId) } });
          if (snapshot.before.length > 0) {
            const actor = currentActor();
            await prisma.itemScientificMaterial.createMany({
              data: snapshot.before.map((link) => ({
                itemId: itemIdToDecimal(snapshot.itemId),
                materialId: link.materialId,
                strengthValue: link.strengthValue,
                strengthUnit: link.strengthUnit,
                sequence: link.sequence,
                createdBy: actor.username,
                createdById: actor.id,
              })),
            });
          }
        } catch (rollbackErr) {
          rollbackErrors.push(`ItemScientificMaterials ${snapshot.itemId}: ${String(rollbackErr)}`);
        }
      }
      for (const snapshot of aliasSnapshots.reverse()) {
        try {
          await prisma.$executeRaw`DELETE FROM [dbo].[ItemBarcodes] WHERE [ItemId] = ${snapshot.itemId}`;
          for (const row of snapshot.before) {
            await prisma.$executeRaw`
              INSERT INTO [dbo].[ItemBarcodes] ([ItemId], [Barcode], [CreatedBy], [CreatedById]) VALUES (${row.ItemId}, ${row.Barcode}, ${currentActor().username}, ${currentActor().id})
            `;
          }
        } catch (rollbackErr) {
          rollbackErrors.push(`ItemBarcodes ${snapshot.itemId}: ${String(rollbackErr)}`);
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
                packCartonSize: b.packCartonSize, packBoxSize: b.packBoxSize, packStripSize: b.packStripSize,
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

    // Link-only changes never touch dbo.items, so the version trigger does not fire for them.
    if (inputs.some((item) => item.scientificMaterials !== undefined)) await bumpCatalogueVersion();

    // POS Sync Phase 5: append master-data changes for branch pull-appliers. Best-effort by
    // design — the full catalogue sync above remains the safety net if this log write is lost.
    try {
      const changedRows = prepared.length
        ? await prisma.item.findMany({
            where: { id: { in: prepared.map((row) => itemIdToDecimal(row.id)) } },
            select: catalogueSelect,
          })
        : [];
      const changedAliases = changedRows.length
        ? await aliasesForItemIds(changedRows.map((row) => itemIdToNumber(row.id)))
        : new Map<number, string[]>();
      await recordMasterDataChanges(prisma, {
        companyId: tenantOf(req).companyId,
        changedBy: currentActor().username,
        changes: changedRows.map((row) => ({
          entityType: 'Item',
          entityId: browserItemId(row),
          operation: 'upsert' as const,
          payload: toSharedCatalogItem(row, changedAliases.get(itemIdToNumber(row.id)) ?? []),
        })),
      });
    } catch (err) {
      console.error('[sync] master-data changelog write failed:', err instanceof Error ? err.message : String(err));
    }

    res.json({
      created: appCreated,
      updated: appUpdated,
      app: { created: appCreated, updated: appUpdated },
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
        // Echoed only when the caller sent links, so adoption never clears existing ones.
        ...(row.scientificMaterials !== undefined ? { scientificMaterials: row.scientificMaterials } : {}),
        // Same contract for the pack ladder: echoed only when the caller sent one (or a clear).
        ...(row.pack !== undefined ? { pack: row.pack } : {}),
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
