import { test, expect, dismissDirectionsIfShown } from './fixtures';

const TRAMADOL_BARCODE = '6281007320083';

test.describe('Prescription label print-only output', () => {
  test('prints one body-level 50mm print area + separate preview, no hidden-layout duplicate + no print chaining', async ({ page }) => {
    await page.goto('/');
    const scan = page.getByLabel(/Scan barcode/);
    await scan.fill(TRAMADOL_BARCODE);
    await scan.press('Enter');
    await page.getByRole('button', { name: 'Checkout' }).click();

    await page.getByLabel('Prescriber name').fill('Dr. Print Only');
    await page.getByLabel('Prescription number').fill('RX-E2E-PRINT-ONLY');
    await page.getByLabel(/Patient national ID/).fill('1001002006');
    await page.getByLabel(/^Quantity \(/).fill('2');
    await page.getByRole('button', { name: 'Continue to Payment' }).click();
    await page.getByRole('button', { name: 'Complete Sale' }).click();
    await dismissDirectionsIfShown(page);
    await expect(page.getByText(/^Invoice /)).toBeVisible();

    await page.getByRole('button', { name: 'Rx label' }).click();
    const dialog = page.getByRole('dialog', { name: /Prescription label/ });
    await expect(dialog).toBeVisible();

    const preview = page.locator('#rx-label-preview');
    const printArea = page.locator('#rx-label-print-area');
    await expect(preview).toHaveCount(1);
    await expect(printArea).toHaveCount(1); // one `CartLine`-independent print output; no duplicate print area
    await expect(preview.getByText('RX-E2E-PRINT-ONLY', { exact: false }).first()).toBeVisible();

    // Screen print area is hidden; print-only output is rendered separately at document.body.
    expect(await printArea.evaluate((el) => el.parentElement?.tagName)).toBe('BODY');
    expect(await printArea.evaluate((el) => getComputedStyle(el).display)).toBe('none');
    expect(await printArea.evaluate((el) => el.textContent)).toContain('RX-E2E-PRINT-ONLY');

    const printCss = await page.locator('style').evaluateAll((styles) =>
      styles.map((s) => s.textContent ?? '').find((s) => s.includes('#rx-label-print-area')) ?? ''
    );
    expect(printCss).toContain('@media print');
    expect(printCss).toContain('body > * { display: none !important; }');
    expect(printCss).toContain('body > #rx-label-print-area { display: block !important; }');
    expect(printCss).toContain('#rx-label-print-area * { display: revert !important; }');
    expect(printCss).toContain('width: 50mm');
    expect(printCss).toContain('margin: 0');
    expect(printCss).toContain('padding: 2mm');
    expect(printCss).not.toContain('body * { visibility: hidden; }');

    // Clicking print measures real rendered height + writes `@page size: 50mm`; no direction/Rx chaining.
    await page.evaluate(() => { window.print = () => undefined; });
    await page.getByRole('button', { name: 'Print label' }).click();
    const generatedPageRule = await page.locator('style').evaluateAll((styles) =>
      styles.map((s) => s.textContent ?? '').find((s) => s.includes('@page { size: 50mm')) ?? ''
    );
    const generatedMatch = generatedPageRule.match(/@page \{ size: 50mm ([\d.]+)mm; margin: 0; \}/);
    expect(generatedMatch).not.toBeNull();
    const renderedScrollHeight = await preview.evaluate((el) => el.scrollHeight);
    expect(Number(generatedMatch?.[1])).toBeCloseTo((renderedScrollHeight / 96) * 25.4 + 4, 1);
    expect(await page.locator('#dosage-print-area').count()).toBe(0);
    expect(await page.locator('#receipt-print-area').count()).toBe(0);
  });
});
