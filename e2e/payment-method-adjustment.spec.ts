import { test, expect } from './fixtures';

// Head Office Payment Method Adjustment: the screen talks to the dotnet-pos API
// (localhost:5000), which the shared fixture stubs with benign {} bodies. These specs
// override that stub for the adjustment endpoints only, with a small stateful fake: a
// cash payment leg that can be adjusted to Card/Mada, after which search/details/history
// all reflect the correction. The real permission enforcement lives in .NET (covered by
// the dotnet-pos xUnit suite); here we verify the screen renders its 403 honestly.

const HEADERS = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };

function cashRow() {
  return {
    paymentId: 501, invoiceId: 9001, invoiceNo: 'SIM-000501', branchId: 'RIY',
    cashierId: 3, cashierName: 'Sara Cashier', invoiceAmount: 115, paidAmount: 115,
    method: 1, methodName: 'Cash', cardNetwork: null,
    paymentDate: '2026-12-13T10:30:00', paymentStatus: 1, shiftId: 44, shiftClosed: false,
  };
}

test.describe('payment method adjustment', () => {
  test('adjusts a cash payment to card/mada with a reason and shows the history', async ({ page }) => {
    let adjusted = false;
    let adjustBody: Record<string, unknown> | null = null;

    await page.route('http://localhost:5000/PaymentMethodAdjustment/**', async (route) => {
      const url = route.request().url();
      const current = adjusted
        ? { ...cashRow(), method: 2, methodName: 'Card', cardNetwork: 'mada' }
        : cashRow();
      if (route.request().method() === 'POST' && url.includes('/Adjust')) {
        adjustBody = route.request().postDataJSON() as Record<string, unknown>;
        adjusted = true;
        await route.fulfill({
          status: 200, headers: HEADERS,
          json: {
            adjustmentId: 1, paymentId: 501, invoiceId: 9001,
            oldPaymentMethod: 1, oldCardNetwork: null, newPaymentMethod: 2, newCardNetwork: 'mada',
            paymentAmount: 115, adjustmentReason: adjustBody.reason,
            adjustedById: 9, adjustedByName: 'Head Accountant', adjustedAt: '2026-12-13T12:00:00Z',
            originalShiftId: 44, shiftClosed: false, duplicate: false,
          },
        });
        return;
      }
      if (url.includes('/History/')) {
        await route.fulfill({
          status: 200, headers: HEADERS,
          json: adjusted ? [{
            adjustmentId: 1, paymentId: 501, invoiceId: 9001,
            oldPaymentMethod: 1, oldCardNetwork: null, newPaymentMethod: 2, newCardNetwork: 'mada',
            paymentAmount: 115, adjustmentReason: 'Recorded cash, actually card at terminal',
            adjustedById: 9, adjustedByName: 'Head Accountant', adjustedAt: '2026-12-13T12:00:00Z',
            originalShiftId: 44, shiftClosed: false, duplicate: false,
          }] : [],
        });
        return;
      }
      // Search and Details both serve the current row shape.
      await route.fulfill({
        status: 200, headers: HEADERS,
        json: url.includes('/Details/') ? current : [current],
      });
    });

    await page.goto('/payment-adjustments');
    await expect(page.getByRole('heading', { name: 'Payment Method Adjustment' })).toBeVisible();
    const resultRow = page.getByRole('row', { name: /SIM-000501/ });
    await expect(resultRow).toBeVisible();
    await expect(resultRow.getByText('Cash', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Adjust' }).click();
    const dialog = page.getByRole('dialog').first();
    await expect(dialog.getByText('Original Payment', { exact: true })).toBeVisible();
    await expect(dialog.getByText('115')).not.toHaveCount(0);

    await dialog.getByLabel('New Payment Method').click();
    await page.getByRole('option', { name: 'Card', exact: true }).click();
    await dialog.getByLabel('Card Network').click();
    await page.getByRole('option', { name: 'Mada' }).click();
    await dialog.getByLabel('Adjustment Reason').fill('Recorded cash, actually card at terminal');

    await dialog.getByRole('button', { name: 'Adjust Payment' }).click();
    const confirm = page.getByRole('dialog').last();
    await expect(confirm.getByText('Confirm Payment Method Adjustment')).toBeVisible();
    await confirm.getByRole('button', { name: 'Confirm Adjustment' }).click();

    expect(adjustBody).toMatchObject({
      paymentId: 501, newMethod: 2, newCardNetwork: 'mada',
      reason: 'Recorded cash, actually card at terminal',
    });
    expect(typeof adjustBody?.idempotencyKey).toBe('string');

    await expect(page.getByText(/adjusted from Cash to Card/)).toBeVisible();
    await expect(page.getByRole('row', { name: /SIM-000501/ }).getByText('Card (Mada)')).toBeVisible();

    // Reopening shows the immutable history entry.
    await page.getByRole('button', { name: 'Adjust' }).click();
    const reopened = page.getByRole('dialog').first();
    await expect(reopened.getByText(/Recorded cash, actually card at terminal/)).toBeVisible();
    await expect(reopened.getByText('Head Accountant')).toBeVisible();
  });

  test('shows the server refusal when the user lacks the adjustment permission', async ({ page }) => {
    await page.route('http://localhost:5000/PaymentMethodAdjustment/**', async (route) => {
      await route.fulfill({
        status: 403, headers: HEADERS,
        json: { message: 'Missing permission: pos.payment.adjust.' },
      });
    });

    await page.goto('/payment-adjustments');
    await expect(page.getByRole('heading', { name: 'Payment Method Adjustment' })).toBeVisible();
    await expect(page.getByText('Missing permission: pos.payment.adjust.')).toBeVisible();
    // The fixture session carries no permissions, so the nav entry stays hidden.
    await expect(page.getByRole('link', { name: 'Payment Method Adjustment' })).toHaveCount(0);
  });
});
