import { describe, expect, it } from 'vitest';
import { customerDisplayLines, customerDisplayPaymentFrames } from './customerDisplay';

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
