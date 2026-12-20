import { test, expect } from './fixtures';

test.describe('Inventory & Expiry page', () => {
  test('renders normally', async ({ page }) => {
    await page.goto('/inventory');
    await expect(page.getByRole('heading', { name: 'Inventory & Expiry' })).toBeVisible();
    await expect(page.getByText('Purchase Price')).toBeVisible();
    await expect(page.getByText('Omeprazole', { exact: false }).first()).toBeVisible();
  });

  // Regression test: Batch gained purchasePrice/purchaseDiscountPercent fields after this app had
  // already shipped with just costPrice. A batch persisted to localStorage under the OLD shape
  // (no fix) crashed this page outright - `batch.purchasePrice.toFixed(2)` threw on `undefined`,
  // blanking the entire page with no error boundary to catch it. Fixed in two places: catalogStore
  // .ts's persist `merge` backfills missing fields on rehydration, and this page falls back to 0
  // defensively. This test simulates exactly that stale-browser scenario so a future schema change
  // can't silently reintroduce the same crash.
  test('does not crash when localStorage has a pre-purchase-price batch shape', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
      // The catalogue persists in two slices (see tenantPersistStorage): items in their own key and
      // everything else, including batches, in `rest`.
      localStorage.setItem(
        'pharmacy-catalog:items:cc-co-001',
        JSON.stringify([
          {
            id: 'itm-1',
            barcode: '6281007320014',
            nameAr: 'باراسيتامول 500 مجم',
            nameEn: 'Paracetamol 500mg (20 tabs)',
            unit: 'Strip',
            category: 'Analgesics',
            basePrice: 4.5,
            vatRate: 0,
            requiresBatchTracking: true,
            reorderLevel: 30,
          },
        ]),
      );
      localStorage.setItem(
        'pharmacy-catalog:rest:cc-co-001',
        JSON.stringify({
          // Deliberately missing purchasePrice/purchaseDiscountPercent - the old shape.
          state: {
            batches: [
              {
                id: 'bat-1a',
                itemId: 'itm-1',
                batchNo: 'PC24A17',
                expiryDate: '2027-11-04',
                receivedDate: '2026-07-02',
                qtyOnHand: 120,
                costPrice: 2.8,
              },
            ],
            offers: [],
          },
          version: 0,
        }),
      );
    });

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('/inventory');
    await expect(page.getByRole('heading', { name: 'Inventory & Expiry' })).toBeVisible();
    // The specific backfilled batch (unique by batch number) should render, showing its old cost
    // as the purchase price, the cost price and the sales price (batch-priced sales use the batch
    // purchase price when no sale-price override exists - hence three "2.80" cells in this row),
    // instead of throwing and blanking the whole page.
    const row = page.locator('tr', { hasText: 'PC24A17' });
    await expect(row).toBeVisible();
    await expect(row.getByText('2.80').first()).toBeVisible();
    expect(await row.getByText('2.80').count()).toBe(3);
    expect(errors).toEqual([]);
  });

  // The batches page is the stock history for purchases: by default it shows batches that came
  // from purchases (with their purchase and sales prices), and a head-office transfer batch
  // only appears after switching the Source filter to All batches.
  test('shows purchase batches by default and hides head-office transfers until All batches', async ({ page }) => {
    test.setTimeout(60_000);
    // 1. A head-office transfer batch (not a purchase).
    await page.goto('/head-office-receiving');
    await page.getByRole('combobox').first().click();
    await page.getByRole('option', { name: /Paracetamol 500mg/ }).click();
    await page.getByLabel('Batch / Lot No.').fill('HO26A01');
    await page.getByLabel('Expiry Date').fill('2028-01-31');
    await page.getByLabel('Quantity Received').fill('5');
    await page.getByRole('button', { name: 'Receive Stock' }).first().click();
    await expect(page.getByText(/Stock received from head office/)).toBeVisible();

    // 2. A purchase-invoice batch for the same item.
    await page.goto('/purchases');
    await page.getByRole('combobox').first().click();
    await page.getByRole('option', { name: /Al-Hayat Drug Distribution/ }).click();
    await page.getByLabel("Vendor's invoice no").fill('STOCKHIST-2026-001');
    await page.getByLabel('Scan barcode or type item name / SKU, then Enter').fill('Paracetamol');
    await page.getByLabel('Scan barcode or type item name / SKU, then Enter').press('Enter');
    await page.getByLabel('Qty (paid)').fill('3');
    await page.getByLabel('Batch / Lot No.').fill('PUR26Z01');
    await page.getByLabel('Expiry Date').fill('2028-02-29');
    await page.getByLabel('Unit purchase price (excl. VAT)').fill('2.5');
    await page.getByRole('button', { name: 'Add line to invoice' }).click();
    await page.getByRole('button', { name: /Receive into stock/ }).click();
    await expect(page.getByText(/received from Al-Hayat/)).toBeVisible();

    // 3. Default view (Purchases only): the purchase batch is listed with both prices,
    //    the head-office batch is not.
    await page.goto('/inventory');
    const purchaseRow = page.getByRole('row', { name: /PUR26Z01/ });
    await expect(purchaseRow).toBeVisible();
    await expect(page.getByText('Purchase Price')).toBeVisible();
    await expect(page.getByText('Sales Price')).toBeVisible();
    await expect(page.getByRole('row', { name: /HO26A01/ })).toHaveCount(0);

    // 4. All batches reveals the head-office transfer too.
    await page.getByLabel('Source').click();
    await page.getByRole('option', { name: 'All batches' }).click();
    await expect(page.getByRole('row', { name: /HO26A01/ })).toBeVisible();
  });
});
