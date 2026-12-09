import type { SaleHeader, SaleLine } from '../types/sales';

function money(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

function lineName(line: SaleLine): string {
  return line.itemNameEn || line.itemNameAr || 'Item';
}

function shareDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function receiptShareSubject(invoice: SaleHeader): string {
  return `Receipt ${invoice.invoiceNo}`;
}

export function receiptShareText(invoice: SaleHeader, sellerName = ''): string {
  const customer = invoice.customerNameEn || invoice.customerNameAr || 'Walk-in Customer';
  const lines = invoice.lines.map((line) => {
    const unit = line.unit ? ` ${line.unit}` : '';
    return `- ${lineName(line)} x${line.qty}${unit}  SAR ${money(line.totalInclVat)}`;
  });

  return [
    sellerName ? `Seller: ${sellerName}` : '',
    `Receipt: ${invoice.invoiceNo}`,
    `Date: ${shareDate(invoice.date)}`,
    `Customer: ${customer}`,
    invoice.invoiceType ? `Type: ${invoice.invoiceType}` : '',
    '',
    'Items:',
    ...lines,
    '',
    `Subtotal (ex VAT): SAR ${money(invoice.subtotalExclVat)}`,
    `Discount: SAR ${money(invoice.totalDiscount)}`,
    `VAT: SAR ${money(invoice.totalVatAmount)}`,
    `Total incl. VAT: SAR ${money(invoice.totalInclVat)}`,
    '',
    `ZATCA status: ${invoice.zatcaStatus ?? 'unknown'}`,
    `This shared receipt does not change the original invoice; reprinting does not re-price it.`,
  ].filter((row) => row !== '').join('\n');
}

export function receiptMailtoUrl(invoice: SaleHeader, recipient = '', sellerName = ''): string {
  const params = new URLSearchParams({
    subject: receiptShareSubject(invoice),
    body: receiptShareText(invoice, sellerName),
  });
  const to = recipient.trim() ? encodeURIComponent(recipient.trim()) : '';
  // URLSearchParams uses '+' for spaces; RFC 6068 mailto bodies expect percent-encoding.
  const query = params.toString().replace(/\+/g, '%20');
  return `mailto:${to}${query ? `?${query}` : ''}`;
}

export function normalizeWhatsAppPhone(phone = ''): string {
  let digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `966${digits.slice(1)}`; // local Saudi mobile/fixed leading zero
  else if (digits.startsWith('5') && digits.length === 9) digits = `966${digits}`; // Saudi local mobile
  else if (digits.startsWith('9660')) digits = `966${digits.slice(4)}`; // country code + local leading zero
  return digits;
}

export function receiptWhatsAppUrl(invoice: SaleHeader, phone = '', sellerName = ''): string {
  const normalized = normalizeWhatsAppPhone(phone);
  const text = receiptShareText(invoice, sellerName);
  const query = new URLSearchParams({ text }).toString().replace(/\+/g, '%20');
  return `https://wa.me/${normalized}${query ? `?${query}` : ''}`;
}

export function openExternalShareUrl(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}
