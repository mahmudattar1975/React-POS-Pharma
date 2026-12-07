import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const root = 'F:\\SOURCE\\React\\Pharmacy-App\\server\\src\\validation';
const { validateSaleInput } = await import(pathToFileURL(`${root}\\sales.ts`).href);
const { validateReturnInput } = await import(pathToFileURL(`${root}\\sales.ts`).href);
const { validateReceiving } = await import(pathToFileURL(`${root}\\receiving.ts`).href);

const line = {
  id: 'line-1', itemId: 'itm-1', itemNameAr: '', itemNameEn: 'Paracetamol', batchId: 'bat-1',
  batchNo: 'B1', expiryDate: '2027-01-01', qty: 2, unitPrice: 50, vatRate: 0.15,
  discountAmount: 0, netExclVat: 100, vatAmount: 15, totalInclVat: 115, returnedQty: 0,
};
const sale = {
  id: 'sale-1', invoiceNo: 'RIY-SIM-000001', invoiceType: 'simplified', date: new Date('2026-11-27T10:00:00Z').toISOString(),
  lines: [line], subtotalExclVat: 100, totalDiscount: 0, totalVatAmount: 15, totalInclVat: 115,
  payments: [{ method: 'cash', amount: 115 }], zatcaQrBase64: 'base64', zatcaStatus: 'phase1_fallback',
  status: 'completed', cashierName: 'forged',
};
const ret = {
  id: 'return-1', returnNo: 'RIY-CN-000001', date: new Date('2026-11-27T11:00:00Z').toISOString(),
  originalInvoiceId: 'sale-1', originalInvoiceNo: 'RIY-SIM-000001',
  lines: [{ saleLineId: 'line-1', itemNameEn: 'Paracetamol', qty: 1, refundAmount: 57.5 }],
  totalRefund: 57.5, reason: 'damaged',
};
const receiving = {
  receivingId: 'rcv-1', batchId: 'bat-1', itemId: 'itm-1', itemNameAr: '', itemNameEn: 'Paracetamol',
  batchNo: 'B1', expiryDate: '2027-01-01', receivedDate: '2026-11-27', qty: 10,
  purchasePrice: 10, purchaseDiscountPercent: 0, costPrice: 10,
};

function bench(name: string, fn: () => void, iterations = 2000): void {
  for (let i = 0; i < 200; i++) fn(); // warm-up
  const start = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const total = performance.now() - start;
  console.log(`${name}: ${total.toFixed(2)} ms / ${iterations} = ${(total / iterations).toFixed(4)} ms per request`);
}

bench('sale validation (SEC-04)', () => { validateSaleInput(sale, 'Amal Saleh'); });
bench('return validation (SEC-03)', () => { validateReturnInput(ret); });
bench('receiving validation (SEC-05)', () => { validateReceiving(receiving); });
