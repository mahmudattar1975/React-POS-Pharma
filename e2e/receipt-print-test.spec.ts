import { test, expect, dismissDirectionsIfShown } from './fixtures';
import { tenantStorageKey } from '../src/utils/tenantStorage';

const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('Receipt Print test', () => {
  test('prints current receipt through existing @page pipeline only; no chaining + no business mutation', async ({ page }) => {
    await page.goto('/');
    const scan = page.getByLabel(/Scan barcode/);
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();
    await page.getByRole('button', { name: 'Checkout' }).click();
    await expect(page.getByRole('button', { name: 'Complete Sale' })).toBeVisible();
    await page.getByRole('button', { name: 'Complete Sale' }).click();
    await dismissDirectionsIfShown(page);
    await expect(page.getByText(/^Invoice /)).toBeVisible();

    const salesKey = tenantStorageKey('pharmacy-sales');
    const customerKey = tenantStorageKey('pharmacy-customer');
    const salesBefore = await page.evaluate((key) => localStorage.getItem(key), salesKey);
    const customerBefore = await page.evaluate((key) => localStorage.getItem(key), customerKey);
    const printArea = page.locator('#receipt-print-area');
    await expect(printArea).toBeVisible();
    const renderedBefore = await printArea.innerHTML();

    // `Print directions after the invoice`, when present, must not affect Print test.
    const printDirectionsAfter = page.getByRole('switch', { name: /Print directions after the invoice/ });
    if (await printDirectionsAfter.count()) await printDirectionsAfter.check();

    await page.evaluate(() => {
      const w = window as typeof window & { __printTestCalls?: number };
      w.__printTestCalls = 0;
      window.print = () => { w.__printTestCalls = (w.__printTestCalls ?? 0) + 1; };
    });

    await page.getByRole('button', { name: 'Print test' }).click();

    expect(await page.evaluate(() => (window as typeof window & { __printTestCalls?: number }).__printTestCalls)).toBe(1);
    const generatedPageRule = await page.locator('style').evaluateAll((styles) =>
      styles.map((s) => s.textContent ?? '').find((s) => s.includes('@page { size: 80mm')) ?? ''
    );
    expect(generatedPageRule).toMatch(/@page \{ size: 80mm [\d.]+mm; margin: 0; \}/);
    expect(await printArea.innerHTML()).toBe(renderedBefore); // no rendered receipt change

    // No `Dosage`, `Prescription`, `Print directions`, payment, invoice, or other print jobs.
    expect(await page.locator('#dosage-print-area').count()).toBe(0);
    expect(await page.locator('#rx-label-print-area').count()).toBe(0);
    expect(await page.locator('#receipt-print-area').count()).toBe(1);

    expect(await page.evaluate((key) => localStorage.getItem(key), salesKey)).toBe(salesBefore);
    expect(await page.evaluate((key) => localStorage.getItem(key), customerKey)).toBe(customerBefore);
  });
});
