import { test, expect, dismissDirectionsIfShown } from './fixtures';

// Amoxicillin Syrup: 12.00 SAR, single seeded batch - scans straight into the cart.
const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('Customer display (second monitor)', () => {
  test('mirrors item + price, total due at payment, thank-you only after sale completes', async ({ page, context }) => {
    // Real two-window setup: POS stays put, display opens in a second tab of the same
    // browser profile (shared localStorage is the sync channel).
    const display = await context.newPage();
    await page.goto('/');
    await display.goto('/customer-display');
    await expect(display.getByText('Welcome')).toBeVisible();

    const scan = page.getByLabel(/Scan barcode/);
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();

    // Scanning shows the item and its price on the customer display.
    await expect(display.getByText('Amoxicillin Syrup 125mg/5ml')).toBeVisible();
    await expect(display.getByText('SAR 12.00').first()).toBeVisible();
    await expect(display.getByText(/1 ITEM/)).toBeVisible();

    // Opening payment shows the amount due (invoice total).
    await page.getByRole('button', { name: 'Checkout' }).click();
    await expect(page.getByText('Payment', { exact: true })).toBeVisible();
    await expect(display.getByText(/TOTAL DUE/)).toBeVisible();
    await expect(display.getByText('SAR 12.00').first()).toBeVisible();

    // Cancelling payment must NOT show thank-you; the sale is untouched on the POS.
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();
    await expect(display.getByAltText(/Thank you for visiting us/i)).toHaveCount(0);

    // Completing the sale (invoice saved + payment settled) brings the thank-you screen.
    await page.getByRole('button', { name: 'Checkout' }).click();
    await page.getByRole('button', { name: 'Complete Sale' }).click();
    await dismissDirectionsIfShown(page);
    await expect(page.getByText(/^Invoice /)).toBeVisible();

    await expect(display.getByAltText(/Thank you for visiting us/i)).toBeVisible();
    await expect(display.getByText('Invoice total')).toBeVisible();
    await expect(display.getByText('SAR 12.00').first()).toBeVisible();
    await expect(display.getByText('Paid')).toBeVisible();

    await display.close();
  });

  test('welcome screen shows pharmacy branding', async ({ page }) => {
    await page.goto('/customer-display');
    await expect(page.getByText('Welcome')).toBeVisible();
    await expect(page.getByText('مرحباً بكم')).toBeVisible();
    await expect(page.getByText('Al-Shifa Pharmacy')).toBeVisible();
  });
});
