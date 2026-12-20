import { beforeEach, describe, expect, it } from 'vitest';
import {
  hasDraftContent,
  usePurchaseInvoiceDraftStore,
  type PurchaseInvoiceDraft,
} from './purchaseInvoiceDraftStore';
import { PARTY_TYPE_FLAG } from '../types/party';
import type { PurchaseLine } from '../types/purchasing';

function emptyDraft(overrides: Partial<PurchaseInvoiceDraft> = {}): PurchaseInvoiceDraft {
  return {
    partyType: PARTY_TYPE_FLAG.vendor,
    partyId: '',
    vendorInvoiceNo: '',
    date: '2026-12-13',
    notes: '',
    lines: [],
    selectedItemId: null,
    itemQuery: '',
    qty: '',
    bonusQty: '',
    batchNo: '',
    expiryDate: '',
    unitPurchasePrice: '',
    salePrice: '',
    salePriceAuto: true,
    receiveUnit: 'box',
    discountPercent1: '',
    discountPercent2: '',
    discountPercent3: '',
    editingLineId: null,
    newPartyOpen: false,
    newPartyNameEn: '',
    newPartyNameAr: '',
    newPartyPhone: '',
    newPartyVat: '',
    newPartyGln: '',
    ...overrides,
  };
}

const line = {
  id: 'line-1',
  itemId: 'item-1',
  itemNameAr: 'باراسيتامول',
  itemNameEn: 'Paracetamol 500mg',
  unit: 'Tablet',
  vatRate: 0.15,
  batchNo: 'DRF26A01',
  expiryDate: '2028-05-31',
  qty: 10,
  bonusQty: 0,
  totalQty: 10,
  bonusValue: 0,
  unitPurchasePrice: 3.5,
  discount1Percent: 0,
  discount2Percent: 0,
  discount3Percent: 0,
  discount1Amount: 0,
  discount2Amount: 0,
  discount3Amount: 0,
  discountTotal: 0,
  purchaseDiscountPercent: 0,
  unitCostPrice: 3.5,
  netExclVat: 35,
  vatAmount: 5.25,
  totalInclVat: 40.25,
} as PurchaseLine;

describe('purchaseInvoiceDraftStore', () => {
  beforeEach(() => {
    usePurchaseInvoiceDraftStore.getState().clearDraft();
  });

  it('starts empty and reports no content for a blank form', () => {
    expect(usePurchaseInvoiceDraftStore.getState().draft).toBeNull();
    expect(hasDraftContent(emptyDraft())).toBe(false);
  });

  it('counts any entered data - header, added lines or a half-typed next line - as content', () => {
    expect(hasDraftContent(emptyDraft({ partyId: 'ven-1' }))).toBe(true);
    expect(hasDraftContent(emptyDraft({ vendorInvoiceNo: 'DRAFT-2026-001' }))).toBe(true);
    expect(hasDraftContent(emptyDraft({ lines: [line] }))).toBe(true);
    expect(hasDraftContent(emptyDraft({ qty: '7' }))).toBe(true);
    expect(hasDraftContent(emptyDraft({ selectedItemId: 'item-1' }))).toBe(true);
    expect(hasDraftContent(emptyDraft({ editingLineId: 'line-1' }))).toBe(true);
    expect(hasDraftContent(emptyDraft({ newPartyNameEn: 'Acme Pharma' }))).toBe(true);
  });

  it('saves a draft verbatim and clears it back to null', () => {
    const draft = emptyDraft({
      partyId: 'ven-1',
      vendorInvoiceNo: 'DRAFT-2026-001',
      notes: 'check the batch on the shelf',
      lines: [line],
      selectedItemId: 'item-2',
      qty: '7',
      batchNo: 'DRF26B02',
    });
    usePurchaseInvoiceDraftStore.getState().saveDraft(draft);
    expect(usePurchaseInvoiceDraftStore.getState().draft).toEqual(draft);

    usePurchaseInvoiceDraftStore.getState().clearDraft();
    expect(usePurchaseInvoiceDraftStore.getState().draft).toBeNull();
  });
});
