import { test, expect } from './fixtures';
import { seedItems } from '../src/utils/seedData';

// POS sale by scientific material: the catalogue sync carries each item's material links
// (denormalized names), so typing the ingredient name in the POS scan box finds items
// whose commercial name does not contain it (Amoxicillin Syrup via "Paracetamol" here
// stands in for Augmentin-via-Amoxicillin), and the cart line shows the linked material.
test('search POS by scientific material name and see it on the cart line', async ({ page }) => {
  test.setTimeout(120_000);
  const amoxicillin = seedItems.find((i) => i.id === 'itm-2')!;
  await page.route('http://localhost:4300/api/items*', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.pathname !== '/api/items') return route.fallback();
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'X-Catalogue-Count': '1' },
      json: {
        items: [{
          ...amoxicillin,
          barcodes: [],
          scientificMaterials: [{
            materialId: 1, materialCode: 'SCI-0001', nameEn: 'Paracetamol', nameAr: 'باراسيتامول',
            strengthValue: 500, strengthUnit: 'mg', sequence: 0,
          }],
        }],
      },
    });
  });

  await page.goto('/');
  const scan = page.getByLabel(/Scan barcode/);
  await expect(scan).toBeVisible();
  await scan.fill('Para');

  const option = page.locator('.MuiListItemButton-root', { hasText: 'Amoxicillin Syrup 125mg/5ml' });
  await expect(option).toBeVisible();
  await expect(option).toContainText('Paracetamol');
  await option.click();

  await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();
  await expect(page.getByText('Paracetamol 500mg')).toBeVisible();
});
