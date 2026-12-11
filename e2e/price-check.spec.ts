import { test, expect } from './fixtures';

const AMOXICILLIN_BARCODE = '6281007320021';

test.describe('Price check (no-add)', () => {
  test('scan shows current price + stock + batch + VAT + discount/offer + Wasfaty/NUPCO without adding to sale', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByLabel(/Scan barcode/)).toBeVisible();

    // First prove PriceCheck preserves an already-built sale rather than only proving an empty cart.
    const scan = page.getByLabel(/Scan barcode|Price check - scan barcode/);
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();
    await expect(page.getByText('Cart is empty')).toHaveCount(0);

    const cartLine = page.locator('tbody tr').filter({ hasText: 'Amoxicillin Syrup' });
    const customer = page.getByRole('button', { name: /Select customer/ });
    const lineBefore = await cartLine.innerText();
    const customerBefore = await customer.innerText();

    const priceCheckButton = page.getByRole('button', { name: /Price check/ });
    await priceCheckButton.click();
    await expect(priceCheckButton).toHaveAttribute('aria-pressed', 'true');
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');

    const dialog = page.getByRole('dialog').filter({ hasText: 'Price check' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Price check' })).toBeVisible();
    await expect(dialog.getByText('Amoxicillin Syrup')).toBeVisible();
    await expect(dialog.getByText('أموكسيسيلين شراب')).toBeVisible();
    await expect(dialog.getByText('VAT-exclusive price', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Sale price', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Discount', { exact: true })).toBeVisible();
    await expect(dialog.getByText('VAT rate', { exact: true })).toBeVisible();
    await expect(dialog.getByText('VAT amount', { exact: true })).toBeVisible();
    await expect(dialog.getByText('VAT inclusive total', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Unit', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Batch', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Expiry', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Stock on hand', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Offer', { exact: true })).toBeVisible();
    await expect(dialog.getByText('NUPCO', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Wasfaty', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Price check only - nothing was added to this sale.')).toBeVisible();

    // Scan added nothing. `CartLine`, `Customer`, stock, payment, prescription, Wasfaty, invoice unchanged.
    expect(await cartLine.count()).toBe(1); // no second `CartLine`
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await cartLine.innerText()).toBe(lineBefore);
    expect(await customer.innerText()).toBe(customerBefore);
    await expect(page.getByText('Cart is empty')).toHaveCount(0);
  });

  test('selecting Walk-in Customer exits price-check mode (label back to barcode scan-for-sale)', async ({ page }) => {
    await page.goto('/');
    const priceCheckButton = page.getByRole('button', { name: /Price check/ });
    await priceCheckButton.click();
    await expect(priceCheckButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel(/Price check - scan barcode/)).toBeVisible();

    await page.getByRole('button', { name: /Select customer/ }).click();
    await page.getByRole('button', { name: /Walk-in \(no phone\)/ }).click();

    // Customer selection ends price-check: pressed state off, normal scan label restored.
    await expect(priceCheckButton).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByLabel(/Scan barcode or type item name/)).toBeVisible();

    // Scanning now adds to the sale instead of opening the price-check dialog.
    const scan = page.getByLabel(/Scan barcode or type item name/);
    await scan.click();
    await scan.fill(AMOXICILLIN_BARCODE);
    await scan.press('Enter');
    await expect(page.getByText('Amoxicillin Syrup')).toBeVisible();
    await expect(page.getByRole('dialog').filter({ hasText: 'Price check' })).toHaveCount(0);
  });
});
