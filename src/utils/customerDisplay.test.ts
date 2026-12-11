import { describe, expect, it } from 'vitest';
import { customerDisplayLines, customerDisplayPaymentFrames, customerDisplayThankYouFrame } from './customerDisplay';

describe('customerDisplay', () => {
  it('shows idle + scan when no sale', () => {
    expect(customerDisplayLines({ paymentOpen: false, linesCount: 0, totalInclVat: 0, patientDue: 0 })).toEqual(['WELCOME', 'SCAN ITEM']);
  });

  it('uses seller idle line when provided', () => {
    expect(customerDisplayLines({ paymentOpen: false, linesCount: 0, totalInclVat: 0, patientDue: 0, idleLine1: 'Pharmacy' })).toEqual(['Pharmacy', 'SCAN ITEM']);
  });

  it('shows item count + total on cart', () => {
    expect(customerDisplayLines({ paymentOpen: false, linesCount: 1, totalInclVat: 12, patientDue: 12 })).toEqual(['1 ITEM', 'TOTAL SAR 12.00']);
    expect(customerDisplayLines({ paymentOpen: false, linesCount: 3, totalInclVat: 12.345, patientDue: 12.345 })).toEqual(['3 ITEMS', 'TOTAL SAR 12.35']);
  });

  it('shows last selected item name + its price while building the cart', () => {
    expect(customerDisplayLines({
      paymentOpen: false, linesCount: 2, totalInclVat: 100, patientDue: 100,
      lastItemName: 'Amoxicillin Syrup 125mg/5ml', lastItemAmount: 12,
    })).toEqual(['AMOXICILLIN SYRUP 12', 'SAR 12.00']);
  });

  it('strips non-ASCII and truncates the item line to the display width', () => {
    expect(customerDisplayLines({
      paymentOpen: false, linesCount: 1, totalInclVat: 9, patientDue: 9,
      lastItemName: 'Panadol أدوية 500mg extra long name', lastItemAmount: 9, columns: 16,
    })).toEqual(['PANADOL 500MG EX', 'SAR 9.00']);
  });

  it('thank-you frame shows paid + invoice total', () => {
    expect(customerDisplayThankYouFrame(211.15)).toEqual(['THANK YOU', 'PAID SAR 211.15']);
  });

  it('shows total due at payment', () => {
    expect(customerDisplayLines({ paymentOpen: true, linesCount: 3, totalInclVat: 50, patientDue: 10 })).toEqual(['TOTAL DUE', 'SAR 10.00']);
  });

  it('additional Wasfaty frames are safe two-line ASCII; no invented hardware logo', () => {
    expect(customerDisplayPaymentFrames(50, 10, true)).toEqual([
      ['TOTAL DUE', 'SAR 10.00'],
      ['INVOICE TOTAL', 'SAR 50.00'],
      ['PATIENT PAYS', 'SAR 10.00'],
    ]);
  });
});
