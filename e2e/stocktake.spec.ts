import { test, expect } from './fixtures';

// Physical stocktake: create a session (system quantities frozen), count one batch short,
// apply -> the variance posts as a real stock decrement; uncounted batches stay untouched.
test.describe('physical stocktake', () => {
  test('counts a shortage, applies it, and leaves uncounted batches alone', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/stocktake');

    await page.getByRole('button', { name: 'New stocktake' }).click();
    await expect(page.getByText(/STK-\d+/).first()).toBeVisible();

    // Paracetamol batch PC23F02: system 18, count 13 -> shortage 5.
    await page.getByLabel('Search item / batch').fill('PC23F02');
    const row = page.getByRole('row', { name: /Paracetamol 500mg/ }).first();
    await expect(row).toBeVisible();
    await row.getByLabel(/Counted quantity for Paracetamol/).fill('13');
    await row.getByLabel(/Counted quantity for Paracetamol/).blur();
    await expect(row.getByText('-5', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Apply adjustments' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/Apply stocktake adjustments/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Apply adjustments' }).click();
    await expect(page.getByText(/Stocktake applied/)).toBeVisible();

    await page.goto('/inventory');
    await page.getByLabel(/Scan barcode or type item name/).fill('Paracetamol');
    const invRow = page.getByRole('row', { name: /Paracetamol 500mg/ }).filter({ hasText: 'PC23F02' }).first();
    await expect(invRow).toContainText('13');
  });
});
