import { test, expect, dismissDirectionsIfShown } from './fixtures';

// Amoxicillin Syrup: 12.00 SAR, single seeded batch - scans straight into the cart.
const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('insurance claims', () => {
  test('insurance sale creates a claim that can be submitted and reconciled as variance', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/');
    const scan = page.getByLabel(/Scan barcode/);
    await expect(scan).toBeVisible();
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();

    await page.getByRole('button', { name: 'Checkout' }).click();
    await expect(page.getByText('Payment', { exact: true })).toBeVisible();

    // Replace the cash row with an insurance tender for the full amount.
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Insurance' }).click();
    await dialog.getByLabel('Insurance company').fill('Bupa Arabia');
    await dialog.getByLabel('Approval / authorization code (optional)').fill('APP-7788');
    await page.getByRole('button', { name: 'Complete Sale' }).click();
    await dismissDirectionsIfShown(page);
    await expect(page.getByText(/^Invoice /)).toBeVisible();

    await page.goto('/insurance-claims');
    await expect(page.getByText('Bupa Arabia')).toBeVisible();
    await expect(page.getByText('APP-7788')).toBeVisible();
    await expect(page.getByText('12.00').first()).toBeVisible();

    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByText('marked submitted')).toBeVisible();

    await page.getByRole('button', { name: 'Reconcile' }).click();
    const reconcile = page.getByRole('dialog').last();
    await reconcile.getByLabel('Paid amount').fill('10');
    await expect(reconcile.getByText(/below the expected amount by SAR 2\.00/)).toBeVisible();
    await reconcile.getByRole('button', { name: 'Save reconciliation' }).click();
    await expect(page.getByText('reconciled — status variance')).toBeVisible();
    await expect(page.getByText('variance').first()).toBeVisible();
  });
});
