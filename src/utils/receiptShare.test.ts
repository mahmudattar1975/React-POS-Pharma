import { describe, expect, it } from 'vitest';
import type { SaleHeader, SaleLine } from '../types/sales';
import { normalizeWhatsAppPhone, receiptMailtoUrl, receiptShareText, receiptWhatsAppUrl } from './receiptShare';

function line(overrides: Partial<SaleLine> = {}): SaleLine {
  return {
    id: 'line-1',
    itemId: 'item-1',
    itemNameAr: 'بنادول',
    itemNameEn: 'Paracetamol',
    batchId: 'batch-1',
    batchNo: 'B1',
    expiryDate: null,
    qty: 2,
    unitPrice: 5,
    vatRate: 0,
    discountAmount: 0,
    netExclVat: 10,
    vatAmount: 0,
    totalInclVat: 10,
    returnedQty: 0,
    unit: 'Strip',
    ...overrides,
  };
}

function invoice(overrides: Partial<SaleHeader> = {}): SaleHeader {
  return {
    id: 'sale-1',
    invoiceNo: 'SIM-000001',
    invoiceType: 'simplified',
    date: '2026-12-09T10:00:00.000Z',
    customerNameEn: 'Customer',
    lines: [line()],
    subtotalExclVat: 10,
    totalDiscount: 0,
    totalVatAmount: 0,
    totalInclVat: 10,
    payments: [{ method: 'cash', amount: 10 }],
    zatcaQrBase64: '',
    zatcaStatus: 'phase2_reported',
    status: 'completed',
    cashierName: 'Cashier',
    ...overrides,
  };
}

describe('receiptShare', () => {
  it('serializes invoice, items, VAT, discounts, totals, customer + reprint-safe wording', () => {
    const text = receiptShareText(invoice({ totalDiscount: 1, totalVatAmount: 1.35, totalInclVat: 10.35 }), 'Pharmacy');
    expect(text).toContain('Seller: Pharmacy');
    expect(text).toContain('Receipt: SIM-000001');
    expect(text).toContain('Customer: Customer');
    expect(text).toContain('- Paracetamol x2 Strip  SAR 10.00');
    expect(text).toContain('Discount: SAR 1.00');
    expect(text).toContain('VAT: SAR 1.35');
    expect(text).toContain('Total incl. VAT: SAR 10.35');
    expect(text).toContain('reprinting does not re-price');
  });

  it('builds RFC-friendly mailto prefill with recipient + seller', () => {
    const url = receiptMailtoUrl(invoice(), 'customer@example.com', 'Pharmacy');
    expect(url.startsWith('mailto:customer%40example.com?')).toBe(true);
    expect(url).toContain('subject=Receipt%20SIM-000001');
    expect(url).toContain('body=Seller%3A%20Pharmacy');
    expect(url).not.toContain('+');
  });

  it('builds WhatsApp prefill + optional recipient', () => {
    const url = receiptWhatsAppUrl(invoice(), '0512345678', 'Pharmacy');
    expect(url.startsWith('https://wa.me/966512345678?text=')).toBe(true);
    expect(url).toContain('Receipt%3A%20SIM-000001');
    expect(url).not.toContain('+');
  });

  it.each([
    ['0512345678', '966512345678'],
    ['966512345678', '966512345678'],
    ['+966512345678', '966512345678'],
    ['00966512345678', '966512345678'],
    ['512345678', '966512345678'],
    ['9660512345678', '966512345678'],
    ['', ''],
  ])('normalizes phone %s', (phone, expected) => {
    expect(normalizeWhatsAppPhone(phone)).toBe(expected);
  });
});
