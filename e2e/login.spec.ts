import { test, expect } from './fixtures';

// Login redesign smoke: the split-screen page renders, password visibility toggles, and a real
// form submit against a stubbed Account/Login lands on the workspace (auth logic unchanged).
test.describe('cashier login page', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('http://localhost:5000/Account/Login', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          token: 'e2e-jwt-token',
          cashierId: 1,
          username: 'cashier',
          fullName: 'E2E Cashier',
          isAdmin: true,
        }),
      });
    });
  });

  test('renders the split-screen login with brand and tagline', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Al-Shifa Pharmacy' }).first()).toBeVisible();
    await expect(page.getByText('Your Health, Our Priority')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
    await expect(page.getByLabel('Username', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
  });

  test('show password toggles visibility without submitting', async ({ page }) => {
    await page.goto('/login');
    const password = page.getByLabel('Password', { exact: true });
    await password.fill('secret-123');
    await expect(password).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(password).toHaveAttribute('type', 'password');
  });

  test('submitting valid credentials signs in and lands on the workspace', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Username', { exact: true }).fill('cashier');
    await page.getByLabel('Password', { exact: true }).fill('secret-123');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).not.toHaveURL(/\/login$/);
  });
});
