import { test, expect } from './fixtures';

// Item-card shelf labels: same dialog as purchase invoices, but the default count is the
// item's TOTAL on-hand in this branch (Paracetamol seeds: 120 + 18 = 138), editable before
// printing. The barcode button sits beside edit/delete in the row actions.
test('item card barcode labels default to the total on-hand quantity', async ({ page }) => {
  await page.goto('/items');
  await expect(page.getByLabel('Print barcode labels').first()).toBeVisible();

  const row = page.getByRole('row', { name: /Paracetamol 500mg/ });
  await row.getByLabel('Print barcode labels').click();

  await expect(page.getByLabel('Labels for Paracetamol 500mg')).toHaveValue('138');
  await expect(page.getByLabel('Label size')).toBeVisible();
  // The print portal also contains the same SVG (hidden until @media print) - assert on the
  // VISIBLE preview instance inside the dialog, not the portal's hidden copy.
  await expect(page.getByRole('dialog').locator('[data-barcode-format] svg rect').first()).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
});
import { seedItems } from '../src/utils/seedData';

// Item-code search: an item's ITM code (and Item No) must work everywhere a barcode does -
// Item Master list filtering, POS type-ahead suggestions, and exact POS scan (typed or
// shelf-label scan). The boot catalogue sync assigns ITM-31842 to the Amoxicillin row.
test('search POS by ITM item code in suggestions and by exact scan', async ({ page }) => {
  test.setTimeout(120_000);
  const amoxicillin = seedItems.find((i) => i.id === 'itm-2')!;
  await page.route('http://localhost:4300/api/items*', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.pathname !== '/api/items') return route.fallback();
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'X-Catalogue-Count': '1' },
      json: { items: [{ ...amoxicillin, itemCode: 'ITM-31842', itemNo: 31842, barcodes: [] }] },
    });
  });

  await page.goto('/');
  const scan = page.getByLabel(/Scan barcode/);
  await expect(scan).toBeVisible();
  await scan.fill('ITM-31842');

  // Type-ahead: the item appears from its item code alone.
  const suggestion = page.locator('.MuiListItemButton-root', { hasText: 'Amoxicillin Syrup 125mg/5ml' });
  await expect(suggestion).toBeVisible();
  await suggestion.click();
  await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();

  // Exact scan by item code adds/increments the same line.
  await scan.fill('ITM-31842');
  await scan.press('Enter');
  await expect(page.locator('input[type="number"]').first()).toHaveValue('2');
});

test('zero-price item warns at scan instead of silently selling at SAR 0.00', async ({ page }) => {
  test.setTimeout(120_000);
  const amoxicillin = seedItems.find((i) => i.id === 'itm-2')!;
  await page.route('http://localhost:4300/api/items*', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.pathname !== '/api/items') return route.fallback();
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'X-Catalogue-Count': '1' },
      json: { items: [{ ...amoxicillin, basePrice: 0, barcodes: [] }] },
    });
  });

  await page.goto('/');
  // Zero the seed batch's purchase price too: with purchasePrice present the POS now falls
  // back to it (no warning), so the warning case needs the batch price gone as well.
  await page.evaluate(() => {
    const key = 'pharmacy-catalog:rest:cc-co-001';
    const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as { state?: { batches?: Array<{ batchNo: string; purchasePrice: number; costPrice: number }> } };
    for (const b of parsed.state?.batches ?? []) {
      if (b.batchNo === 'AX24C09') { b.purchasePrice = 0; b.costPrice = 0; delete (b as Record<string, unknown>).salePriceOverride; }
    }
    localStorage.setItem(key, JSON.stringify(parsed));
  });
  await page.reload();
  const scan = page.getByLabel(/Scan barcode/);
  await expect(scan).toBeVisible();
  await scan.fill('6281007320021');
  await scan.press('Enter');
  await expect(page.getByText(/has no selling price set/)).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'Amoxicillin Syrup' })).toBeVisible();
});

test('unpriced item falls back to batch purchase price instead of 0.00', async ({ page }) => {
  test.setTimeout(120_000);
  const amoxicillin = seedItems.find((i) => i.id === 'itm-2')!;
  await page.route('http://localhost:4300/api/items*', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.pathname !== '/api/items') return route.fallback();
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'X-Catalogue-Count': '1' },
      // No selling price on the item; the seed batch carries purchasePrice 7.5.
      json: { items: [{ ...amoxicillin, basePrice: 0, barcodes: [] }] },
    });
  });

  await page.goto('/');
  // Remove the seed batch's sale override so the purchase-price fallback is what prices it.
  await page.evaluate(() => {
    const key = 'pharmacy-catalog:rest:cc-co-001';
    const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as { state?: { batches?: Array<Record<string, unknown>> } };
    for (const b of parsed.state?.batches ?? []) {
      if (b.batchNo === 'AX24C09') delete b.salePriceOverride;
    }
    localStorage.setItem(key, JSON.stringify(parsed));
  });
  await page.reload();
  const scan = page.getByLabel(/Scan barcode/);
  await expect(scan).toBeVisible();
  await scan.fill('6281007320021');
  await scan.press('Enter');
  const row = page.locator('tbody tr', { hasText: 'Amoxicillin Syrup' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('7.50');
  await expect(page.getByText(/has no selling price set/)).toHaveCount(0);
});
