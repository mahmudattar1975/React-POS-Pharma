import { test as base, expect, type Page } from '@playwright/test';
import { seedBatches, seedItems, seedOffers } from '../src/utils/seedData';

// Every page in this app now sits behind RequireAuth (a persisted cashier session) and DrawerGate
// (an open shift from the separate dotnet-pos API on :5000). That's correct for production, but it
// means a bare page.goto('/') just lands on /login. Tests still want a genuinely fresh browser
// context (fresh seed data/localStorage - see playwright.config.ts), so instead of sharing a
// pre-authenticated context we seed the two things that gate entry, per context:
//   1. the cashier identity in localStorage plus its token in sessionStorage, via addInitScript
//      (runs before the app boots; SEC-11 keeps credentials out of persistent storage);
//   2. dotnet-pos itself, stubbed at the network layer - these specs are about this app's own
//      behaviour, and the real backend needs SQL Server plus a cashier login to exist.
// Any dotnet-pos endpoint a test happens to hit gets a benign empty JSON body; a failed mirror is
// already a no-op by design (see POSPage.tsx's completeSale), so this never hides a real failure.
export const TEST_SESSION = {
  token: 'e2e-token',
  cashierId: 1,
  username: 'cashier',
  fullName: 'E2E Cashier',
  isAdmin: true,
};

const OPEN_SHIFT = {
  id: 1,
  cashierId: TEST_SESSION.cashierId,
  openedAt: '2026-01-01T08:00:00.000Z',
  closedAt: null,
  openingFloat: 500,
  paidIn: 0,
  paidOut: 0,
  closingAmount: null,
  status: 1, // ShiftStatus.Open
  commissionEarned: 0,
  totalSales: 0,
  totalReturns: 0,
};

// The app is seedless since the shared-master migration: items (and, in production, batches)
// arrive from SQL at runtime, not from seedData.ts inside the store. A fresh E2E context still
// needs a deterministic catalogue and stock, so seed the same split persist keys the app hydrates
// from on boot. The /api/items stub below stays empty on purpose: an empty server response leaves
// the local copy untouched (see syncSharedCatalog), so these rows are the only catalogue a test
// sees and a developer's live dotnet_pos data can never leak into a spec.
const E2E_COMPANY_ID = 'cc-co-001';
const E2E_CATALOG = { items: seedItems, batches: seedBatches, offers: seedOffers };

async function seedCashierAndShift(page: Page) {
  await page.addInitScript(({ session, catalog, companyId }) => {
    const { token, ...publicSession } = session;
    sessionStorage.setItem('pharmacy-auth-token', token);
    localStorage.setItem('pharmacy-auth', JSON.stringify({ state: { session: publicSession }, version: 0 }));
    const itemsKey = `pharmacy-catalog:items:${companyId}`;
    // addInitScript runs before EVERY navigation, so seed only a truly fresh context. Re-seeding
    // on each goto would resurrect the seed batches and wipe stock received by the previous step.
    if (localStorage.getItem(itemsKey) === null) {
      localStorage.setItem(itemsKey, JSON.stringify(catalog.items));
      localStorage.setItem(
        `pharmacy-catalog:rest:${companyId}`,
        JSON.stringify({
          state: { batches: catalog.batches, offers: catalog.offers },
          version: 0,
        }),
      );
    }
  }, { session: TEST_SESSION, catalog: E2E_CATALOG, companyId: E2E_COMPANY_ID });

  await page.route('http://localhost:5000/**', (route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
    };
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers });
    }
    if (request.url().includes('/Shift/Current')) {
      return route.fulfill({ status: 200, headers, json: OPEN_SHIFT });
    }
    if (request.url().includes('/Pos/Create')) {
      // Match PosSaleResult: the app zips request items to response items by index, so supply
      // enough placeholder ids for any one sale in these specs rather than an empty array.
      const items = Array.from({ length: 50 }, (_, i) => ({ id: i + 1 }));
      return route.fulfill({ status: 200, headers, json: { id: 1, items } });
    }
    return route.fulfill({ status: 200, headers, json: {} });
  });

  // The app now syncs the shared item master from this SQL mirror on boot. E2E contexts seed their
  // own catalogue from seedData.ts, so a real SQL row must not overwrite a seed item's price/name
  // and make a pricing spec depend on whatever the owner imported locally.
  await page.route('http://localhost:4300/api/items', (route) => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    json: { items: [] },
  }));
  // Same principle for the category master: E2E contexts use the seeded fallback, never whatever
  // categories happen to exist in the developer's live dotnet_pos database.
  await page.route('http://localhost:4300/api/item-categories', (route) => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    json: { categories: [] },
  }));
  // Phase 5.3: the Reports page now asks the SQL mirror for the central branch report. E2E specs run
  // without SQL Server, so serve a deterministic empty report (the local sections under it still
  // show the seeded browser data, which is what those specs assert on).
  await page.route('http://localhost:4300/api/reports/branch-summary**', (route) => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    json: {
      from: '2026-01-01',
      to: '2026-01-31',
      companyId: E2E_COMPANY_ID,
      branchId: null,
      allBranches: true,
      branches: [],
      totals: {
        sales: { documents: 0, gross: 0, vat: 0, discount: 0 },
        returns: { documents: 0, refund: 0 },
        purchases: { documents: 0, net: 0, vat: 0, gross: 0 },
        purchaseReturns: { documents: 0, net: 0, vat: 0, gross: 0 },
        receiving: { events: 0, qty: 0 },
        inventory: { qtyOnHand: 0, stockValue: 0 },
      },
    },
  }));
  // Branch picker inside that report; empty is enough (the "All branches" option always exists).
  await page.route('http://localhost:4300/api/branches', (route) => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    json: { branches: [], source: 'database' },
  }));
  // Phase 5.4: the Inventory > Stock Transfers tab reads the shared ledger. E2E runs without SQL
  // Server, so GET returns an empty page; POST/decision endpoints echo a benign success.
  await page.route('http://localhost:4300/api/stock-transfers**', (route) => {
    const method = route.request().method();
    const headers = { 'access-control-allow-origin': '*' };
    if (method === 'GET') {
      route.fulfill({ status: 200, headers, json: { transfers: [] } });
      return;
    }
    route.fulfill({
      status: 200,
      headers,
      json: {
        ok: true,
        duplicate: false,
        alreadyApproved: false,
        alreadyRejected: false,
        alreadyCancelled: false,
        transfer: { id: 'e2e-transfer', status: 'pending' },
      },
    });
  });
  // Item Master saves now go through the same SQL writer as the Excel import (see
  // ItemMasterPage.save -> importItems), so an E2E context without SQL Server must echo the
  // reviewed row back with a server identity. That is exactly the contract the admin save path
  // adopts locally via importedRecordToItem; echoing the payload keeps every edited field intact.
  await page.route('http://localhost:4300/api/items/import', (route) => {
    const body = route.request().postDataJSON() as { items?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(body?.items) ? body.items : [];
    const items = rows.map((row, index) => ({
      ...row,
      id: (row.preferredId as string | undefined) ?? `e2e-item-${String(row.barcode ?? index)}`,
      itemNo: (row.itemNo as number | undefined) ?? 900_000 + index,
      isActive: row.isActive ?? true,
    }));
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      json: {
        created: items.length,
        updated: 0,
        app: { created: 0, updated: 0 },
        items,
      },
    });
  });
}

// After "Complete Sale" the app may show the post-payment directions step before the receipt. That
// step is optional, so specs that only care about the receipt can skip it. Race the two possible
// outcomes instead of assuming one: whether the step appears depends on the sold item having dosage
// instructions linked in the seed data, which is a data detail these specs should not encode.
export async function dismissDirectionsIfShown(page: Page): Promise<void> {
  const directions = page.getByText('Directions for this sale');
  const invoice = page.getByText(/^Invoice /);
  await expect(directions.or(invoice).first()).toBeVisible();
  if (await directions.isVisible()) {
    await page.getByRole('button', { name: 'Skip' }).click();
  }
  await expect(invoice).toBeVisible();
}

export const test = base.extend({
  // Named `provide` rather than Playwright's conventional `use` so oxlint's react-hooks rule
  // doesn't mistake it for React's use() hook (this is a Playwright fixture, not a component).
  page: async ({ page }, provide) => {
    await seedCashierAndShift(page);
    await provide(page);
  },
});

export { expect };
