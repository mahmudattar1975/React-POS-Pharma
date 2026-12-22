// Export a posted purchase invoice as a spreadsheet (download), reusing the same tabular
// shape the A4 document prints. Excel goes through the lazy `xlsx` chunk (never in the first
// bundle - see vite.config.ts), CSV is a plain Blob with a UTF-8 BOM so Excel reads the Arabic
// names correctly. PDF is the browser's own print-to-PDF via PurchaseInvoiceDocument.
import type { PurchaseInvoice } from '../types/purchasing';

export interface PurchaseExportRow {
  item: string;
  qty: number;
  bonusQty: number;
  batchNo: string;
  expiryDate: string;
  unitPrice: number;
  unitCost: number;
  salePrice: number;
  discount1: string;
  discount2: string;
  discount3: string;
  netExclVat: number;
  vatAmount: number;
  totalInclVat: number;
}

export const PURCHASE_EXPORT_HEADERS: (keyof PurchaseExportRow)[] = [
  'item', 'qty', 'bonusQty', 'batchNo', 'expiryDate',
  'unitPrice', 'unitCost', 'salePrice',
  'discount1', 'discount2', 'discount3',
  'netExclVat', 'vatAmount', 'totalInclVat',
];

export function purchaseExportRows(invoice: PurchaseInvoice): PurchaseExportRow[] {
  return invoice.lines.map((line) => ({
    item: `${line.itemNameEn} / ${line.itemNameAr}`.trim(),
    qty: line.qty,
    bonusQty: line.bonusQty,
    batchNo: line.batchNo,
    expiryDate: line.expiryDate ?? '',
    unitPrice: line.unitPurchasePrice,
    unitCost: line.dilutedUnitCostPrice ?? line.unitCostPrice,
    salePrice: line.salePrice ?? 0,
    discount1: line.discount1Percent > 0 ? `${(line.discount1Percent * 100).toFixed(2)}% (${line.discount1Amount})` : '',
    discount2: line.discount2Percent > 0 ? `${(line.discount2Percent * 100).toFixed(2)}% (${line.discount2Amount})` : '',
    discount3: line.discount3Percent > 0 ? `${(line.discount3Percent * 100).toFixed(2)}% (${line.discount3Amount})` : '',
    netExclVat: line.netExclVat,
    vatAmount: line.vatAmount,
    totalInclVat: line.totalInclVat,
  }));
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function purchaseInvoiceToCsv(invoice: PurchaseInvoice): string {
  const rows = purchaseExportRows(invoice);
  const header = PURCHASE_EXPORT_HEADERS.join(',');
  const body = rows.map((row) => PURCHASE_EXPORT_HEADERS.map((key) => csvCell(row[key] as string | number)).join(','));
  const footer = [
    `Subtotal (excl. VAT),${invoice.subtotalExclVat}`,
    `Net (excl. VAT),${invoice.netExclVat}`,
    `Total discounts,${invoice.totalDiscount}`,
    `Total bonus value,${invoice.totalBonusValue}`,
    ...invoice.vatByRate.map((b) => `Input VAT ${(b.rate * 100).toFixed(0)}%,${b.vatAmount}`),
    `Total incl. VAT (SAR),${invoice.totalInclVat}`,
  ];
  return [header, ...body, '', ...footer].join('\n');
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadPurchaseCsv(invoice: PurchaseInvoice): void {
  // BOM so Excel opens the Arabic item names as UTF-8 instead of mojibake.
  const blob = new Blob([`\uFEFF${purchaseInvoiceToCsv(invoice)}`], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `${invoice.invoiceNo}.csv`);
}

export async function downloadPurchaseExcel(invoice: PurchaseInvoice): Promise<void> {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.json_to_sheet(purchaseExportRows(invoice), { header: PURCHASE_EXPORT_HEADERS });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Purchase invoice');
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${invoice.invoiceNo}.xlsx`);
}
