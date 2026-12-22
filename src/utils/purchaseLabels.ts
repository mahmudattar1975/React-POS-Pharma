// Row building for the purchase-invoice barcode labels: one label per received unit by
// default (paid + bonus - everything that physically lands on the shelf), the selling price
// WITH its VAT (the till/shelf price the customer sees), and the batch/expiry frozen on the
// purchase line so a reprint months later shows what was actually received.
import type { PurchaseLine } from '../types/purchasing';
import { lineTotalInclVat } from './vat';

export interface PurchaseLabelRow {
  lineId: string;
  itemNameEn: string;
  itemNameAr: string;
  barcode: string;
  // Selling price incl. the line's VAT rate (SAR), or null when no price is known - the
  // label then prints the barcode without a price rather than inventing one.
  inclVatPrice: number | null;
  batchNo: string;
  expiryDate: string | null;
  // Labels to print for this line (default: total received units; editable in the dialog).
  qty: number;
}

export function defaultLabelQty(line: Pick<PurchaseLine, 'qty' | 'bonusQty' | 'totalQty'>): number {
  return Math.max(0, Math.floor(line.totalQty || line.qty + line.bonusQty));
}

export function buildPurchaseLabelRows(
  lines: PurchaseLine[],
  barcodeFor: (line: PurchaseLine) => string,
  // Fallback selling price (excl. VAT) from the item master when the line carries none.
  masterPriceFor?: (line: PurchaseLine) => number | undefined,
): PurchaseLabelRow[] {
  return lines.map((line, index) => {
    const excl = line.salePrice ?? masterPriceFor?.(line);
    const barcode = barcodeFor(line);
    if (!barcode) throw new Error(`Line ${index + 1} (${line.itemNameEn}) has no barcode to label.`);
    return {
      lineId: line.id,
      itemNameEn: line.itemNameEn,
      itemNameAr: line.itemNameAr,
      barcode,
      inclVatPrice: excl !== undefined && Number.isFinite(excl) ? lineTotalInclVat(excl, line.vatRate) : null,
      batchNo: line.batchNo,
      expiryDate: line.expiryDate,
      qty: defaultLabelQty(line),
    };
  });
}
