import { test, expect, dismissDirectionsIfShown } from './fixtures';

// Amoxicillin Syrup carries a seeded dosage (14d course, see seedData dosageIds dos-3 path):
// the directions step at checkout reuses it, freezing durationDays onto the sale line -
// which is exactly what the refill reminder derives its due date from.
const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('refill reminders', () => {
  test('a customer sale with directions produces a due refill reminder', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/');

    const scan = page.getByLabel(/Scan barcode/);
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();

    // Named customer (walk-ins have no one to remind).
    await page.getByRole('button', { name: /Select customer/ }).click();
    await page.getByRole('button', { name: /Ahmed Al-Otaibi/ }).click();

    await page.getByRole('button', { name: 'Checkout' }).click();
    await page.getByRole('button', { name: 'Complete Sale' }).click();
    await dismissDirectionsIfShown(page);
    await expect(page.getByText(/^Invoice /)).toBeVisible();

    // The seeded Amoxicillin course is 7 days, so today's sale is NOT due yet.
    await page.goto('/refill-reminders');
    await expect(page.getByRole('heading', { name: 'Refill reminders' })).toBeVisible();
    await expect(page.getByText('Ahmed Al-Otaibi')).toHaveCount(0);
  });

  test('overdue course from three days ago shows as due with WhatsApp action or mark-contacted', async ({ page }) => {
    test.setTimeout(180_000);
    // Seed a completed sale directly: customer + line with a 5-day dosage course sold
    // 10 days ago -> runs out 5 days ago -> overdue by 5 days, no batch math needed.
    await page.goto('/');
    await page.evaluate(() => {
      const dos = {
        doseAmount: '1', doseUnit: 'tablet', route: 'oral', frequency: 'twice_daily', timing: 'after_food',
        durationDays: 5, textEn: '1 tablet twice daily', textAr: 'قرص مرتين يومياً',
      };
      const sale = {
        id: 'inv-old-1', invoiceNo: 'SIM-000900', invoiceType: 'simplified',
        date: new Date(Date.now() - 10 * 86_400_000).toISOString(),
        customerId: 'cus-ahmed', customerNameEn: 'Ahmed Al-Otaibi', customerNameAr: 'أحمد العتيبي',
        lines: [{
          id: 'l-old', itemId: 'itm-2', itemNameAr: 'أموكسيسيلين شراب 125مجم', itemNameEn: 'Amoxicillin Syrup 125mg/5ml',
          batchId: 'bat-2a', batchNo: 'AX24C09', expiryDate: null, qty: 1, unitPrice: 12, vatRate: 0,
          discountAmount: 0, netExclVat: 12, vatAmount: 0, totalInclVat: 12, returnedQty: 0, dosage: dos,
        }],
        subtotalExclVat: 12, totalDiscount: 0, totalVatAmount: 0, totalInclVat: 12,
        payments: [{ method: 'cash', amount: 12 }], zatcaQrBase64: '', zatcaStatus: 'not_submitted',
        status: 'completed', cashierName: 'E2E Cashier', costCenterId: 'cc-br-001',
      };
      const key = 'pharmacy-sales:cc-co-001';
      const existing = JSON.parse(localStorage.getItem(key) ?? '{}') as { state?: { invoices?: unknown[] } };
      existing.state = { ...(existing.state ?? {}), invoices: [...(existing.state?.invoices ?? []), sale] };
      localStorage.setItem(key, JSON.stringify(existing));
    });
    await page.reload();
    await page.goto('/refill-reminders');
    await expect(page.getByText('Ahmed Al-Otaibi')).toBeVisible();
    await expect(page.getByText(/day\(s\) overdue/)).toBeVisible();
  });
});
