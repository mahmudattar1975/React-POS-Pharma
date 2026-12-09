import { test, expect } from './fixtures';

// Phase B2: shift-level cash movements. Paid in adds drawer cash; paid out removes it;
// amounts are sent explicitly and shown against the current shift before close reconciliation.
test.describe('shift PaidIn / PaidOut', () => {
  test('records paid in and paid out for the current open shift', async ({ page }) => {
    const shift = {
      id: 1,
      cashierId: 1,
      openedAt: '2026-01-01T08:00:00.000Z',
      closedAt: null,
      openingFloat: 500,
      paidIn: 0,
      paidOut: 0,
      closingAmount: null,
      status: 1,
      commissionEarned: 0,
      totalSales: 0,
      totalReturns: 0,
    };
    const requests: Array<{ path: string; amount: number }> = [];

    await page.route('http://localhost:5000/Shift/PaidIn', async (route) => {
      const body = route.request().postDataJSON() as { amount: number };
      requests.push({ path: 'PaidIn', amount: body.amount });
      shift.paidIn += body.amount;
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: shift });
    });
    await page.route('http://localhost:5000/Shift/PaidOut', async (route) => {
      const body = route.request().postDataJSON() as { amount: number };
      requests.push({ path: 'PaidOut', amount: body.amount });
      shift.paidOut += body.amount;
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: shift });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Close Drawer' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Close Drawer' })).toBeVisible();
    await expect(dialog.getByText('Cash Movements')).toBeVisible();

    const amount = dialog.getByLabel('Paid in/out Amount (SAR)');
    await amount.fill('50');
    await dialog.getByRole('button', { name: 'Paid in', exact: true }).click();
    await expect(dialog.getByText(/Paid in.*50\.00/)).toBeVisible();

    await amount.fill('20');
    await dialog.getByRole('button', { name: 'Paid out', exact: true }).click();
    await expect(dialog.getByText(/Paid out.*20\.00/)).toBeVisible();

    expect(requests).toEqual([
      { path: 'PaidIn', amount: 50 },
      { path: 'PaidOut', amount: 20 },
    ]);
  });

  test('rejects invalid cash movement amounts client-side', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Close Drawer' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Paid in/out Amount (SAR)').fill('0');
    await dialog.getByRole('button', { name: 'Paid in', exact: true }).click();
    await expect(dialog.getByText('Enter a valid paid in/out amount.')).toBeVisible();
  });
});
