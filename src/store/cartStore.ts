import { create } from 'zustand';
import type { Item, Batch, PackLevel } from '../types/catalog';
import type { CartLine } from '../types/cart';
import type { DosageSnapshot } from '../types/dosage';
import type { Customer, CustomerTier } from '../types/customer';
import type { WasfatySession } from '../types/wasfaty';
import type { DrugSerial } from '../types/serial';
import { isWasfatyCoveredItem, wasfatyPricingBatch, wasfatyPricingItem } from '../utils/wasfaty';
import { useCatalogStore } from './catalogStore';
import { useCustomerStore } from './customerStore';
import { seedCustomers } from '../utils/seedData';
import { gtinCandidates, looksLikeGs1, normalizeGtin, parseGs1, serialKey, type ParsedGs1 } from '../utils/gs1';
import { fefoSort, isExpired } from '../utils/fefo';
import { isCosmeticItem } from '../utils/itemCategories';
import {
  priceCartLine,
  computeCartTotals,
  activeOfferFor,
  allocateBogoFreeUnits,
  type CartTotals,
} from '../utils/pricing';
import { sellableQty, tabletsPerUnit, toBaseQty } from '../utils/packUnits';
import { currentBranchId } from '../utils/branchScope';

export type ScanResult =
  | { type: 'added'; item: Item }
  | { type: 'not-found' }
  | { type: 'out-of-stock'; item: Item }
  | { type: 'no-batch-matched'; itemNameEn: string; scannedBatchNo?: string; availableBatchNos?: string[] }
  // The same physical pack was already scanned into this basket. RSD identifies a sale by
  // (GTIN, serial), so selling one unit twice is never a legitimate quantity change.
  | { type: 'duplicate-serial'; itemNameEn: string; serialNo: string }
  // The named GS1 batch is on hand but its expiry date has passed. Kept distinct from
  // no-batch-matched so the cashier hears why the scan was refused, not that the lot is missing.
  | { type: 'expired-batch'; itemNameEn: string; batchNo: string }
  // Every batch on this terminal is expired. Distinct from out-of-stock: stock exists, but none of
  // it may be sold, and the cashier can still check the other branches.
  | { type: 'all-batches-expired'; item: Item }
  // More than one product answers to the scanned code (allowed for cosmetics). The cashier must
  // choose the pack in front of them; the till must never silently sell the first match.
  | { type: 'choose-item'; items: Item[]; scan: string }
  | { type: 'choose-batch'; item: Item; batches: Batch[]; expiredBatches?: Batch[]; scannedBatchId?: string };

interface CartState {
  lines: CartLine[];
  customer: Customer;
  // The active Wasfaty (NUPCO e-prescription) dispense. Null for an ordinary retail sale. Starting
  // one re-flags every line already in the basket: items on the approved list are covered (patient
  // share 0.00), everything else stays a normal patient-paid line in the same basket.
  wasfatySession: WasfatySession | null;
  startWasfaty: (session: WasfatySession) => void;
  endWasfaty: () => void;
  setCustomer: (c: Customer) => void;
  totals: () => CartTotals;
  scan: (rawScan: string) => ScanResult;
  // Resolves the item the cashier picked from a choose-item scan. Re-parses the original scan so
  // a GS1 DataMatrix still targets its named batch/serial instead of falling back to FEFO.
  chooseItem: (item: Item, rawScan?: string) => ScanResult;
  pickItem: (item: Item) => ScanResult;
  // packLevel defaults to 'box' for a packed item and is ignored for an item without a pack ladder.
  // `serial` is one physical unit read from its GS1 DataMatrix: it is appended to the line and the
  // line's qty follows the number of serials, never the other way round. Returns false when the
  // shelf has no stock left for the unit, so a scan never claims a sale that could not be added.
  // An expired batch is refused here too: a stale picker or a cached search result must never turn a
  // past-date lot into a sale line.
  addLineForBatch: (item: Item, batch: Batch, qty: number, packLevel?: PackLevel, serial?: DrugSerial) => boolean;
  // Cashier switches a line between box / strip / tablet. Quantities are converted so the same
  // physical amount stays on the line (2 boxes -> 24 tablets), and prices re-derive from the box.
  // Refused for a serialised line: the pack identity belongs to one selling level, so converting it
  // would silently lose which pill box the serial refers to.
  setLinePackLevel: (lineId: string, packLevel: PackLevel) => void;
  // Optional patient directions for one cart line. Passing undefined removes them. The snapshot
  // (not just the master id) is kept on the line so repricing the cart cannot alter what will print.
  setLineDosage: (lineId: string, dosage: DosageSnapshot | undefined) => void;
  // Returns what was actually applied vs. what was asked for, so the UI can warn the cashier when
  // the requested quantity was silently clamped to what's on hand (see POSPage's qty input) -
  // previously this just capped the value with no indication anything had been short-filled.
  updateQty: (lineId: string, qty: number) => { appliedQty: number; requestedQty: number };
  setLineDiscount: (lineId: string, discount: { type: 'amount' | 'percent'; value: number } | null) => void;
  removeLine: (lineId: string) => void;
  // Reinstate a held-cart snapshot exactly, preserving line ids, per-line discounts, dosage,
  // serials, Wasfaty + prescription-adjacent cart fields. Checkout revalidates stock/expiry.
  restoreCart: (snapshot: { lines: CartLine[]; customer: Customer; wasfatySession: WasfatySession | null }) => void;
  clear: () => void;
}

function manualDiscountOf(l: CartLine): { type: 'amount' | 'percent'; value: number } | undefined {
  return l.manualDiscountType && l.manualDiscountValue ? { type: l.manualDiscountType, value: l.manualDiscountValue } : undefined;
}

// Prices every line together rather than one at a time: a BOGO offer's bundle count has to span
// all of an item's batch lines (see allocateBogoFreeUnits), otherwise splitting one item over two
// batches makes each line look like it's under the buy quantity and the offer is lost.
function priceLines(lines: CartLine[], tier: CustomerTier): CartLine[] {
  const { itemById, batchById, offers } = useCatalogStore.getState();
  const today = new Date().toISOString().slice(0, 10);

  const linesByItem = new Map<string, CartLine[]>();
  for (const line of lines) {
    const group = linesByItem.get(line.itemId);
    if (group) group.push(line);
    else linesByItem.set(line.itemId, [line]);
  }

  const bogoFreeBaseQtyByLine = new Map<string, number>();
  const bogoOfferInEffectByItem = new Set<string>();
  for (const [itemId, itemLines] of linesByItem) {
    const item = itemById(itemId);
    if (!item) continue;
    const allocation = allocateBogoFreeUnits(
      activeOfferFor(item, offers, today, currentBranchId()),
      itemLines.map((l) => ({
        id: l.id,
        qty: l.qty,
        // Bundles are counted on the BOX, so each line's tablets are what get summed across
        // batches and selling levels (a box + loose tablets can still complete one bundle).
        baseQty: item.pack ? toBaseQty(item.pack, l.packLevel ?? 'box', l.qty) : l.qty,
      })),
      item.pack
    );
    allocation.forEach((freeBaseQty, lineId) => bogoFreeBaseQtyByLine.set(lineId, freeBaseQty));
    if (allocation.size > 0) bogoOfferInEffectByItem.add(itemId);
  }

  return lines.map((l) => {
    const item = itemById(l.itemId);
    const batch = batchById(l.batchId);
    if (!item || !batch) return l;
    const covered = !!l.wasfaty;
    // Money model Option A: a covered line is invoiced at the NUPCO-approved price, with no offer,
    // manual discount or tier discount - the claim must equal the line total, and NUPCO's approved
    // price is not a promotional price. The batch's ERP sale-price override is ignored for the same
    // reason (see wasfatyPricingBatch). Non-covered lines keep their normal pricing untouched.
    const priced = priceCartLine(
      wasfatyPricingItem(item, covered),
      wasfatyPricingBatch(batch, covered, item),
      l.qty,
      covered ? [] : offers,
      covered ? 'normal' : tier,
      l.id,
      covered ? undefined : manualDiscountOf(l),
      l.packLevel ?? 'box',
      covered ? 0 : bogoFreeBaseQtyByLine.get(l.id) ?? 0,
      covered ? false : bogoOfferInEffectByItem.has(l.itemId),
      currentBranchId()
    );
    // priceCartLine rebuilds the whole line from the item/batch, so fields that are NOT pricing
    // inputs have to be carried across explicitly. Directions and the Wasfaty coverage snapshot are
    // two of them: changing qty/level/customer must never drop the patient's directions or turn a
    // covered line back into a private one.
    return {
      ...priced,
      dosage: l.dosage,
      wasfaty: l.wasfaty,
      nupcoCode: l.nupcoCode,
      // Serialised units are identity, not pricing: every reprice (qty, customer, Wasfaty) must
      // carry the scanned packs across unchanged or the sale loses the units RSD has to report.
      serials: l.serials,
    };
  });
}

function hasSerials(line: CartLine): boolean {
  return (line.serials?.length ?? 0) > 0;
}

function findSerialInCart(lines: CartLine[], serial: DrugSerial): boolean {
  const key = serialKey(serial.gtin, serial.serialNo);
  return lines.some((l) => l.serials?.some((s) => serialKey(s.gtin, s.serialNo) === key));
}

function walkInCustomer(): Customer {
  return useCustomerStore.getState().byId('cus-walkin') ?? seedCustomers[0];
}

// Tablets already promised to other lines on the same batch. A packed product can sit in the cart
// twice - once by the box and once as loose tablets - and those two lines must share one shelf
// balance, otherwise each line alone looks affordable and the pair oversells the batch.
function baseUnitsReserved(lines: CartLine[], batchId: string, exceptLineId?: string): number {
  return lines
    .filter((l) => l.batchId === batchId && l.id !== exceptLineId)
    .reduce((sum, l) => sum + (l.baseQty ?? l.qty), 0);
}

// Largest whole number of `level` that still fits on the shelf after `reservedBase` tablets have
// been given to the batch's other lines.
function maxSellableQty(
  item: Item,
  batch: Batch,
  level: PackLevel,
  reservedBase: number
): number {
  const remaining = Math.max(0, batch.qtyOnHand - reservedBase);
  return item.pack ? sellableQty(item.pack, level, remaining) : remaining;
}

function resolveScannedItem(
  get: () => CartState,
  originalItem: Item,
  gs1: ParsedGs1 | undefined,
): ScanResult {
  const state = useCatalogStore.getState();
  // Guard against stale/duplicate local item records: if this record has no sellable batches but
  // another record with same barcode/itemNo does, use it (local-store ID drift).
  let item = originalItem;
  let onHandBatches = state.batchesForItem(item.id);
  if (onHandBatches.length === 0) {
    const sameBarcode = item.barcode ? state.findItemsByBarcode(item.barcode) : [];
    const sameItemNo = item.itemNo !== undefined ? state.items.filter((c) => c.itemNo === item.itemNo) : [];
    const alt = [...sameBarcode, ...sameItemNo].find((c) => c.id !== item.id && state.batchesForItem(c.id).some((b) => b.qtyOnHand > 0 && !b.quarantined));
    if (alt) {
      item = alt;
      onHandBatches = state.batchesForItem(item.id);
    }
  }
  // A GS1 scan names a specific batch - go straight to it instead of asking the cashier to pick.
  // The batch number is the match key: an expiry-only match can silently land on a different lot
  // with the same date, which would decrement the wrong stock and report the wrong lot to RSD.
  // Expiry is only a fallback for the older GS1 payloads that carry no batch AI at all.
  if (gs1?.batchNo || gs1?.expiryDate) {
    const onHand = fefoSort(onHandBatches);
    if (onHand.length === 0) return { type: 'out-of-stock', item };
    const normalizeBatch = (v: string | undefined) => (v ?? '').trim().toUpperCase();
    const matchesNamedBatch = (b: Batch) =>
      gs1.batchNo ? normalizeBatch(b.batchNo) === normalizeBatch(gs1.batchNo) : b.expiryDate === gs1.expiryDate;
    // Match against the full shelf first. If the scanned lot exists but has passed its date, say
    // so instead of falling through to another batch with the same expiry (or to "not found").
    const named = onHand.find(matchesNamedBatch);
    if (named && isExpired(named.expiryDate)) {
      return { type: 'expired-batch', itemNameEn: item.nameEn, batchNo: named.batchNo };
    }
    const available = onHand.filter((b) => !isExpired(b.expiryDate));
    if (available.length === 0) return { type: 'all-batches-expired', item };
    const matched = available.find(matchesNamedBatch);
    if (!matched) {
      // Diagnose why the named batch wasn't sellable (quarantined / zero qty / missing).
      const raw = state.batchesForItem(item.id);
      const rawNamed = raw.find(matchesNamedBatch);
      if (rawNamed?.quarantined) {
        return { type: 'out-of-stock', item }; // quarantined = not sellable
      }
      if (rawNamed && rawNamed.qtyOnHand <= 0) {
        return { type: 'out-of-stock', item };
      }
      return { type: 'no-batch-matched', itemNameEn: item.nameEn, scannedBatchNo: gs1.batchNo, availableBatchNos: available.map((b) => b.batchNo) };
    }

    if (gs1.serialNo) {
      const gtin = normalizeGtin(gs1.gtin);
      if (!gtin) return { type: 'no-batch-matched', itemNameEn: item.nameEn };
      const serial: DrugSerial = {
        gtin,
        serialNo: gs1.serialNo,
        // The matched batch is the shelf record that will actually be decremented; the scan's
        // batch number is the same string (that is what matched). Expiry prefers the pack's own
        // print because that is what RSD validates against, with the batch record as fallback.
        batchNo: matched.batchNo,
        expiryDate: gs1.expiryDate ?? matched.expiryDate,
      };
      if (findSerialInCart(get().lines, serial)) {
        return { type: 'duplicate-serial', itemNameEn: item.nameEn, serialNo: serial.serialNo };
      }
      const added = get().addLineForBatch(item, matched, 1, undefined, serial);
      return added ? { type: 'added', item } : { type: 'out-of-stock', item };
    }

    // A GS1 batch/expiry scan identifies the lot but must NOT auto-add the line: the cashier needs
    // to see the other batches and confirm quantity (same reason purchase stops at the qty field).
    // Show all sellable batches, with the scanned batch marked for easy selection.
    return {
      type: 'choose-batch',
      item,
      batches: available,
      expiredBatches: onHand.filter((b) => isExpired(b.expiryDate)),
      scannedBatchId: matched.id,
    };
  }

  return get().pickItem(item);
}

export const useCartStore = create<CartState>()((set, get) => ({
  lines: [],
  customer: walkInCustomer(),
  wasfatySession: null,

  startWasfaty: (session) =>
    set((s) => {
      const { itemById } = useCatalogStore.getState();
      // Re-flag everything already on the counter, not only what is scanned afterwards: a cashier
      // often scans first and only then opens the patient's Wasfaty message.
      const lines = s.lines.map((line) => {
        const item = itemById(line.itemId);
        const covered = isWasfatyCoveredItem(item);
        return {
          ...line,
          wasfaty: covered,
          nupcoCode: covered ? item?.nupcoCode : undefined,
        };
      });
      return { wasfatySession: session, lines: priceLines(lines, s.customer.tier) };
    }),

  endWasfaty: () =>
    set((s) => ({
      wasfatySession: null,
      lines: priceLines(
        s.lines.map((line) => ({ ...line, wasfaty: false, nupcoCode: undefined })),
        s.customer.tier,
      ),
    })),

  setCustomer: (c) => set((s) => ({ customer: c, lines: priceLines(s.lines, c.tier) })),

  totals: () => computeCartTotals(get().lines),

  scan: (rawScan) => {
    const scan = rawScan.trim();
    if (!scan) return { type: 'not-found' };

    // A DataMatrix carries the unit identity, not just a product code. Parsing it up front gives us
    // the GTIN to resolve the item, the batch to resolve the shelf record, and the serial that RSD
    // later needs for Pharmacy Sale. A plain barcode leaves `gs1` undefined and behaves as before.
    const gs1 = looksLikeGs1(scan) ? parseGs1(scan) : undefined;
    // Look the item up under both the printed 14-digit GTIN and the unpadded code the item master
    // usually stores (seed barcodes are GTIN-13), so a real DataMatrix scan is not "not found" just
    // because the master kept the shorter form.
    const lookupCodes = gs1?.gtin ? gtinCandidates(gs1.gtin) : [scan];

    // Candidates in encounter order. A cosmetic primary barcode may be printed on more than one
    // product, so the local lookup keeps every match instead of collapsing to the first one.
    const candidates: Item[] = [];
    const addCandidate = (candidate: Item | undefined) => {
      if (candidate && !candidates.some((c) => c.id === candidate.id)) candidates.push(candidate);
    };

    // Local catalog only (owner decision): do not call ERP over network during scan/add.

    const { findItemsByBarcode } = useCatalogStore.getState();
    // findItemsByBarcode covers the primary code plus every extra code listed on the item, so a
    // strip or old-pack barcode still resolves to the same product.
    for (const code of lookupCodes) {
      for (const local of findItemsByBarcode(code)) addCandidate(local);
    }
    for (const local of findItemsByBarcode(scan)) addCandidate(local);

    if (candidates.length === 0) return { type: 'not-found' };
    if (candidates.length > 1) {
      // Only a shared cosmetic primary barcode is a legitimate multi-match. Anything else (an
      // ERP/local refresh of the same product, for instance) keeps the old single-item behaviour.
      const sharedCode = candidates[0].barcode.trim().toLowerCase();
      const sharedCosmetic =
        sharedCode !== '' &&
        candidates.every(
          (c) => c.barcode.trim().toLowerCase() === sharedCode && isCosmeticItem(c),
        );
      if (sharedCosmetic) return { type: 'choose-item', items: candidates, scan };
    }
    // Prefer the candidate that has on-hand stock in this branch (guards against duplicate
    // item records sharing a barcode where one has no batches).
    const { batchesForItem } = useCatalogStore.getState();
    const chosen = candidates.find((c) => batchesForItem(c.id).some((b) => b.qtyOnHand > 0 && !b.quarantined)) ?? candidates[0];
    return resolveScannedItem(get, chosen, gs1);
  },

  // A cosmetic barcode can point at several products. The picker sends the chosen item back here;
  // re-parsing the original scan keeps a GS1 batch/serial target instead of falling back to FEFO.
  chooseItem: (item, rawScan) => {
    const scan = (rawScan ?? '').trim();
    const gs1 = scan && looksLikeGs1(scan) ? parseGs1(scan) : undefined;
    return resolveScannedItem(get, item, gs1);
  },

  // Resolves a known item straight to a cart line - the shared tail end of a barcode scan once
  // the item itself is identified, also reused when the cashier picks an item by name from the
  // search dropdown instead of scanning (see POSPage's suggestion list).
  pickItem: (item) => {
    const state = useCatalogStore.getState();
    let onHand = fefoSort(state.batchesForItem(item.id));
    let resolvedItem = item;
    // Guard against duplicate/stale local item records: if this record has no batches but another
    // record sharing the same barcode/itemNo does, use the one with stock.
    if (onHand.length === 0) {
      const sameBarcode = item.barcode ? state.findItemsByBarcode(item.barcode) : [];
      const sameItemNo = item.itemNo !== undefined ? state.items.filter((c) => c.itemNo === item.itemNo) : [];
      const alt = [...sameBarcode, ...sameItemNo].find((c) => c.id !== item.id && state.batchesForItem(c.id).some((b) => b.qtyOnHand > 0 && !b.quarantined));
      if (alt) {
        resolvedItem = alt;
        onHand = fefoSort(state.batchesForItem(alt.id));
      }
    }
    if (onHand.length === 0) return { type: 'out-of-stock', item: resolvedItem };
    // FEFO order is unchanged; only batches past their expiry date are removed from the sellable
    // set. null expiry still means "never expires" and therefore sorts last, as before.
    const available = onHand.filter((b) => !isExpired(b.expiryDate));
    if (available.length === 0) return { type: 'all-batches-expired', item: resolvedItem };
    if (available.length === 1) {
      // A false result here is not expiry (available was already filtered) - it is the shelf or a
      // sibling line running out, so keep the existing out-of-stock meaning.
      return get().addLineForBatch(resolvedItem, available[0], 1)
        ? { type: 'added', item: resolvedItem }
        : { type: 'out-of-stock', item: resolvedItem };
    }
    return {
      type: 'choose-batch',
      item: resolvedItem,
      batches: available,
      // Display only: the picker shows expired rows as disabled so the cashier can see why FEFO
      // skipped them, but no expired batch is ever offered as a selectable sale line.
      expiredBatches: onHand.filter((b) => isExpired(b.expiryDate)),
    };
  },

  addLineForBatch: (item, batch, qty, packLevel, serial) => {
    let added = false;
    set((s) => {
      // Single refusal point for every sale-line entry (scan, name pick and the batch picker).
      // A batch expiring today is still sellable (daysUntil returns 0); yesterday's is not.
      if (isExpired(batch.expiryDate)) return {};
      // A packed product and the same product loose are different lines: they carry different unit
      // prices and different levels, so they're matched by batch AND level, not batch alone. A
      // serialised line is a third kind: it exists only for packs whose DataMatrix was scanned, so
      // it never merges with a plain barcode line on the same batch (sold by plain barcode = no
      // unit identity to report).
      const level: PackLevel | undefined = item.pack ? packLevel ?? 'box' : undefined;
      const existing = s.lines.find(
        (l) => l.batchId === batch.id && (l.packLevel ?? undefined) === level && hasSerials(l) === !!serial
      );
      const { offers } = useCatalogStore.getState();
      const covered = !!s.wasfatySession && isWasfatyCoveredItem(item);
      const reserved = baseUnitsReserved(s.lines, batch.id, existing?.id);
      const maxQty = maxSellableQty(item, batch, level ?? 'box', reserved);

      if (serial) {
        // One DataMatrix is one physical pack, so the quantity follows the serial list instead of
        // being typed. Refusing here (rather than clamping) keeps the invariant qty === serials
        // and never pretends a unit was sold when the shelf could not cover it.
        const nextSerials = [...(existing?.serials ?? []), serial];
        if (nextSerials.length > maxQty) return {};
        const nextLines = existing
          ? s.lines.map((l) =>
              l.id === existing.id ? { ...l, qty: nextSerials.length, serials: nextSerials } : l
            )
          : [
              ...s.lines,
              {
                ...priceCartLine(
                  wasfatyPricingItem(item, covered),
                  wasfatyPricingBatch(batch, covered, item),
                  1,
                  covered ? [] : offers,
                  covered ? 'normal' : s.customer.tier,
                  undefined,
                  undefined,
                  level ?? 'box'
                ),
                wasfaty: covered,
                nupcoCode: covered ? item.nupcoCode : undefined,
                serials: nextSerials,
              },
            ];
        added = true;
        return { lines: priceLines(nextLines, s.customer.tier) };
      }

      // Nothing left to sell at this level: don't open an empty line (the POS treats an empty
      // shelf as "out of stock", not as a 0-quantity row the cashier has to delete).
      if (!existing && Math.min(qty, maxQty) <= 0) return {};
      const nextLines = existing
        ? s.lines.map((l) =>
            l.id === existing.id
              ? { ...l, qty: Math.min(existing.qty + qty, Math.max(existing.qty, maxQty)) }
              : l
          )
        : [
            ...s.lines,
            {
              ...priceCartLine(
                wasfatyPricingItem(item, covered),
                wasfatyPricingBatch(batch, covered, item),
                Math.min(qty, maxQty),
                covered ? [] : offers,
                covered ? 'normal' : s.customer.tier,
                undefined,
                undefined,
                level ?? 'box'
              ),
              wasfaty: covered,
              nupcoCode: covered ? item.nupcoCode : undefined,
            },
          ];
      // Reprice the whole cart, not just the touched line: adding this item on a second batch can
      // complete a bundle that spans both lines (see priceLines).
      added = true;
      return { lines: priceLines(nextLines, s.customer.tier) };
    });
    return added;
  },

  setLineDosage: (lineId, dosage) =>
    set((s) => ({
      lines: s.lines.map((l) => (l.id === lineId ? { ...l, dosage } : l)),
    })),

  setLinePackLevel: (lineId, packLevel) =>
    set((s) => {
      const { itemById, batchById } = useCatalogStore.getState();
      const line = s.lines.find((l) => l.id === lineId);
      if (!line) return {};
      // A serial identifies one pack at the level it was scanned (a box DataMatrix is the box).
      // Converting the line to strips would make the stored unit ambiguous for RSD, so the level is
      // frozen for serialised lines; the cashier removes and rescans instead.
      if (hasSerials(line)) return {};
      const item = itemById(line.itemId);
      const batch = batchById(line.batchId);
      if (!item?.pack || !batch) return {};

      // Switching unit keeps the physical amount: 2 boxes -> 24 tablets -> 8 strips. A conversion
      // that leaves less than one whole unit of the new level keeps a single unit (the cashier has
      // explicitly asked for that level) and is then clamped to what the shelf can still cover.
      const perUnit = tabletsPerUnit(item.pack, packLevel);
      const converted = Math.max(1, Math.floor((line.baseQty || line.qty) / perUnit));
      const reserved = baseUnitsReserved(s.lines, line.batchId, lineId);
      const maxQty = Math.max(1, maxSellableQty(item, batch, packLevel, reserved));
      const qty = Math.min(converted, maxQty);
      return {
        lines: priceLines(
          s.lines.map((l) => (l.id === lineId ? { ...l, qty, packLevel } : l)),
          s.customer.tier
        ),
      };
    }),

  updateQty: (lineId, qty) => {
    const line = get().lines.find((l) => l.id === lineId);
    if (!line) return { appliedQty: 0, requestedQty: qty };
    const { batchById, itemById } = useCatalogStore.getState();
    const batch = batchById(line.batchId);
    const item = itemById(line.itemId);
    if (!batch || !item) return { appliedQty: line.qty, requestedQty: qty };
    // A serialised line is capped by the packs actually scanned, not by the shelf: the shelf can
    // cover a unit we have no serial for, and RSD cannot report one. Lowering the qty drops serials
    // from the end so the list and the quantity never disagree.
    const serialCount = line.serials?.length ?? 0;
    // The batch's other lines (a sibling box line, for instance) have first claim on the tablets,
    // so this line is capped at what is actually left rather than at the batch's full balance.
    const reserved = baseUnitsReserved(get().lines, line.batchId, lineId);
    const available = maxSellableQty(item, batch, line.packLevel ?? 'box', reserved);
    const clamped =
      serialCount > 0
        ? Math.max(1, Math.min(qty, serialCount))
        : Math.max(1, Math.min(qty, Math.max(1, available)));
    set((s) => ({
      lines: priceLines(
        s.lines.map((l) =>
          l.id === lineId
            ? serialCount > 0
              ? { ...l, qty: clamped, serials: l.serials!.slice(0, clamped) }
              : { ...l, qty: clamped }
            : l
        ),
        s.customer.tier
      ),
    }));
    return { appliedQty: clamped, requestedQty: qty };
  },

  setLineDiscount: (lineId, discount) =>
    set((s) => ({
      lines: priceLines(
        s.lines.map((l) =>
          l.id === lineId
            ? { ...l, manualDiscountType: discount?.type, manualDiscountValue: discount?.value }
            : l
        ),
        s.customer.tier
      ),
    })),

  // Removing a line can change what's left of another line's bundle (e.g. dropping the line that
  // held the free unit), so the remainder has to be repriced too - not just filtered.
  removeLine: (lineId) =>
    set((s) => ({
      lines: priceLines(
        s.lines.filter((l) => l.id !== lineId),
        s.customer.tier
      ),
    })),

  restoreCart: (snapshot) =>
    set({
      lines: structuredClone(snapshot.lines),
      customer: structuredClone(snapshot.customer),
      wasfatySession: snapshot.wasfatySession ? structuredClone(snapshot.wasfatySession) : null,
    }),

  clear: () => set({ lines: [], customer: walkInCustomer(), wasfatySession: null }),
}));
