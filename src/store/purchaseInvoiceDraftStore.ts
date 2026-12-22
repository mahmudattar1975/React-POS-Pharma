// Unposted purchase-invoice draft. PurchaseInvoicePage keeps its form in component state, so
// navigating to Item Master (or any other page) unmounted it and every typed header field, added
// line and half-typed next line was lost. This store is the page's memory across unmounts: the
// page hydrates its useState fields from it on mount and writes them back as they change, exactly
// like the other persisted stores - offline-first, no server round-trip, and it also survives a
// browser refresh. It is deliberately NOT an invoice: nothing here has touched stock, and the
// normal posting guards (duplicate vendor invoice no, line validity) still run at Receive time.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { tenantJSONStorage } from '../utils/tenantStorage';
import type { PackLevel } from '../types/catalog';
import type { PartyTypeFlag } from '../types/party';
import type { PurchaseLine } from '../types/purchasing';

export interface PurchaseInvoiceDraft {
  // ---- header
  partyType: PartyTypeFlag;
  partyId: string;
  costCenterId?: string;
  vendorInvoiceNo: string;
  date: string;
  notes: string;
  // ---- lines already added to the invoice
  lines: PurchaseLine[];
  // ---- the line currently being typed (not yet added)
  // The item is stored by id and re-resolved against the catalogue on return, so an item edited
  // in Item Master meanwhile is picked up in its current form rather than a stale snapshot.
  selectedItemId: string | null;
  itemQuery: string;
  qty: string;
  bonusQty: string;
  batchNo: string;
  expiryDate: string;
  unitPurchasePrice: string;
  salePrice: string;
  salePriceAuto: boolean;
  receiveUnit: PackLevel;
  discountPercent1: string;
  // Tier-1 value off (SAR) as typed; kept beside the percent so an amount-entered discount
  // survives navigation at its full precision. Absent on pre-existing drafts (= derived).
  discountAmount1?: string;
  discountPercent2: string;
  discountPercent3: string;
  editingLineId: string | null;
  // ---- inline new-party form (entered data like everything else on the page)
  newPartyOpen: boolean;
  newPartyNameEn: string;
  newPartyNameAr: string;
  newPartyPhone: string;
  newPartyVat: string;
  newPartyGln: string;
}

// An all-empty page is no draft: saving empty snapshots would resurrect (and keep re-saving) a
// blank form, and clearing is what makes a posted/cancelled form start truly blank next visit.
export function hasDraftContent(draft: PurchaseInvoiceDraft): boolean {
  return (
    draft.lines.length > 0 ||
    !!draft.partyId ||
    !!draft.vendorInvoiceNo.trim() ||
    !!draft.notes.trim() ||
    draft.selectedItemId !== null ||
    !!draft.qty.trim() ||
    !!draft.batchNo.trim() ||
    !!draft.unitPurchasePrice.trim() ||
    draft.editingLineId !== null ||
    !!draft.newPartyNameEn.trim()
  );
}

interface PurchaseInvoiceDraftState {
  draft: PurchaseInvoiceDraft | null;
  saveDraft: (draft: PurchaseInvoiceDraft) => void;
  clearDraft: () => void;
}

export const usePurchaseInvoiceDraftStore = create<PurchaseInvoiceDraftState>()(
  persist(
    (set) => ({
      draft: null,
      saveDraft: (draft) => set({ draft }),
      clearDraft: () => set({ draft: null }),
    }),
    {
      name: 'pharmacy-purchase-invoice-draft',
      storage: tenantJSONStorage(),
    },
  ),
);
