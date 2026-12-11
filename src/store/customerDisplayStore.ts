import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// Shared state between the cashier POS window and the customer-facing display page
// (/customer-display on the second monitor). Persisted to localStorage so the two windows
// of the same browser profile stay in sync (the display page rehydrates on `storage` events).
export type CustomerDisplayScreen = 'welcome' | 'item' | 'payment' | 'thankyou';

export interface CustomerDisplayState {
  screen: CustomerDisplayScreen;
  updatedAt: number;
  storeNameEn: string;
  storeNameAr: string;
  // item screen
  itemNameEn?: string;
  itemNameAr?: string;
  qty?: number;
  unitPrice?: number;
  lineTotal?: number;
  linesCount: number;
  invoiceTotal: number;
  // payment screen
  patientDue: number;
  wasfatyCovered: number;
  // thankyou screen (set only after the invoice is saved and payment settled)
  paidAmount?: number;
  changeDue?: number;
  invoiceNo?: string;
  paidAt?: number;
}

interface CustomerDisplayActions {
  showWelcome: (storeNameEn: string, storeNameAr: string) => void;
  showItem: (payload: {
    storeNameEn: string; storeNameAr: string;
    itemNameEn: string; itemNameAr?: string;
    qty: number; unitPrice: number; lineTotal: number;
    linesCount: number; invoiceTotal: number;
  }) => void;
  showPayment: (payload: {
    invoiceTotal: number; patientDue: number; wasfatyCovered: number; linesCount: number;
  }) => void;
  showThankYou: (payload: {
    invoiceTotal: number; paidAmount: number; changeDue: number;
    wasfatyCovered: number; invoiceNo: string;
  }) => void;
}

export const useCustomerDisplayStore = create<CustomerDisplayState & CustomerDisplayActions>()(
  persist(
    (set) => ({
      screen: 'welcome',
      updatedAt: 0,
      storeNameEn: '',
      storeNameAr: '',
      linesCount: 0,
      invoiceTotal: 0,
      patientDue: 0,
      wasfatyCovered: 0,
      showWelcome: (storeNameEn, storeNameAr) =>
        set({
          screen: 'welcome', updatedAt: Date.now(), storeNameEn, storeNameAr,
          itemNameEn: undefined, itemNameAr: undefined, qty: undefined, unitPrice: undefined,
          lineTotal: undefined, linesCount: 0, invoiceTotal: 0, patientDue: 0, wasfatyCovered: 0,
          paidAmount: undefined, changeDue: undefined, invoiceNo: undefined, paidAt: undefined,
        }),
      showItem: (p) =>
        set({
          screen: 'item', updatedAt: Date.now(), storeNameEn: p.storeNameEn, storeNameAr: p.storeNameAr,
          itemNameEn: p.itemNameEn, itemNameAr: p.itemNameAr, qty: p.qty, unitPrice: p.unitPrice,
          lineTotal: p.lineTotal, linesCount: p.linesCount, invoiceTotal: p.invoiceTotal,
          patientDue: 0, wasfatyCovered: 0, paidAmount: undefined, changeDue: undefined,
          invoiceNo: undefined, paidAt: undefined,
        }),
      showPayment: (p) =>
        set((s) => ({
          screen: 'payment', updatedAt: Date.now(),
          invoiceTotal: p.invoiceTotal, patientDue: p.patientDue,
          wasfatyCovered: p.wasfatyCovered, linesCount: p.linesCount,
          paidAmount: undefined, changeDue: undefined, invoiceNo: undefined, paidAt: undefined,
          storeNameEn: s.storeNameEn, storeNameAr: s.storeNameAr,
        })),
      showThankYou: (p) =>
        set((s) => ({
          screen: 'thankyou', updatedAt: Date.now(), paidAt: Date.now(),
          invoiceTotal: p.invoiceTotal, paidAmount: p.paidAmount, changeDue: p.changeDue,
          wasfatyCovered: p.wasfatyCovered, invoiceNo: p.invoiceNo,
          storeNameEn: s.storeNameEn, storeNameAr: s.storeNameAr,
        })),
    }),
    { name: 'pharmacy-customer-display' },
  ),
);
