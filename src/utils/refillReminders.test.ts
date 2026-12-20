import { describe, expect, it } from 'vitest';
import type { SaleHeader, SaleLine } from '../types/sales';
import { buildRefillReminders, addDays, daysBetween } from './refillReminders';

function line(overrides: Partial<SaleLine> = {}): SaleLine {
  return {
    id: 'l1', itemId: 'itm-1', itemNameAr: 'دواء', itemNameEn: 'Test Drug',
    batchId: 'b1', batchNo: 'B1', expiryDate: null, qty: 30,
    unitPrice: 10, vatRate: 0, discountAmount: 0, netExclVat: 300, vatAmount: 0,
    totalInclVat: 300, returnedQty: 0,
    dosage: {
      doseAmount: '1', doseUnit: 'tablet', route: 'oral', frequency: 'once_daily', timing: 'none',
      durationDays: 30, textEn: '1 tablet once daily', textAr: 'قرص واحد مرة يومياً',
    } as SaleLine['dosage'],
    ...overrides,
  } as SaleLine;
}

function invoice(overrides: Partial<SaleHeader> = {}): SaleHeader {
  return {
    id: 'inv-1', invoiceNo: 'SIM-1', invoiceType: 'simplified', date: '2026-11-25T10:00:00.000Z',
    customerId: 'cus-1', customerNameAr: 'أحمد', customerNameEn: 'Ahmed',
    lines: [line()], subtotalExclVat: 300, totalDiscount: 0, totalVatAmount: 0, totalInclVat: 300,
    payments: [], zatcaQrBase64: '', zatcaStatus: 'not_submitted', status: 'completed',
    cashierName: 'Cashier 1',
    ...overrides,
  } as SaleHeader;
}

describe('buildRefillReminders', () => {
  it('derives due date from last sale + dosage duration and filters not-yet-due', () => {
    const invoices = [invoice()];
    // 2026-11-25 + 30d = 2026-12-25 due; at 2026-12-10 there are 15 days left -> not due.
    expect(buildRefillReminders(invoices, { today: '2026-12-10' })).toHaveLength(0);
    const due = buildRefillReminders(invoices, { today: '2026-12-23' });
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({
      reminderKey: 'cus-1:itm-1', customerName: 'Ahmed', dueDate: '2026-12-25',
      daysUntilDue: 2, durationDays: 30, qtyRemaining: 30, lastInvoiceNo: 'SIM-1',
    });
  });

  it('keeps overdue reminders and drops ones older than the window', () => {
    const old = invoice({ date: '2026-01-01T10:00:00.000Z' });
    expect(buildRefillReminders([old], { today: '2026-12-23' })).toHaveLength(0);
    const overdue = buildRefillReminders([invoice()], { today: '2026-12-30' });
    expect(overdue[0]?.daysUntilDue).toBe(-5);
  });

  it('skips walk-in (no customer), lines without dosage duration, and fully returned lines', () => {
    expect(buildRefillReminders([invoice({ customerId: '' })], { today: '2026-12-23' })).toHaveLength(0);
    expect(buildRefillReminders(
      [invoice({ lines: [line({ dosage: { doseAmount: '1', doseUnit: 'tablet', route: 'oral', frequency: 'once_daily', timing: 'none', textEn: 'x', textAr: 'x' } as SaleLine['dosage'] })] })],
      { today: '2026-12-23' },
    )).toHaveLength(0);
    expect(buildRefillReminders(
      [invoice({ lines: [line({ qty: 30, returnedQty: 30 })] })],
      { today: '2026-12-23' },
    )).toHaveLength(0);
  });

  it('nets returns and resets quantity when a new course starts after the old supply ran out', () => {
    const first = invoice({ date: '2026-10-01T10:00:00.000Z', lines: [line({ qty: 30, returnedQty: 10 })] });
    const second = invoice({
      id: 'inv-2', invoiceNo: 'SIM-2', date: '2026-11-25T10:00:00.000Z',
      lines: [line({ id: 'l2', qty: 30 })],
    });
    const rows = buildRefillReminders([first, second], { today: '2026-12-24' });
    expect(rows).toHaveLength(1);
    // Old course (20 net) expired 2026-10-31, so only the new 30 count.
    expect(rows[0]?.qtyRemaining).toBe(30);
    expect(rows[0]?.lastInvoiceNo).toBe('SIM-2');
  });

  it('attaches the customer phone when provided', () => {
    const rows = buildRefillReminders([invoice()], {
      today: '2026-12-24',
      phonesByCustomerId: { 'cus-1': '0555000000' },
    });
    expect(rows[0]?.phone).toBe('0555000000');
  });
});

describe('date helpers', () => {
  it('addDays/daysBetween round-trip across month boundaries', () => {
    expect(addDays('2026-12-25', 30)).toBe('2027-01-24');
    expect(daysBetween('2026-12-25', '2026-12-23')).toBe(-2);
  });
});
