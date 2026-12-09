import { test, expect } from './fixtures';

const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('hold / recall cart', () => {
  test('holds a sale without checkout effects and recalls it with cart data intact', async ({ page }) => {
    const createSaleRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/Pos/Create')) createSaleRequests.push(request.url());
    });

    await page.goto('/');
    const scan = page.getByLabel(/Scan barcode/);
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');

    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();
    await expect(page.getByText('SAR 12.00', { exact: false })).toBeVisible();

    await page.getByRole('button', { name: 'Hold sale' }).click();
    await expect(page.getByText('Cart is empty')).toBeVisible();
    await expect(page.getByText('Held sales')).toBeVisible();

    const recall = page.getByRole('button', { name: /Recall Amoxicillin Syrup/ });
    await expect(recall).toBeVisible();
    await recall.click();

    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();
    await expect(page.getByText('SAR 12.00', { exact: false })).toBeVisible();
    await expect(page.getByText('Cart is empty')).toHaveCount(0);
    await expect(recall).toHaveCount(0);
    expect(createSaleRequests).toEqual([]); // hold/recall never charges or mirrors a sale
  });

  test('can delete a held sale', async ({ page }) => {
    await page.goto('/');
    const scan = page.getByLabel(/Scan barcode/);
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await page.getByRole('button', { name: 'Hold sale' }).click();

    await page.getByRole('button', { name: /Delete Amoxicillin Syrup/ }).click();
    await expect(page.getByRole('button', { name: /Recall Amoxicillin Syrup/ })).toHaveCount(0);
    await expect(page.getByText('Cart is empty')).toBeVisible();
  });
});
