import { test, expect } from './fixtures';

// Shift history: own closed shifts list, then the persisted closing report for one shift.
test.describe('shift history', () => {
  const closedShift = {
    id: 42,
    cashierId: 1,
    openedAt: '2026-01-01T08:00:00.000Z',
    closedAt: '2026-01-01T20:00:00.000Z',
    openingFloat: 500,
    paidIn: 10,
    paidOut: 0,
    closingAmount: 660,
    status: 2,
    commissionEarned: 12.5,
    totalSales: 150,
    totalReturns: 0,
    cashSales: 160,
    expectedCash: 670,
    cashVariance: -10,
    varianceReason: 'Banknote miscount at handover',
    closedByCashierId: 1,
    shiftType: 1,
    cashOwnershipModel: 1,
    terminalCode: null,
    branchId: null,
    companyId: null,
  };

  test('lists closed shifts and opens the persisted closing report', async ({ page }) => {
    const reportRequests: string[] = [];
    await page.route('http://localhost:5000/Shift/History**', async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: [closedShift],
      });
    });
    await page.route('http://localhost:5000/Shift/ClosingReport**', async (route) => {
      reportRequests.push(route.request().url());
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: {
          shift: closedShift,
          payments: [
            { method: 1, txnCount: 2, amount: 160 },
            { method: 2, txnCount: 1, amount: 40 },
          ],
          cashCounts: [],
          movements: [],
          cashierSummary: [
            { cashierId: 1, cashierName: 'E2E Cashier', transactionCount: 3, totalSales: 200, cashSales: 160, cardSales: 40, otherPayments: 0, returnsCount: 0, returnsTotal: 0, paidIn: 10, paidOut: 0, sessionStatus: 'Closed' },
          ],
        },
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Shift History' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Shift History' })).toBeVisible();
    await expect(dialog.getByText(/#42/)).toBeVisible();

    await dialog.getByRole('button', { name: /Shift #42/ }).click();

    await expect(dialog.getByText('Cash shortage: Banknote miscount at handover')).toBeVisible();
    await expect(dialog.getByText(/670\.00/).first()).toBeVisible();
    await expect(dialog.getByText(/E2E Cashier/)).toBeVisible();
    expect(reportRequests).toHaveLength(1);
    expect(reportRequests[0]).toContain('ClosingReport?id=42');
  });

  test('empty history shows the empty state', async ({ page }) => {
    await page.route('http://localhost:5000/Shift/History**', async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: [],
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Shift History' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('No closed shifts found')).toBeVisible();
  });
});
