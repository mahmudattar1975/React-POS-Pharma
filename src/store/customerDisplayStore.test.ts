import { beforeEach, describe, expect, it } from 'vitest';
import { useCustomerDisplayStore } from './customerDisplayStore';

describe('customerDisplayStore', () => {
  beforeEach(() => {
    useCustomerDisplayStore.getState().showWelcome('Al-Shifa Pharmacy', 'صيدلية الشفاء');
  });

  it('welcome -> item -> payment -> thankyou carries the right amounts', () => {
    const s = useCustomerDisplayStore.getState;
    expect(s().screen).toBe('welcome');

    s().showItem({
      storeNameEn: 'Al-Shifa Pharmacy', storeNameAr: 'صيدلية الشفاء',
      itemNameEn: 'Amoxicillin Syrup', itemNameAr: 'أموكسيسيلين شراب',
      qty: 2, unitPrice: 12, lineTotal: 24, linesCount: 1, invoiceTotal: 24,
    });
    expect(s().screen).toBe('item');
    expect(s().itemNameEn).toBe('Amoxicillin Syrup');
    expect(s().lineTotal).toBe(24);

    s().showPayment({ invoiceTotal: 50, patientDue: 10, wasfatyCovered: 40, linesCount: 3 });
    expect(s().screen).toBe('payment');
    expect(s().patientDue).toBe(10);
    expect(s().wasfatyCovered).toBe(40);

    s().showThankYou({ invoiceTotal: 50, paidAmount: 10, changeDue: 0, wasfatyCovered: 40, invoiceNo: 'INV-1' });
    expect(s().screen).toBe('thankyou');
    expect(s().paidAmount).toBe(10);
    expect(s().invoiceNo).toBe('INV-1');
    expect(s().paidAt).toBeGreaterThan(0);
  });

  it('a new transaction (item) clears the previous thank-you state and its timer anchor', () => {
    const s = useCustomerDisplayStore.getState;
    s().showThankYou({ invoiceTotal: 50, paidAmount: 50, changeDue: 5, wasfatyCovered: 0, invoiceNo: 'INV-1' });
    expect(s().paidAt).toBeGreaterThan(0);

    s().showItem({
      storeNameEn: 'Al-Shifa Pharmacy', storeNameAr: 'صيدلية الشفاء',
      itemNameEn: 'Next Sale Item', qty: 1, unitPrice: 3, lineTotal: 3, linesCount: 1, invoiceTotal: 3,
    });
    expect(s().screen).toBe('item');
    expect(s().paidAt).toBeUndefined();
    expect(s().paidAmount).toBeUndefined();
    expect(s().invoiceNo).toBeUndefined();
  });

  it('welcome resets all transaction fields', () => {
    const s = useCustomerDisplayStore.getState;
    s().showThankYou({ invoiceTotal: 50, paidAmount: 50, changeDue: 0, wasfatyCovered: 0, invoiceNo: 'INV-1' });
    s().showWelcome('Al-Shifa Pharmacy', 'صيدلية الشفاء');
    expect(s().screen).toBe('welcome');
    expect(s().invoiceTotal).toBe(0);
    expect(s().paidAt).toBeUndefined();
  });
});
