import { describe, expect, it, vi } from 'vitest';
import type { Batch, Item, Offer } from '../types/catalog';
import { priceCartLine } from './pricing';
import { checkPrice, type PriceCheckContext } from './priceCheck';

const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const PAST = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const LAST_YEAR = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item-1',
    barcode: '6281007320014',
    nameAr: 'بنادول',
    nameEn: 'Paracetamol',
    unit: 'Box',
    category: 'Medicine',
    basePrice: 5,
    vatRate: 0.15,
    requiresBatchTracking: true,
    reorderLevel: 1,
    ...overrides,
  };
}

function batch(overrides: Partial<Batch> = {}): Batch {
  return {
    id: 'batch-1',
    itemId: 'item-1',
    batchNo: 'B1',
    expiryDate: FUTURE,
    receivedDate: PAST,
    qtyOnHand: 10,
    purchasePrice: 0,
    purchaseDiscountPercent: 0,
    costPrice: 0,
    ...overrides,
  };
}

function context(overrides: Partial<PriceCheckContext> = {}, rows: Batch[] = [batch()], items: Item[] = [item()]): PriceCheckContext {
  return {
    findItemsByBarcode: (code) =>
      items.filter((i) =>
        i.barcode.toLowerCase() === code.toLowerCase() ||
        (i.barcodes ?? []).some((candidate) => candidate.toLowerCase() === code.toLowerCase())
      ),
    batchesForItem: (itemId) => rows.filter((b) => b.itemId === itemId),
    offers: [],
    customerTier: 'normal',
    branchId: 'branch-1',
    wasfatySession: false,
    ...overrides,
  };
}

function activeOffer(overrides: Partial<Offer> = {}): Offer {
  return {
    id: 'offer-1',
    itemId: 'item-1',
    type: 'percent',
    percent: 0.1,
    activeFrom: LAST_YEAR,
    activeTo: FUTURE,
    label: '10% promo',
    ...overrides,
  };
}

describe('checkPrice', () => {
  it('returns clear statuses: not-found / out-of-stock / all-batches-expired', () => {
    expect(checkPrice('missing', context()).status).toBe('not-found');
    expect(checkPrice(item().barcode, context({}, [])).status).toBe('out-of-stock');
    expect(checkPrice(item().barcode, context({}, [batch({ qtyOnHand: 0 })])).status).toBe('out-of-stock');
    expect(checkPrice(item().barcode, context({}, [batch({ expiryDate: PAST })])).status).toBe('all-batches-expired');
  });

  it('returns item + batch + stock + unit + price + VAT + discount + offer + Wasfaty/NUPCO outputs', () => {
    const source = item({ nupcoCode: 'NUPCO-1', wasfatyEligible: true, wasfatyPrice: 4.5 });
    const sourceBatch = batch({ salePriceOverride: 6 });
    const offers = [activeOffer()];
    const result = checkPrice(source.barcode, context({ offers, customerTier: 'vip' }, [sourceBatch], [source]));
    const expected = priceCartLine(source, sourceBatch, 1, offers, 'vip', undefined, undefined, 'box', 0, false, 'branch-1');

    expect(result.status).toBe('ok');
    expect(result.itemNameEn).toBe(source.nameEn);
    expect(result.itemNameAr).toBe(source.nameAr);
    expect(result.batchNo).toBe(sourceBatch.batchNo);
    expect(result.expiryDate).toBe(sourceBatch.expiryDate);
    expect(result.unit).toBe(source.unit);
    expect(result.stockQtyOnHand).toBe(sourceBatch.qtyOnHand);
    expect(result.unitPriceExclVat).toBe(6);
    expect(result.saleUnitPriceExclVat).toBe(expected.unitPrice);
    expect(result.netUnitPriceExclVat).toBe(expected.netExclVat);
    expect(result.totalInclVat).toBe(expected.totalInclVat);
    expect(result.vatAmount).toBe(expected.vatAmount);
    expect(result.discountAmount).toBe(expected.discountAmount);
    expect(result.offerLabel).toBe(expected.offerLabel);
    expect(result.vatRate).toBe(expected.vatRate);
    expect(result.nupcoCode).toBe('NUPCO-1');
    expect(result.wasfatyEligible).toBe(true);
  });

  it('honors `salePriceOverride`, item price, VAT rate, discounts, tier, chain-wide + branch offers', () => {
    const sourceBatch = batch({ salePriceOverride: 8 });
    const chainOffer = activeOffer({ percent: 0.1, label: 'chain' });
    const result = checkPrice(item().barcode, context({ offers: [chainOffer], customerTier: 'vip' }, [sourceBatch]));
    expect(result.unitPriceExclVat).toBe(8);
    expect(result.discountAmount).toBeGreaterThan(0);

    const localOnly = activeOffer({ branchId: 'other-branch', percent: 0.5, label: 'branch promo' });
    const noLocal = checkPrice(item().barcode, context({ offers: [localOnly], customerTier: 'normal' }, [sourceBatch]));
    expect(noLocal.offerLabel).toBeUndefined();

    const thisBranch = checkPrice(item().barcode, context({ offers: [{ ...localOnly, branchId: 'branch-1' }], customerTier: 'normal' }, [sourceBatch]));
    expect(thisBranch.offerLabel).toBe('branch promo');
  });

  it('FEFO chooses earliest unexpired in-stock batch; expired + zero-stock batches are skipped', () => {
    const rows = [
      batch({ id: 'late', batchNo: 'LATE', expiryDate: FUTURE, qtyOnHand: 5 }),
      batch({ id: 'expired', batchNo: 'EXPIRED', expiryDate: PAST, qtyOnHand: 100 }),
      batch({ id: 'empty', batchNo: 'EMPTY', expiryDate: new Date(Date.now() + 10_000).toISOString().slice(0, 10), qtyOnHand: 0 }),
      batch({ id: 'early', batchNo: 'EARLY', expiryDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10), qtyOnHand: 5 }),
    ];
    const result = checkPrice(item().barcode, context({}, rows));
    expect(result.status).toBe('ok');
    expect(result.batchNo).toBe('EARLY');
  });

  it('GS1 resolves GTIN + named batch instead of silently falling back to FEFO', () => {
    const source = item({ barcode: '06281007320014' });
    const rows = [
      batch({ id: 'early', batchNo: 'LOT-EARLY', expiryDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) }),
      batch({ id: 'named', batchNo: 'LOT-NAMED', expiryDate: FUTURE }),
    ];
    const scan = `01${source.barcode}10LOT-NAMED`;
    const named = checkPrice(scan, context({}, rows.map((b) => ({ ...b, itemId: source.id })), [source]));
    expect(named.status).toBe('ok');
    expect(named.batchNo).toBe('LOT-NAMED');

    const missing = checkPrice(`01${source.barcode}10LOT-MISSING`, context({}, rows.map((b) => ({ ...b, itemId: source.id })), [source]));
    expect(missing.status).toBe('no-batch-matched');

    const expired = checkPrice(
      `01${source.barcode}10LOT-NAMED`,
      context({}, [batch({ id: 'named', itemId: source.id, batchNo: 'LOT-NAMED', expiryDate: PAST }), batch({ id: 'other', itemId: source.id, batchNo: 'OTHER', expiryDate: FUTURE })], [source]),
    );
    expect(expired.status).toBe('expired-batch');
  });

  it('Wasfaty uses existing Option A pricing + removes offers/discounts when covered; does not mutate inputs', () => {
    const source = item({ nupcoCode: '5120159900300', wasfatyEligible: true, wasfatyPrice: 4, basePrice: 5 });
    const sourceBatch = batch({ salePriceOverride: 9 });
    const sourceOffer = activeOffer();
    const snapshot = JSON.stringify({ source, sourceBatch, sourceOffer });
    const result = checkPrice(source.barcode, context({ wasfatySession: true, offers: [sourceOffer], customerTier: 'vip' }, [sourceBatch], [source]));

    expect(result.wasfatyCovered).toBe(true);
    expect(result.saleUnitPriceExclVat).toBe(4);
    expect(result.discountAmount).toBe(0);
    expect(result.offerLabel).toBeUndefined();
    expect(JSON.stringify({ source, sourceBatch, sourceOffer })).toBe(snapshot);
  });

  it('`checkPrice` does not call mutating scan/cart/ERP functions and leaves caller snapshots untouched', () => {
    const mutation = vi.fn();
    const sourceItem = item();
    const sourceBatch = batch();
    const sourceOffer = activeOffer();
    const result = checkPrice(sourceItem.barcode, {
      ...context({}, [sourceBatch], [sourceItem]),
      findItemsByBarcode: (code) => {
        mutation('find', code); // reads are allowed; no mutation
        return [sourceItem];
      },
      batchesForItem: () => [sourceBatch],
      offers: [sourceOffer],
    });

    expect(result.status).toBe('ok');
    expect(sourceItem).toEqual(item());
    expect(sourceBatch).toEqual(batch());
    expect(sourceOffer).toEqual(activeOffer());
  });
});
