import { test, expect } from './fixtures';

// Delivery completion flow: customer WhatsApp notify (deep link, staff-confirmed send) and
// COD collection marking after delivery.
const order = (status: string, paymentStatus: string) => ({
  id: 'ord-1', orderNo: 'DLV-000001', companyId: 'cc-co-001', branchId: 'cc-br-001',
  source: 'phone', platformName: null, platformOrderNo: null, platformCommission: null,
  customerName: 'Ahmed Al-Otaibi', customerPhone: '0555000000', customerAddress: 'Riyadh',
  notes: null, status, paymentMode: 'cod', paymentStatus,
  distanceKm: null, subtotalExclVat: 100, vatAmount: 15, deliveryFee: 10, totalInclVat: 125,
  courierId: 'courier-1', saleId: null, wasfatyRefNo: null, requestedBy: 'E2E', requestedAt: '2026-12-20T10:00:00.000Z',
  lineCount: 1, totalQty: 1, lines: [],
});

test('delivery notify + COD flow', async ({ page }) => {
  test.setTimeout(120_000);
  const state = { status: 'out_for_delivery', paymentStatus: 'unpaid' };
  await page.route('**/api/delivery/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: body });
    if (url.pathname.endsWith('/settings') && method === 'GET') {
      return json({ settings: { enabled: true, defaultCourierKind: 'employee', feeMode: 'flat', baseFee: 10, perKmRate: 0, maxFee: null, freeAboveAmount: null, codEnabled: true, prepaidEnabled: true } });
    }
    if (url.pathname.endsWith('/couriers') && method === 'GET') {
      return json({ couriers: [{ id: 'courier-1', companyId: 'cc-co-001', branchId: 'cc-br-001', name: 'Sara Driver', phone: '0555111111', kind: 'employee', vehicle: 'Car', isActive: true }] });
    }
    if (url.pathname.includes('/orders') && method === 'GET') {
      return json({ orders: [order(state.status, state.paymentStatus)] });
    }
    if (url.pathname.includes('/orders/') && method === 'PATCH') {
      const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
      if (typeof body.status === 'string') state.status = body.status;
      if (typeof body.paymentStatus === 'string') state.paymentStatus = body.paymentStatus;
      return json({ ok: true, order: order(state.status, state.paymentStatus) });
    }
    return route.fallback();
  });

  await page.goto('/delivery-orders');
  const row = page.getByRole('row', { name: /DLV-000001/ });
  await expect(row).toBeVisible();

  const wa = row.getByRole('link', { name: /Notify customer on WhatsApp/ });
  await expect(wa).toBeVisible();
  const href = await wa.getAttribute('href');
  console.log(`WA_HREF ${href}`);
  expect(href).toContain('wa.me/966555000000');
  expect(decodeURIComponent(href ?? '')).toContain('DLV-000001');
  expect(decodeURIComponent(href ?? '')).toContain('Sara Driver');

  await row.getByRole('button', { name: 'Mark delivered' }).click();
  await expect(row.getByText('Delivered')).toBeVisible();
  await row.getByRole('button', { name: 'Mark COD paid' }).click();
  await expect(row.getByText('paid')).toBeVisible();
});
