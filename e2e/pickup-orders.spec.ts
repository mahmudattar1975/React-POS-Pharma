import { test, expect, dismissDirectionsIfShown } from './fixtures';

// Amoxicillin Syrup: 12.00 SAR, single seeded batch - scans straight into the cart.
const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('click & collect pickup orders', () => {
  test('reserve for pickup, recall by reference, and complete the sale', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/');
    const scan = page.getByLabel(/Scan barcode/);
    await expect(scan).toBeVisible();
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();

    await page.getByRole('button', { name: 'Reserve for pickup' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Channel').click();
    await page.getByRole('option', { name: 'WhatsApp' }).click();
    await dialog.getByLabel('Notes (optional)').fill('Collects after 6 PM');
    await dialog.getByRole('button', { name: 'Reserve', exact: true }).click();

    await expect(page.getByText(/Reserved for pickup — reference PK-/)).toBeVisible();
    await expect(page.getByText('Cart is empty')).toBeVisible();

    const chip = page.getByRole('button', { name: /Recall pickup PK-/ });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();

    await page.getByRole('button', { name: 'Checkout' }).click();
    await page.getByRole('button', { name: 'Complete Sale' }).click();
    await dismissDirectionsIfShown(page);
    await expect(page.getByText(/^Invoice /)).toBeVisible();
  });
});
