import { test, expect } from './fixtures';

// Open-shift: no current shift -> Open Drawer dialog. An optional denomination count must
// total the opening float (client fast-check, server enforces exact decimal too).
test.describe('open drawer', () => {
  async function stubNoCurrentShift(page: import('@playwright/test').Page) {
    await page.route('http://localhost:5000/Shift/Current', async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: null,
      });
    });
  }

  test('denomination mismatch blocks opening and sends nothing', async ({ page }) => {
    const openRequests: unknown[] = [];
    await stubNoCurrentShift(page);
    await page.route('http://localhost:5000/Shift/Open', async (route) => {
      openRequests.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: { id: 7, cashierId: 1, openedAt: '2026-01-01T08:00:00.000Z', closedAt: null, openingFloat: 100, paidIn: 0, paidOut: 0, closingAmount: null, status: 1, commissionEarned: null, totalSales: null, totalReturns: null },
      });
    });

    await page.goto('/');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Open Drawer' })).toBeVisible();

    await dialog.getByLabel('Opening Float (SAR)').fill('100');
    await dialog.getByLabel('Quantity of 50', { exact: true }).fill('1');
    await dialog.getByRole('button', { name: 'Open Drawer' }).click();

    await expect(dialog.getByText('Opening denomination total does not match the opening float.')).toBeVisible();
    expect(openRequests).toEqual([]);
  });

  test('matching denominations are sent with the opening float', async ({ page }) => {
    const openRequests: Array<{ openingFloat: number; openingDenominations?: Array<{ denomination: number; quantity: number }>; branchId?: string }> = [];
    await stubNoCurrentShift(page);
    await page.route('http://localhost:5000/Shift/Open', async (route) => {
      openRequests.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: { id: 7, cashierId: 1, openedAt: '2026-01-01T08:00:00.000Z', closedAt: null, openingFloat: 90, paidIn: 0, paidOut: 0, closingAmount: null, status: 1, commissionEarned: null, totalSales: null, totalReturns: null },
      });
    });

    await page.goto('/');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Open Drawer' })).toBeVisible();

    await dialog.getByLabel('Opening Float (SAR)').fill('90');
    await dialog.getByLabel('Quantity of 50', { exact: true }).fill('1');
    await dialog.getByLabel('Quantity of 20', { exact: true }).fill('2');
    await dialog.getByRole('button', { name: 'Open Drawer' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(openRequests).toHaveLength(1);
    expect(openRequests[0].openingFloat).toBe(90);
    expect(openRequests[0].openingDenominations).toEqual([
      { denomination: 50, quantity: 1 },
      { denomination: 20, quantity: 2 },
    ]);
    // E2E terminal has no configured branch, so no branchId is stamped.
    expect(openRequests[0].branchId).toBeUndefined();
  });
});
