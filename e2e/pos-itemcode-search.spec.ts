import { test, expect } from './fixtures';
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
