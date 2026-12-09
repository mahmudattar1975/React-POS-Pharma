import { test, expect } from './fixtures';

// Phase 6 E2E smoke for the branch replenishment screen. The :4300 API is intercepted at the
// network layer (the fixtures already stub dotnet-pos the same way) so the spec never depends on
// live SQL data: it pins the screen contract — shortage rows render, the "Why?" drawer explains
// the suggested quantity, and no cost/vendor data is ever present in the payload the UI consumes.
const SHORTAGE = {
  generatedAt: '2026-12-09T10:00:00.000Z',
  branch: { id: 'cc-br-001', code: 'RIY', nameEn: 'Riyadh', nameAr: 'الرياض', isHq: true },
  policy: {
    coverDays: 30, safetyMode: 'days', safetyDays: 3, serviceLevel: 0.95, branchLeadTimeDays: 2,
    salesWindowDays: 30, maxCoverDays: 45, nearExpiryDays: 90, minOrderQty: 0,
    orderMultipleOverride: null, autoSuggest: true,
  },
  window: { from: '2026-11-10', to: '2026-12-09', days: 30 },
  totals: { items: 1, units: 300, outOfStock: 0, inSupply: 0 },
  truncated: false,
  items: [
    {
      itemId: 'itm-42', itemRowId: '42', itemCode: 'ITM-042', barcode: '6281000000017',
      nameAr: 'بانادول أدفانس', nameEn: 'Panadol Advance', orderUnit: 'كرتون', packFactor: 25,
      stockQty: 45, expiringQty: 7, sellableQty: 38, qtySold: 300, qtyReturned: 0, netQty: 300,
      avgDaily: 10, coverDays: 3.8, targetQty: 330, suggestedQty: 300, packCount: 12,
      inboundQty: 0, openRequest: null, reorderLevel: 0, maxLevel: null,
      severity: 'soon', reasonCode: 'cover_lt_7', abcClass: 'A', fsnClass: 'F',
      seasonalFactor: 1, isNewItem: false, targetCoverDays: 30,
    },
  ],
};

test.describe('branch replenishment shortages', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('http://localhost:4300/api/replenishment/**', async (route) => {
      const url = new URL(route.request().url());
      const json = (body: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify(body),
        });
      if (url.pathname.endsWith('/shortage')) return json(SHORTAGE);
      if (url.pathname.endsWith('/notifications')) return json({ generatedAt: SHORTAGE.generatedAt, items: [] });
      if (url.pathname.endsWith('/requests')) return json({ requests: [] });
      return json({});
    });
  });

  test('renders the shortage row and explains the suggested quantity', async ({ page }) => {
    await page.goto('/replenishment');

    await expect(page.getByRole('heading', { name: 'Shortages & Request' })).toBeVisible();
    await expect(page.getByText('Panadol Advance')).toBeVisible();
    // Suggested 300 base units shown as 12 packs of 25.
    await expect(page.getByText('12 × كرتون')).toBeVisible();

    await page.getByRole('button', { name: 'Why this quantity?' }).click();
    await expect(page.getByText('Why this quantity?').first()).toBeVisible();
    await expect(page.getByText(/330/)).toBeVisible();
    await expect(page.getByText(/ABC A/)).toBeVisible();

    // The branch must never see commercial data — the drawer carries none.
    await expect(page.getByText(/vendor/i)).toHaveCount(0);
  });

  test('opens the manual request dialog', async ({ page }) => {
    await page.goto('/replenishment');
    await page.getByRole('button', { name: 'Manual Request' }).click();
    await expect(page.getByRole('heading', { name: 'Manual Request' })).toBeVisible();
  });
});
