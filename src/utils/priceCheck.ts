import type { Batch, Item, Offer } from '../types/catalog';
import type { CustomerTier } from '../types/customer';
import { fefoSort, isExpired } from './fefo';
import { gtinCandidates, looksLikeGs1, parseGs1 } from './gs1';
import { isCosmeticItem } from './itemCategories';
import { PACK_LEVEL_LABEL } from './packUnits';
import { priceCartLine, resolveSalePrice } from './pricing';
import { isWasfatyCoveredItem, wasfatyPricingBatch, wasfatyPricingItem } from './wasfaty';

export type PriceCheckStatus =
  | 'ok'
  | 'not-found'
  | 'out-of-stock'
  | 'all-batches-expired'
  | 'expired-batch'
  | 'no-batch-matched'
  | 'choose-item';

export interface PriceCheckItemOption {
  id: string;
  nameEn: string;
  nameAr: string;
  barcode: string;
}

export interface PriceCheckResult {
  status: PriceCheckStatus;
  query: string;
  itemId?: string;
  itemNameEn?: string;
  itemNameAr?: string;
  batchNo?: string;
  expiryDate?: string | null;
  unit?: string;
  unitPriceExclVat?: number;
  saleUnitPriceExclVat?: number;
  netUnitPriceExclVat?: number;
  totalInclVat?: number;
  vatRate?: number;
  vatAmount?: number;
  discountAmount?: number;
  offerLabel?: string;
  stockQtyOnHand?: number;
  stockUnit?: string;
  nupcoCode?: string;
  wasfatyEligible?: boolean;
  wasfatyCovered?: boolean;
  wasfatyPrice?: number;
  options?: PriceCheckItemOption[];
}

export interface PriceCheckContext {
  findItemsByBarcode: (code: string) => Item[];
  batchesForItem: (itemId: string) => Batch[];
  offers: Offer[];
  customerTier: CustomerTier;
  branchId?: string;
  wasfatySession?: boolean;
}

function withStatus(query: string, status: PriceCheckStatus): PriceCheckResult {
  return { status, query };
}

function itemFields(item: Item): Pick<PriceCheckResult, 'itemId' | 'itemNameEn' | 'itemNameAr'> {
  return { itemId: item.id, itemNameEn: item.nameEn, itemNameAr: item.nameAr };
}

function itemOption(item: Item): PriceCheckItemOption {
  return { id: item.id, nameEn: item.nameEn, nameAr: item.nameAr, barcode: item.barcode };
}

export function checkPrice(rawScan: string, context: PriceCheckContext, selectedItemId?: string): PriceCheckResult {
  const query = rawScan.trim();
  if (!query) return withStatus(query, 'not-found');

  const gs1 = looksLikeGs1(query) ? parseGs1(query) : undefined;
  const lookupCodes = gs1?.gtin ? gtinCandidates(gs1.gtin) : [query];
  const candidates: Item[] = [];
  const addCandidate = (candidate: Item | undefined) => {
    if (candidate && !candidates.some((i) => i.id === candidate.id)) candidates.push(candidate);
  };

  // `scan` checks ERP before local catalog; this read-only helper consumes an already-loaded
  // read-only snapshot. Callers must not use `upsertErpItem`, `addLineForBatch`, `pickItem`, `scan`.
  for (const code of lookupCodes) {
    for (const item of context.findItemsByBarcode(code)) addCandidate(item);
  }
  for (const item of context.findItemsByBarcode(query)) addCandidate(item);

  if (candidates.length === 0) return withStatus(query, 'not-found');

  let item = candidates[0];
  if (selectedItemId) {
    const selected = candidates.find((candidate) => candidate.id === selectedItemId);
    if (!selected) return withStatus(query, 'not-found');
    item = selected;
  } else if (candidates.length > 1 && !(gs1?.batchNo || gs1?.expiryDate)) {
    const sharedCode = candidates[0].barcode.trim().toLowerCase();
    const sharedCosmetic =
      sharedCode !== '' &&
      candidates.every((c) => c.barcode.trim().toLowerCase() === sharedCode && isCosmeticItem(c));
    if (sharedCosmetic) {
      return { ...withStatus(query, 'choose-item'), options: candidates.map(itemOption) };
    }
  }

  const onHand = fefoSort(context.batchesForItem(item.id));
  if (onHand.length === 0) return { ...withStatus(query, 'out-of-stock'), ...itemFields(item) };

  const namedBatchRequired = !!gs1?.batchNo || !!gs1?.expiryDate;
  const matchesNamedBatch = (batch: Batch): boolean => {
    if (gs1?.batchNo) return batch.batchNo === gs1.batchNo;
    if (gs1?.expiryDate) return batch.expiryDate === gs1.expiryDate;
    return true;
  };

  let batch: Batch | undefined;
  if (namedBatchRequired) {
    const named = onHand.find(matchesNamedBatch);
    if (named && isExpired(named.expiryDate)) {
      return { ...withStatus(query, 'expired-batch'), ...itemFields(item), batchNo: named.batchNo, expiryDate: named.expiryDate };
    }
    const available = onHand.filter((b) => !isExpired(b.expiryDate));
    if (available.length === 0) return { ...withStatus(query, 'all-batches-expired'), ...itemFields(item) };
    batch = available.find(matchesNamedBatch);
    if (!batch) return { ...withStatus(query, 'no-batch-matched'), ...itemFields(item) };
  } else {
    const available = onHand.filter((b) => !isExpired(b.expiryDate));
    if (available.length === 0) return { ...withStatus(query, 'all-batches-expired'), ...itemFields(item) };
    batch = available[0]; // FEFO, matching `pickItem` / `resolveScannedItem`.
  }

  const covered = !!context.wasfatySession && isWasfatyCoveredItem(item);
  const priced = priceCartLine(
    wasfatyPricingItem(item, covered),
    wasfatyPricingBatch(batch, covered, item),
    1,
    covered ? [] : context.offers,
    covered ? 'normal' : context.customerTier,
    undefined,
    undefined,
    'box',
    0,
    false,
    context.branchId,
  );

  const unitPriceExclVat = resolveSalePrice(item, batch, item.pack ? 'box' : undefined);
  return {
    status: 'ok',
    query,
    ...itemFields(item),
    batchNo: batch.batchNo,
    expiryDate: batch.expiryDate,
    unit: item.pack ? PACK_LEVEL_LABEL.box : item.unit,
    unitPriceExclVat,
    saleUnitPriceExclVat: priced.unitPrice,
    netUnitPriceExclVat: priced.netExclVat,
    totalInclVat: priced.totalInclVat,
    vatRate: priced.vatRate,
    vatAmount: priced.vatAmount,
    discountAmount: priced.discountAmount,
    offerLabel: priced.offerLabel,
    stockQtyOnHand: batch.qtyOnHand,
    stockUnit: item.pack ? 'tablets' : item.unit,
    nupcoCode: item.nupcoCode,
    wasfatyEligible: isWasfatyCoveredItem(item),
    wasfatyCovered: covered,
    wasfatyPrice: item.wasfatyPrice,
  };
}
