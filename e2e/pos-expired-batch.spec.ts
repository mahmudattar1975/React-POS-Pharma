import { test, expect, type Page } from './fixtures';
import { tenantStorageKey } from '../src/utils/tenantStorage';

// Patient-safety guard: expired stock must be visible in the batch picker but never selectable,
// and a scan that resolves only to expired lots must say so instead of adding a sale line.
const BARCODE = '9900000000017';
const EXPIRED_BATCH = 'EXP-OLD';
const VALID_BATCH = 'GOOD-LOT';

const item = {
  id: 'itm-expired-e2e',
  barcode: BARCODE,
  nameAr: 'دواء اختبار منتهي',
  nameEn: 'Expired Test Medicine',
  unit: 'Bottle',
  category: 'Antibiotics',
  basePrice: 5,
  vatRate: 0,
  requiresBatchTracking: true,
  reorderLevel: 0,
};

const expiredBatch = {
  id: 'bat-expired-e2e',
  // The E2E till runs unconfigured, so its register is the legacy RIY branch (Phase 2 removed
  // the shared-seed wildcard that used to make demo batches visible on every branch).
  branchId: 'cc-br-001',
  itemId: item.id,
  batchNo: EXPIRED_BATCH,
  expiryDate: '2020-01-01',
  receivedDate: '2019-01-01',
  qtyOnHand: 5,
  purchasePrice: 2,
  purchaseDiscountPercent: 0,
  costPrice: 2,
};

const validBatch = {
  id: 'bat-valid-e2e',
  branchId: 'cc-br-001',
  itemId: item.id,
  batchNo: VALID_BATCH,
  expiryDate: '2030-01-01',
  receivedDate: '2026-01-01',
  qtyOnHand: 5,
  purchasePrice: 2,
  purchaseDiscountPercent: 0,
  costPrice: 2,
};

// Two sellable batches are needed to open the picker; with only one, POS adds it directly.
const secondValidBatch = {
  ...validBatch,
  id: 'bat-valid-2-e2e',
  batchNo: 'GOOD-LOT-2',
  expiryDate: '2031-01-01',
};

async function seedCatalog(page: Page, batches: typeof expiredBatch[]) {
  // The catalogue persists in two slices (see tenantPersistStorage): the large item master in its
  // own key, everything else in `rest`. Writing the older single blob would be ignored as soon as
  // the fixture has written the split keys, so these specs replace the split slices directly.
  const itemsKey = tenantStorageKey('pharmacy-catalog:items');
  const restKey = tenantStorageKey('pharmacy-catalog:rest');
  await page.addInitScript(
    ({ itemsStorageKey, restStorageKey, seededItem, seededBatches }) => {
      localStorage.setItem(itemsStorageKey, JSON.stringify([seededItem]));
      localStorage.setItem(
        restStorageKey,
        JSON.stringify({ state: { batches: seededBatches, offers: [] }, version: 0 }),
      );
    },
    { itemsStorageKey: itemsKey, restStorageKey: restKey, seededItem: item, seededBatches: batches },
  );
}

async function scan(page: Page) {
  const scanInput = page.getByLabel(/Scan barcode/);
  await scanInput.fill(BARCODE);
  await scanInput.press('Enter');
}

test.describe('expired batch POS guard', () => {
  test('refuses an item whose only batch is expired and says why', async ({ page }) => {
    await seedCatalog(page, [expiredBatch]);
    await page.goto('/');

    await scan(page);

    await expect(page.getByText(/has no sellable batches: all stock here is expired/)).toBeVisible();
    await expect(page.getByText('Cart is empty')).toBeVisible();
    await expect(page.getByText(EXPIRED_BATCH)).toHaveCount(0);
  });

  test('blocks checkout when a batch expires while it is already in the basket', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-02T10:00:00Z') });
    // Valid at scan time; the clock moves past it before the cashier takes payment.
    await seedCatalog(page, [{ ...validBatch, expiryDate: '2026-12-03' }]);
    await page.goto('/');

    await scan(page);
    await expect(page.getByText('Expired Test Medicine')).toBeVisible();

    await page.clock.fastForward(2 * 24 * 60 * 60 * 1000);
    await page.getByRole('button', { name: 'Checkout' }).click();

    await expect(page.getByText(/Remove expired batches before checkout/)).toBeVisible();
    await expect(page.getByText('Payment', { exact: true })).toHaveCount(0);
  });

  test('shows the expired row disabled and still allows a valid batch', async ({ page }) => {
    await seedCatalog(page, [expiredBatch, validBatch, secondValidBatch]);
    await page.goto('/');

    await scan(page);

    await expect(page.getByText('Multiple batches available')).toBeVisible();
    await expect(page.getByText('Expired batches cannot be sold.')).toBeVisible();

    const expiredRow = page.getByRole('button', { name: new RegExp(`Batch ${EXPIRED_BATCH}`) });
    await expect(expiredRow).toBeDisabled();

    await page.getByRole('button', { name: new RegExp(`^Batch ${VALID_BATCH} Expires`) }).click();
    await expect(page.getByText('Expired Test Medicine')).toBeVisible();
    await expect(page.getByText(VALID_BATCH)).toBeVisible();
    await expect(page.getByText(EXPIRED_BATCH)).toHaveCount(0);
  });
});
