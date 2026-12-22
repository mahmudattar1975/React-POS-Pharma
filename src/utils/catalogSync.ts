// One place that turns the shared SQL catalogue (GET /api/items) into offline-store rows and adopts
// them. App.tsx runs this on boot; the Item Master "Sync from server" button runs it on demand, so a
// row inserted or imported straight into dotnet_pos.dbo.items can appear without a full page reload.
import {
  getSharedCatalog,
  readCatalogCount,
  writeCatalogVersion,
  type SharedCatalogItem,
  type SharedCatalogOptions,
} from '../api/catalogApi';
import { CATALOG_STORE_NAME, useCatalogStore, type ImportedItemRow } from '../store/catalogStore';
import { itemsPersistError } from './tenantStorage';

// The wire row carries the SQL identity plus the shared master fields; the offline store keeps
// branch-local data (isActive, directions, Wasfaty mapping) from the merge in
// upsertImportedItems, so this mapping must only supply what SQL actually owns. The pack
// ladder is SQL-owned now: object sets it, explicit null clears it, absent (older server)
// leaves this terminal's own ladder alone.
// Returns ImportedItemRow (not Item) because the pack ladder keeps its wire shape here:
// object = set, explicit null = cleared on the server, absent = older payload.
export function sharedCatalogRowsToItems(rows: SharedCatalogItem[]): ImportedItemRow[] {
  return rows.map((row) => ({
    id: row.id,
    barcode: row.barcode,
    // Server-generated cosmetic codes and their Item No are shared master identity.
    itemNo: row.itemNo ?? undefined,
    itemCode: row.itemCode ?? undefined,
    gtin: row.gtin ?? undefined,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    unit: row.unit,
    unitId: row.unitId,
    category: row.category,
    categoryId: row.categoryId,
    brandId: row.brandId ?? undefined,
    basePrice: row.basePrice,
    costPrice: row.costPrice ?? undefined,
    vatRate: row.vatRate,
    requiresBatchTracking: row.requiresBatchTracking,
    hasExpiry: row.hasExpiry,
    reorderLevel: row.reorderLevel,
    controlledStatus: row.controlledStatus ?? undefined,
    // Item-master flags are SQL-backed; SQL is authoritative for every terminal.
    requiresPrescription: row.requiresPrescription,
    isControlledDrug: row.isControlledDrug,
    isTaxable: row.isTaxable,
    isTemperatureSensitive: row.isTemperatureSensitive,
    requiresSerialNumber: row.requiresSerialNumber,
    isNarcotic: row.isNarcotic,
    // Aliases and the optional registration/vendor/manufacturer keys are shared master data.
    barcodes: row.barcodes,
    registrationNo: row.registrationNo ?? undefined,
    vendorNo: row.vendorNo ?? undefined,
    manufacturerNo: row.manufacturerNo ?? undefined,
    // Scientific-material links (with denormalized names) ride the catalogue for POS search.
    scientificMaterials: row.scientificMaterials ?? undefined,
    // Preserve the set/cleared/absent distinction: undefined only when an older server
    // sent no ladder at all, null when the shared ladder was cleared.
    pack: row.pack === undefined ? undefined : row.pack ? { ...row.pack } : null,
    // isActive is intentionally absent: upsertImportedItems keeps this terminal's own flag and
    // only defaults genuinely new rows to active.
  }));
}

// Fetch the full shared catalogue and merge it into this terminal's offline store. Returns the
// number of rows the server sent; 0 means the server has an empty catalogue, which leaves the
// local copy untouched rather than wiping it. `null` means the server's ETag matched the copy this
// terminal already has, so nothing was downloaded, parsed, merged or rewritten.
export async function syncSharedCatalog(
  signal?: AbortSignal,
  options: SharedCatalogOptions = {},
): Promise<number | null> {
  let result = await getSharedCatalog(signal, options);
  // A terminal can hold a version token whose rows never persisted (a quota failure during the
  // multi-MB write). The count committed with the version makes one cheap 304 enough to prove the
  // local copy is complete; when it is missing (a pre-fix terminal) or no longer matches the
  // server, fetch the body once without ?v= instead of reporting "already up to date" forever.
  if (result.notModified && !options.force) {
    const committedCount = readCatalogCount();
    if (result.total !== null && committedCount !== result.total) {
      result = await getSharedCatalog(signal, { force: true });
    }
  }
  if (result.notModified) return null;
  if (result.items.length === 0) return 0;
  useCatalogStore.getState().upsertImportedItems(sharedCatalogRowsToItems(result.items));
  // Commit the version and its row count only once the rows are in storage. If the write hit the
  // quota, leave the previous pair (or nothing) so the next boot refetches and the check above heals.
  if (result.version && itemsPersistError(CATALOG_STORE_NAME) === null) {
    writeCatalogVersion(result.version, result.total);
  }
  return result.items.length;
}
