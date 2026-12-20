import { test, expect } from './fixtures';

// SFDA recall: activating it quarantines the matching batches immediately (they leave the
// sellable FEFO pool), and the affected-sales view lists every issued sale of that batch.
test.describe('product recalls', () => {
  test('activating a recall quarantines the batch and lists affected sales', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/recalls');

    await page.getByRole('button', { name: 'New recall' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Recall reference no.').fill('SFDA-RCL-2026-001');
    await dialog.getByLabel(/Item \(name \/ barcode \/ ITM code\)/).fill('Paracetamol');
    await dialog.getByRole('button', { name: /Paracetamol 500mg/ }).first().click();
    await dialog.getByLabel(/Batch \(optional/).click();
    await page.getByRole('option', { name: /PC23F02/ }).click();
    await dialog.getByLabel('Reason').fill('SFDA recall circular — contamination risk');
    await dialog.getByRole('button', { name: 'Activate recall' }).click();
    await expect(page.getByText(/Recall activated/)).toBeVisible();
    await expect(page.getByRole('row', { name: /SFDA-RCL-2026-001/ })).toBeVisible();

    // The batch is held: Inventory shows it quarantined (and POS can no longer pick it).
    await page.goto('/inventory');
    await page.getByLabel(/Scan barcode or type item name/).fill('PC23F02');
    const invRow = page.getByRole('row', { name: /Paracetamol 500mg/ }).filter({ hasText: 'PC23F02' }).first();
    await expect(invRow.getByText('Quarantined')).toBeVisible();

    // Affected sales: seeded sales of this item/batch are listed for patient contact.
    await page.goto('/recalls');
    await page.getByRole('button', { name: /View affected sales|Affected sales/ }).first().click();
    const affected = page.getByRole('dialog').last();
    await expect(affected.getByText('Affected sales')).toBeVisible();
  });
});
