import { test, expect } from './fixtures';

// Pharmacovigilance: record an ADR at the counter (suspected drug + batch + reaction +
// severity) and see it in the register with the reporter stamped.
test.describe('pharmacovigilance (ADR)', () => {
  test('records a report with suspected drug and shows it in the register', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/pharmacovigilance');

    await page.getByRole('button', { name: 'New ADR report' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Patient name (optional)').fill('Ahmed Al-Otaibi');
    await dialog.getByLabel(/Suspected drug/).fill('Amoxicillin');
    await dialog.getByRole('button', { name: /Amoxicillin Syrup/ }).first().click();
    await dialog.getByLabel(/Batch \(optional\)/).click();
    await page.getByRole('option', { name: /AX24C09/ }).click();
    await dialog.getByLabel(/Reaction \(as reported\)/).fill('Rash and itching on both arms');
    await dialog.getByLabel('Severity').click();
    await page.getByRole('option', { name: 'Severe' }).click();
    await dialog.getByRole('button', { name: 'Save report' }).click();

    await expect(page.getByText(/ADR report recorded/)).toBeVisible();
    const row = page.getByRole('row', { name: /Rash and itching/ });
    await expect(row).toBeVisible();
    await expect(row.getByText('Severe')).toBeVisible();
    await expect(row.getByText('AX24C09')).toBeVisible();
    await expect(page.getByText('1 serious')).toBeVisible();
  });
});
