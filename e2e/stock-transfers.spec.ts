import { test, expect } from './fixtures';

// Phase 5.4 (Governance §14): the inter-branch transfer ledger has its own Inventory tab. E2E has no
// SQL Server, so the fixtures stub the list empty; this spec pins navigation, the empty state and
// that the request dialog opens (the actual stock movement is covered by the server route tests).
test.describe('stock transfers', () => {
  test('opens from the Inventory tab and shows the shared ledger', async ({ page }) => {
    await page.goto('/stock-transfers');

    await expect(page.getByRole('heading', { name: 'Stock Transfers' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Stock Transfers' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('No stock transfers for this filter.')).toBeVisible();

    // Status filter is present.
    await expect(page.getByRole('combobox', { name: 'Status' })).toBeVisible();

    // The request dialog opens from this page.
    await page.getByRole('button', { name: 'Request transfer' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Request Stock Transfer' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit request' })).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
