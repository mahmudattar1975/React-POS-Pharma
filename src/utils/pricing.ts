import type { Item, Batch, Offer, PackLevel, PackConfig } from '../types/catalog';
import type { CustomerTier } from '../types/customer';
import { TIER_DISCOUNT } from '../types/customer';
import type { CartLine } from '../types/cart';
import { lineVat, lineTotalInclVat, round2, round3, groupVatByRate, type VatBucket } from './vat';
import { PACK_LEVEL_LABEL, priceForLevel, sellableQty, tabletsPerBox, tabletsPerUnit, toBaseQty } from './packUnits';

/**
 * The item card's average cost: quantity-weighted across the item's batches still on hand. Each
 * batch keeps its ACTUAL cost from its own purchase invoice (that is what a sale of that batch
 * snapshots); the card/master shows this moving average instead, refreshed on every purchase.
 * Returns undefined when nothing is on hand (the previous average stands).
 */
export function averageBatchCost(batches: readonly Batch[]): number | undefined {
  let totalQty = 0;
  let totalValue = 0;
  for (const batch of batches) {
    if (batch.qtyOnHand <= 0) continue;
    totalQty += batch.qtyOnHand;
    totalValue += batch.qtyOnHand * batch.costPrice;
  }
  return totalQty > 0 ? round3(totalValue / totalQty) : undefined;
}

// Phase 3 scope: an offer without branchId is chain-wide; one with branchId applies only on
// that branch. Without a branch context (legacy callers/tests) branch-scoped offers stay off,
// so an unconfigured caller can never accidentally apply another branch's promotion.
export function activeOfferFor(item: Item, offers: Offer[], today: string, branchId?: string): Offer | undefined {
  return offers.find(
    (o) =>
      o.itemId === item.id &&
      o.activeFrom <= today &&
      today <= o.activeTo &&
      (!o.branchId || (branchId !== undefined && o.branchId === branchId)),
  );
}

// A "buy X get Y free" offer is defined per ITEM on its main unit - the BOX. The cart can hold that
// item on several lines (one per batch, and/or one per selling level) and each line may be counted
// in tablets, so bundles are counted in TABLETS: a strip/tablet sale still contributes toward the
// bundle, but a handful of loose tablets can never earn a free box before a full box value exists.
// The resulting free TABLETS are handed back to individual lines in cart order (the order batches
// were picked), so the discount stays attributable to a real batch for the receipt/stock record.
//
// `pack` omitted means a plain single-unit item: one "box" is one unit, and the result is the same
// free-unit count as before.
export function allocateBogoFreeUnits(
  offer: Offer | undefined,
  lines: { id: string; qty: number; baseQty?: number }[],
  pack?: PackConfig
): Map<string, number> {
  const allocation = new Map<string, number>();
  if (!offer || offer.type !== 'bogo' || !offer.buyQty || !offer.freeQty) return allocation;

  const basePerBox = pack ? tabletsPerBox(pack) : 1;
  const bundleBase = (offer.buyQty + offer.freeQty) * basePerBox;
  const totalBase = lines.reduce((sum, l) => sum + (l.baseQty ?? l.qty), 0);
  let freeBaseLeft = Math.floor(totalBase / bundleBase) * offer.freeQty * basePerBox;
  if (freeBaseLeft <= 0) return allocation;

  for (const line of lines) {
    if (freeBaseLeft <= 0) break;
    const lineBase = line.baseQty ?? line.qty;
    const freeBaseQty = Math.min(freeBaseLeft, lineBase);
    if (freeBaseQty > 0) allocation.set(line.id, freeBaseQty);
    freeBaseLeft -= freeBaseQty;
  }
  return allocation;
}

// Real pharmacy pricing is set per BATCH, not per item (see types/catalog.ts's note on
// Batch.salePriceOverride) - an item pulled in live from XPH carries its batch's own price, while
// the local seed catalog never sets this and falls through to the item-level price.
//
// For a packed item that stored price is the BOX price; strip/tablet prices are derived from the
// pack ladder (utils/packUnits.ts). Callers that don't pass a level get the box/own-unit price,
// which is exactly what every pre-pack caller already expects.
export function resolveSalePrice(item: Item, batch: Batch, packLevel?: PackLevel): number {
  // Unpriced rows (basePrice 0, common in ERP imports) fall back to the batch's purchase-invoice
  // price so the till never silently sells at SAR 0.00. Gross purchase price (before vendor
  // discount), so the margin is at most the discount - a proper retail price still belongs in
  // the Item Master. Packed items are excluded: their stored price is the BOX price while
  // batch purchasePrice is per base unit, so mixing them would underprice by the pack factor.
  const base = batch.salePriceOverride
    ?? (item.basePrice > 0 ? item.basePrice : (!item.pack ? batch.purchasePrice : 0));
  if (!item.pack) return base;
  return priceForLevel(base, item.pack, packLevel ?? 'box');
}

// What the batch can sell in a given pack level, as whole units. Used by the cart to clamp a box
// quantity to the tablets actually on the shelf.
export function resolveAvailableQty(item: Item, batch: Batch, packLevel?: PackLevel): number {
  if (!item.pack) return batch.qtyOnHand;
  return sellableQty(item.pack, packLevel ?? 'box', batch.qtyOnHand);
}

// Net cost after the vendor discount - e.g. purchasePrice 10, discount 0.10 -> 9.00. Computed
// once when a batch is received (see catalogStore.ts's receiveStock) and stored as Batch.costPrice
// rather than re-derived on every read, matching the real ERP's own schema (see types/catalog.ts).
// Rounded to 3 decimals, not 2 - a bulk purchase's per-unit net cost often lands on a fraction of
// a halala (confirmed live in XPH: net_pur_price 2.402), which round2 would silently truncate.
export function computeCostPrice(purchasePrice: number, purchaseDiscountPercent: number): number {
  return round3(purchasePrice * (1 - purchaseDiscountPercent));
}

// Applies, in order: an item-level promotional offer (percent / flat value / buy-X-get-Y-free),
// then the customer's tier discount on whatever remains - mirrors the legacy screen's two-stage
// "offer discount, then VIP/profile discount" flow (get_item_active_offer + read_bonuc_disc_rate).
export function priceCartLine(
  item: Item,
  batch: Batch,
  qty: number,
  offers: Offer[],
  customerTier: CustomerTier,
  existingId?: string,
  manualDiscount?: { type: 'amount' | 'percent'; value: number },
  packLevel: PackLevel = 'box',
  // For 'bogo' offers: how many free TABLETS (base units) of this line are covered by the item's
  // bundle count (see allocateBogoFreeUnits). Left undefined for a single-line item, where the
  // line can be counted directly. For a plain unpacked item one base unit = one unit.
  bogoFreeBaseQty?: number,
  // True when the item's BOGO offer is earning at least one free unit somewhere in the cart, even
  // if this particular batch line holds none of them. The offer belongs to the item, so every
  // line of it has to carry the label - that's what blocks a manual discount from stacking on the
  // sibling batch (and disables its Discount button) instead of only on the line that got the
  // free unit.
  bogoOfferInEffect?: boolean,
  branchId?: string
): CartLine {
  const today = new Date().toISOString().slice(0, 10);
  const offer = activeOfferFor(item, offers, today, branchId);
  const level: PackLevel | undefined = item.pack ? packLevel : undefined;
  const unitPrice = resolveSalePrice(item, batch, level);
  const gross = round2(qty * unitPrice);

  let offerDiscount = 0;
  let offerLabel: string | undefined;
  if (offer) {
    if (offer.type === 'percent' && offer.percent) {
      offerDiscount = round2(gross * offer.percent);
      offerLabel = offer.label;
    } else if (offer.type === 'value' && offer.value) {
      offerDiscount = round2(Math.min(offer.value * qty, gross));
      offerLabel = offer.label;
    } else if (offer.type === 'bogo' && offer.buyQty && offer.freeQty) {
      // Bundles are counted on the item's BOX; free quantity is expressed in tablets and valued at
      // this line's per-tablet price, so 1 free box on a tablet line is still worth 4.50.
      const basePerBox = item.pack ? tabletsPerBox(item.pack) : 1;
      const basePerUnit = item.pack ? tabletsPerUnit(item.pack, level ?? 'box') : 1;
      const lineBaseQty = item.pack ? toBaseQty(item.pack, level ?? 'box', qty) : qty;
      // A caller that has already allocated bundles across the item's lines passes the exact
      // count (0 included); without that, fall back to counting this line on its own.
      const freeBaseQty =
        bogoFreeBaseQty !== undefined
          ? bogoFreeBaseQty
          : Math.floor(lineBaseQty / ((offer.buyQty + offer.freeQty) * basePerBox)) *
            offer.freeQty *
            basePerBox;
      if (freeBaseQty > 0) {
        offerDiscount = round2(freeBaseQty * (unitPrice / basePerUnit));
      }
      // Label the whole item (all its batch lines), not just the line the free unit landed on.
      if (freeBaseQty > 0 || bogoOfferInEffect) {
        offerLabel = offer.label;
      }
    }
  }

  // Cashier-entered override (the POS "Discount" button per row). A promotional offer and a
  // manual discount stacking on the same line lets the till under-charge well past what either
  // discount alone allows, so once a line is actively earning its offer, any manual discount on
  // it - even one entered earlier, before a qty bump made the offer kick in - is dropped rather
  // than stacked. 'amount' is a flat SAR-off for the whole line (not per unit, unlike an offer's
  // 'value' type); 'percent' is entered as a fraction (0.15 = 15%), matching the fraction
  // convention already used for VAT_PERCENT throughout this app/ERP, not raw percentage points.
  const manualDiscountActive = !offerLabel && !!manualDiscount && manualDiscount.value > 0;
  let manualDiscountAmount = 0;
  if (manualDiscountActive) {
    manualDiscountAmount =
      manualDiscount!.type === 'percent' ? round2(gross * manualDiscount!.value) : round2(manualDiscount!.value);
    manualDiscountAmount = Math.max(0, Math.min(manualDiscountAmount, gross - offerDiscount));
  }

  const afterOffer = gross - offerDiscount - manualDiscountAmount;
  const tierRate = TIER_DISCOUNT[customerTier];
  const tierDiscount = round2(afterOffer * tierRate);
  const discountAmount = round2(offerDiscount + manualDiscountAmount + tierDiscount);
  const netExclVat = round2(gross - discountAmount);

  return {
    id: existingId ?? `cl-${batch.id}-${Date.now()}`,
    itemId: item.id,
    itemNameAr: item.nameAr,
    itemNameEn: item.nameEn,
    batchId: batch.id,
    batchNo: batch.batchNo,
    expiryDate: batch.expiryDate,
    unit: level ? PACK_LEVEL_LABEL[level] : item.unit,
    qty,
    unitPrice,
    vatRate: item.vatRate,
    offerLabel,
    manualDiscountType: manualDiscountActive ? manualDiscount!.type : undefined,
    manualDiscountValue: manualDiscountActive ? manualDiscount!.value : undefined,
    discountAmount,
    netExclVat,
    vatAmount: lineVat(netExclVat, item.vatRate),
    totalInclVat: lineTotalInclVat(netExclVat, item.vatRate),
    qtyAvailable: resolveAvailableQty(item, batch, level),
    // Purchase cost of THIS batch (from its purchase invoice at receiving), per base unit.
    unitCostPrice: batch.costPrice ?? 0,
    packLevel: level,
    // Stock is kept in tablets for packed items; the line itself stays in selling units so the
    // receipt and the ZATCA line read "2 boxes", not "24 tablets".
    baseQty: item.pack ? toBaseQty(item.pack, level ?? 'box', qty) : qty,
  };
}

export interface CartTotals {
  subtotalExclVat: number;
  totalDiscount: number;
  totalVatAmount: number;
  totalInclVat: number;
  // One entry per distinct VAT rate present in the cart - a pharmacy invoice routinely mixes a
  // 0% (medicine) bucket with a 0.15 (cosmetics/other) bucket, so a single "VAT (15%)" figure is
  // wrong to show whenever more than one rate is in play. Mirrors the TaxSubtotal grouping
  // server/src/ubl/buildInvoiceXml.ts computes for the actual ZATCA submission - same grouping,
  // shown to the cashier/customer instead of only being an implementation detail of the XML.
  vatByRate: VatBucket[];
}

export function computeCartTotals(lines: CartLine[]): CartTotals {
  const subtotalExclVat = round2(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0));
  const totalDiscount = round2(lines.reduce((s, l) => s + l.discountAmount, 0));
  const totalVatAmount = round2(lines.reduce((s, l) => s + l.vatAmount, 0));
  const totalInclVat = round2(lines.reduce((s, l) => s + l.totalInclVat, 0));
  const vatByRate = groupVatByRate(lines);

  return { subtotalExclVat, totalDiscount, totalVatAmount, totalInclVat, vatByRate };
}
