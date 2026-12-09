import { test, expect } from './fixtures';
import { tenantStorageKey } from '../src/utils/tenantStorage';

const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('Directions label print', () => {
  test('prints the 50mm label through the print-only portal without duplicating body content or mutating the sale', async ({ page }) => {
    await page.goto('/');
    const scan = page.getByLabel(/Scan barcode/);
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup 125mg/5ml')).toBeVisible();

    await page.getByRole('button', { name: 'Checkout' }).click();
    await page.getByRole('button', { name: 'Complete Sale' }).click();

    // Post-payment directions screen: choose the linked dosage, then continue to the receipt.
    await expect(page.getByText('Directions for this sale')).toBeVisible();
    await page.getByRole('combobox', { name: 'Directions' }).click();
    await page.getByRole('option', { name: /DOS-000003/ }).click();
    await page.getByRole('button', { name: 'Continue to receipt' }).click();
    await expect(page.getByText(/^Invoice /)).toBeVisible();

    const salesKey = tenantStorageKey('pharmacy-sales');
    const salesBefore = await page.evaluate((key) => localStorage.getItem(key), salesKey);

    await page.getByRole('button', { name: 'Directions label' }).click();
    await expect(page.locator('#dosage-print-preview')).toBeVisible();
    await expect(page.locator('#dosage-print-root #dosage-print-area')).toHaveCount(1);
    expect(await page.locator('#dosage-print-root #dosage-print-area').evaluate((el) => getComputedStyle(el).display)).toBe('none');

    await page.evaluate(() => {
      const w = window as typeof window & { __dosagePrintCalls?: number };
      w.__dosagePrintCalls = 0;
      window.print = () => { w.__dosagePrintCalls = (w.__dosagePrintCalls ?? 0) + 1; };
    });

    await page.getByRole('button', { name: 'Print label' }).click();

    expect(await page.evaluate(() => (window as typeof window & { __dosagePrintCalls?: number }).__dosagePrintCalls)).toBe(1);
    const generatedPageRule = await page.locator('style').evaluateAll((styles) =>
      styles.map((s) => s.textContent ?? '').find((s) => s.includes('@page { size: 50mm')) ?? ''
    );
    expect(generatedPageRule).toMatch(/@page \{ size: 50mm [\d.]+mm; margin: 0; \}/);

    // One print-only root, one preview; the receipt print area is not the target of this job.
    await expect(page.locator('#dosage-print-root')).toHaveCount(1);
    await expect(page.locator('#dosage-print-preview')).toHaveCount(1);
    await expect(page.locator('#rx-label-print-area')).toHaveCount(0);

    expect(await page.evaluate((key) => localStorage.getItem(key), salesKey)).toBe(salesBefore);
  });
});
