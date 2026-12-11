import { test, expect } from './fixtures';

// Floating calculator smoke: opens from the layout button on any screen, computes with the
// on-screen keys and the physical keyboard, and closes again.
test.describe('floating calculator', () => {
  test('opens, computes 12 + 8 = 20, and closes', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: 'Calculator' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Calculator' })).toBeVisible();

    for (const label of ['1', '2', '+', '8', '=']) {
      await page.getByRole('button', { name: label, exact: true }).click();
    }
    await expect(page.getByText('12 + 8 =', { exact: true })).toBeVisible();
    await expect(page.getByText('20', { exact: true }).last()).toBeVisible();

    await page.getByRole('button', { name: 'Clear history' }).click();
    await expect(page.getByText('12 + 8 = 20')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Calculator' })).toBeHidden();
  });

  test('physical keyboard drives the calculator while open', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Calculator' }).first().click();
    await page.keyboard.press('6');
    await page.keyboard.press('*');
    await page.keyboard.press('7');
    await page.keyboard.press('Enter');
    await expect(page.getByText('42', { exact: true }).last()).toBeVisible();
  });
});
