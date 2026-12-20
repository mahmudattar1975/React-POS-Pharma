import { test, expect, type Page } from './fixtures';

// Close-shift reconciliation: the server preview drives expected cash / variance; a shortage
// requires a reason before Close is enabled, and the reason is carried into the summary.
function previewBody(expectedCash: number, variance: number) {
  return {
    id: 2,
    openedAt: '2026-11-12T02:48:02.000Z',
    closedAt: '2026-11-12T20:00:00.000Z',
    openingFloat: 0,
    paidIn: 2000,
    paidOut: 2000,
    closingAmount: expectedCash + variance,
    cashSales: 3441.35,
    totalSales: 3503.35,
    totalReturns: 59.79,
    drawerReturned: 0,
    commissionEarned: 0,
    expectedCash,
    cashVariance: variance,
    varianceReasonRequired: variance !== 0,
    varianceReason: null,
    subTotalExVat: 0,
    totalDiscounts: 0,
    totalVat: 0,
    netSales: 0,
    paymentsByMethod: [],
  };
}

async function stubCloseEndpoints(page: Page, opts: { expectedCash: number }) {
  await page.route('http://localhost:5000/Shift/ClosePreview', async (route) => {
    const body = route.request().postDataJSON() as { closingAmount: number };
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      json: previewBody(opts.expectedCash, body.closingAmount - opts.expectedCash),
    });
  });
  await page.route('http://localhost:5000/Shift/Close', async (route) => {
    const body = route.request().postDataJSON() as { closingAmount: number; varianceReason?: string };
    // Mirror the real backend: a mismatched count without a reason is a 400.
    const variance = body.closingAmount - opts.expectedCash;
    if (variance !== 0 && !body.varianceReason?.trim()) {
      await route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, body: 'A reason is required when counted cash differs from expected cash.' });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      json: { ...previewBody(opts.expectedCash, variance), varianceReason: body.varianceReason ?? null },
    });
  });
}

test.describe('shift close reconciliation', () => {
  test('shortage requires a variance reason, then closes with the reason recorded', async ({ page }) => {
    const closeRequests: Array<{ closingAmount: number; varianceReason?: string }> = [];

    await page.route('http://localhost:5000/Shift/ClosePreview', async (route) => {
      const body = route.request().postDataJSON() as { closingAmount: number };
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: {
          id: 1,
          openedAt: '2026-01-01T08:00:00.000Z',
          closedAt: '2026-01-01T20:00:00.000Z',
          openingFloat: 500,
          paidIn: 0,
          paidOut: 0,
          closingAmount: body.closingAmount,
          cashSales: 0,
          totalSales: 0,
          totalReturns: 0,
          drawerReturned: 0,
          commissionEarned: 0,
          expectedCash: 160,
          cashVariance: body.closingAmount - 160,
          varianceReasonRequired: body.closingAmount !== 160,
          subTotalExVat: 0,
          totalDiscounts: 0,
          totalVat: 0,
          netSales: 0,
          paymentsByMethod: [],
        },
      });
    });

    await page.route('http://localhost:5000/Shift/Close', async (route) => {
      const body = route.request().postDataJSON() as { closingAmount: number; varianceReason?: string };
      closeRequests.push(body);
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: {
          id: 1,
          openedAt: '2026-01-01T08:00:00.000Z',
          closedAt: '2026-01-01T20:00:00.000Z',
          openingFloat: 500,
          paidIn: 0,
          paidOut: 0,
          closingAmount: body.closingAmount,
          cashSales: 0,
          totalSales: 0,
          totalReturns: 0,
          drawerReturned: 0,
          commissionEarned: 0,
          expectedCash: 160,
          cashVariance: body.closingAmount - 160,
          varianceReason: body.varianceReason ?? null,
          subTotalExVat: 0,
          totalDiscounts: 0,
          totalVat: 0,
          netSales: 0,
          paymentsByMethod: [],
        },
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Close Drawer' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Close Drawer' })).toBeVisible();

    await dialog.getByLabel('Cash Counted (SAR)').fill('150');

    // Preview (debounced) shows server expected cash; the variance makes the reason mandatory.
    const reasonField = dialog.getByLabel(/Variance Reason/);
    await expect(reasonField).toBeVisible();
    await expect(dialog.getByText('Expected Cash', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close Drawer' })).toBeDisabled();
    expect(closeRequests).toEqual([]);

    await reasonField.fill('Banknote miscount at handover');
    await dialog.getByRole('button', { name: 'Close Drawer' }).click();

    await expect(dialog.getByRole('heading', { name: 'Shift Closed' })).toBeVisible();
    await expect(dialog.getByText('Cash shortage: Banknote miscount at handover')).toBeVisible();
    expect(closeRequests).toEqual([{ closingAmount: 150, varianceReason: 'Banknote miscount at handover' }]);
  });

  test('balanced count closes without a reason field', async ({ page }) => {
    await page.route('http://localhost:5000/Shift/ClosePreview', async (route) => {
      const body = route.request().postDataJSON() as { closingAmount: number };
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: {
          id: 1,
          openedAt: '2026-01-01T08:00:00.000Z',
          closedAt: '2026-01-01T20:00:00.000Z',
          openingFloat: 500,
          paidIn: 0,
          paidOut: 0,
          closingAmount: body.closingAmount,
          cashSales: 0,
          totalSales: 0,
          totalReturns: 0,
          drawerReturned: 0,
          commissionEarned: 0,
          expectedCash: 160,
          cashVariance: body.closingAmount - 160,
          varianceReasonRequired: false,
          paymentsByMethod: [],
        },
      });
    });
    await page.route('http://localhost:5000/Shift/Close', async (route) => {
      const body = route.request().postDataJSON() as { closingAmount: number };
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: {
          id: 1,
          openedAt: '2026-01-01T08:00:00.000Z',
          closedAt: '2026-01-01T20:00:00.000Z',
          openingFloat: 500,
          paidIn: 0,
          paidOut: 0,
          closingAmount: body.closingAmount,
          cashSales: 0,
          totalSales: 0,
          totalReturns: 0,
          drawerReturned: 0,
          commissionEarned: 0,
          expectedCash: 160,
          cashVariance: 0,
          varianceReason: null,
          paymentsByMethod: [],
        },
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Close Drawer' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Cash Counted (SAR)').fill('160');
    await expect(dialog.getByText('Expected Cash', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel(/Variance Reason/)).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Close Drawer' }).click();
    await expect(dialog.getByRole('heading', { name: 'Shift Closed' })).toBeVisible();
  });

  test('counted amount of 0 still requires a variance reason (regression)', async ({ page }) => {
    await stubCloseEndpoints(page, { expectedCash: 3441.35 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Close Drawer' }).click();

    const dialog = page.getByRole('dialog');
    // Reference figure is visible BEFORE typing anything (fetched on open with amount 0).
    await expect(dialog.getByText(/Expected Cash \(system\): 3,441\.35 SAR/)).toBeVisible({ timeout: 15000 });
    await expect(dialog.getByText(/Cash Sales \(system\): 3,441\.35 SAR/)).toBeVisible();
    await dialog.getByLabel('Cash Counted (SAR)').fill('0');
    // The system expected cash stays visible under the counted field as the reference.
    await expect(dialog.getByText(/Expected Cash \(system\): 3,441\.35 SAR/)).toBeVisible({ timeout: 15000 });
    // Server flags the reason as required; the field must appear and block submit.
    await expect(dialog.getByLabel(/Variance Reason/)).toBeVisible({ timeout: 15000 });
    await expect(dialog.getByRole('button', { name: 'Close Drawer' })).toBeDisabled();
    await dialog.getByLabel(/Variance Reason/).fill('Drawer emptied to bank float');
    await expect(dialog.getByRole('button', { name: 'Close Drawer' })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Close Drawer' }).click();
    await expect(dialog.getByRole('heading', { name: 'Shift Closed' })).toBeVisible();
  });

  test('submit is blocked while the preview is still calculating', async ({ page }) => {
    let releasePreview!: () => void;
    const gate = new Promise<void>((resolve) => { releasePreview = resolve; });
    await page.route('http://localhost:5000/Shift/ClosePreview', async (route) => {
      await gate;
      const body = route.request().postDataJSON() as { closingAmount: number };
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: previewBody(100, body.closingAmount - 100),
      });
    });
    await page.route('http://localhost:5000/Shift/Close', async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        json: previewBody(100, 0),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Close Drawer' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Cash Counted (SAR)').fill('100');
    // Preview still in flight: Close must be disabled (no reasonless submit against stale math).
    await expect(dialog.getByRole('button', { name: 'Close Drawer' })).toBeDisabled();
    releasePreview();
    await expect(dialog.getByText('Expected Cash', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close Drawer' })).toBeEnabled();
  });

  test('print area is the Session Closing Summary sheet', async ({ page }) => {
    const closeBody = {
      id: 98,
      openedAt: '2026-12-15T08:00:00.000Z',
      closedAt: '2026-12-15T20:00:00.000Z',
      openingFloat: 0,
      paidIn: 0,
      paidOut: 0,
      closingAmount: 104.93,
      cashSales: 104.93,
      totalSales: 405.01,
      totalReturns: 0,
      drawerReturned: 0,
      commissionEarned: 0,
      expectedCash: 104.93,
      cashVariance: 0,
      totalDiscounts: 0,
      netSales: 405.01,
      paymentsByMethod: [
        { method: 1, amount: 104.93, txnCount: 3 },
        { method: 2, amount: 300.08, txnCount: 2 },
      ],
    };
    await page.route('http://localhost:5000/Shift/ClosePreview', async (route) => {
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: closeBody });
    });
    await page.route('http://localhost:5000/Shift/Close', async (route) => {
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: closeBody });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Close Drawer' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Cash Counted (SAR)').fill('104.93');
    await dialog.getByRole('button', { name: 'Close Drawer' }).click();
    await expect(dialog.getByRole('heading', { name: 'Shift Closed' })).toBeVisible();

    await page.emulateMedia({ media: 'print' });
    const sheet = page.locator('#shift-close-print-area');
    await expect(sheet.getByText('Session Closing Summary')).toBeVisible();
    await expect(sheet.getByText('POS/00098').first()).toBeVisible();
    // Dates print as full datetimes (yyyy-mm-dd hh:mm), not date-only.
    await expect(sheet.getByText(/2026-12-15 \d{2}:\d{2}/).first()).toBeVisible();
    await expect(sheet.getByText('Total: Cash')).toBeVisible();
    await expect(sheet.getByText('104.93').first()).toBeVisible();
    await expect(sheet.getByText('Total: Bank')).toBeVisible();
    await expect(sheet.getByText('300.08').first()).toBeVisible();
    await expect(sheet.getByText('Cash Real Closing Balance')).toBeVisible();
    await expect(sheet.getByText('Cashier Signature')).toBeVisible();
    // Single copy in the current UI language (English here): no Arabic duplicate sheet.
    await expect(sheet.getByText('ملخص إغلاق الجلسة')).toHaveCount(0);
    await expect(sheet.locator('[dir="rtl"]')).toHaveCount(0);
    await page.screenshot({ path: 'C:/Users/User/AppData/Local/Temp/opencode/shift-close-print.png' });
  });
});
