import 'dotenv/config';
import { request as httpRequest } from 'node:http';
import { prisma } from './src/db/prisma.js';

type Json = Record<string, any>;
function call(port: number, method: string, path: string, token: string | null, body?: unknown): Promise<{ status: number; json: Json }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = httpRequest({
      host: '127.0.0.1', port, path, method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json', Connection: 'close',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c as Buffer));
      res.on('end', () => {
        try { resolve({ status: res.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }); }
        catch { resolve({ status: res.statusCode ?? 0, json: {} }); }
      });
    });
    req.on('error', reject);
    req.end(data || undefined);
  });
}

const out: Record<string, unknown> = {};
const createdIds: number[] = [];
let brandId: number | null = null;
try {
  const adminLogin = await call(5000, 'POST', '/Account/Login', null, { username: 'admin', password: 'Admin@12345' });
  const adminToken = String(adminLogin.json.token ?? '');
  const rolesRes = await call(5000, 'GET', '/Roles', adminToken);
  const roles = rolesRes.json as unknown as Array<{ id: number; code: string }>;
  const cashierRole = Array.isArray(roles) ? roles.find((r) => r.code === 'CASHIER') : undefined;
  const inventoryRole = Array.isArray(roles) ? roles.find((r) => r.code === 'INVENTORY_MANAGER') : undefined;
  out.rolesStatus = rolesRes.status;

  const cashierUser = await call(5000, 'POST', '/Cashier/Create', adminToken, {
    username: 'p4-cashier', password: 'Smoke@12345', fullName: 'P4 Cashier',
    defaultBranchId: 'cc-br-001', branchIds: ['cc-br-001'], roleIds: cashierRole ? [cashierRole.id] : [],
  });
  const cashierId = (cashierUser.json as { id?: number }).id ?? null;
  if (cashierId) createdIds.push(cashierId);
  out.cashierUserCreated = { status: cashierUser.status, id: cashierId };

  const invUser = await call(5000, 'POST', '/Cashier/Create', adminToken, {
    username: 'p4-inventory', password: 'Smoke@12345', fullName: 'P4 Inventory',
    defaultBranchId: 'cc-br-001', branchIds: ['cc-br-001'], roleIds: inventoryRole ? [inventoryRole.id] : [],
  });
  const invId = (invUser.json as { id?: number }).id ?? null;
  if (invId) createdIds.push(invId);
  out.inventoryUserCreated = { status: invUser.status, id: invId };

  const cashierLogin = await call(5000, 'POST', '/Account/Login', null, { username: 'p4-cashier', password: 'Smoke@12345', branchId: 'cc-br-001' });
  const cashierToken = String(cashierLogin.json.token ?? '');
  const invLogin = await call(5000, 'POST', '/Account/Login', null, { username: 'p4-inventory', password: 'Smoke@12345', branchId: 'cc-br-001' });
  const invToken = String(invLogin.json.token ?? '');

  const deniedSettings = await call(4300, 'PUT', '/api/delivery/settings', cashierToken, { enabled: true });
  out.cashierDeniedSettings = { status: deniedSettings.status, required: deniedSettings.json.required };
  const deniedBrand = await call(4300, 'POST', '/api/brands', cashierToken, { nameEn: 'Smoke Brand', nameAr: 'ماركة اختبار' });
  out.cashierDeniedBrand = { status: deniedBrand.status, required: deniedBrand.json.required };

  const allowedBrand = await call(4300, 'POST', '/api/brands', invToken, { nameEn: 'Smoke Brand', nameAr: 'ماركة اختبار' });
  brandId = (allowedBrand.json.brand as { brandId?: number } | undefined)?.brandId ?? null;
  out.inventoryCreatedBrand = { status: allowedBrand.status, brandId, brandCode: (allowedBrand.json.brand as { brandCode?: string } | undefined)?.brandCode };

  const hwGet = await call(5000, 'GET', '/Hardware/Settings', adminToken);
  const deniedHw = await call(5000, 'PUT', '/Hardware/Settings', cashierToken, hwGet.json);
  out.cashierDeniedHardware = { status: deniedHw.status, message: deniedHw.json.message };
  const allowedHw = await call(5000, 'PUT', '/Hardware/Settings', adminToken, hwGet.json);
  out.adminHardwarePut = { status: allowedHw.status };

  const okSettings = await call(4300, 'PUT', '/api/delivery/settings', adminToken, {
    enabled: true, defaultCourierKind: 'employee', feeMode: 'flat', baseFee: 25, perKmRate: 0,
    maxFee: null, freeAboveAmount: null, codEnabled: true, prepaidEnabled: false,
  });
  out.adminSettingsPutNoBypass = { status: okSettings.status };
} finally {
  if (brandId) {
    await prisma.$executeRaw`DELETE FROM dbo.BrandMaster WHERE BrandID = ${brandId}`;
    out.brandCleaned = true;
  }
  for (const id of createdIds) {
    await prisma.$executeRaw`DELETE FROM dbo.cashier WHERE Id = ${id}`;
  }
  if (createdIds.length) out.usersCleaned = createdIds.length;
  const adminLogin2 = await call(5000, 'POST', '/Account/Login', null, { username: 'admin', password: 'Admin@12345' });
  const adminToken2 = String(adminLogin2.json.token ?? '');
  if (adminToken2) {
    await call(4300, 'PUT', '/api/delivery/settings', adminToken2, {
      enabled: false, defaultCourierKind: 'employee', feeMode: 'flat', baseFee: 0, perKmRate: 0,
      maxFee: null, freeAboveAmount: null, codEnabled: true, prepaidEnabled: false,
    });
    out.settingsRestoredDisabled = true;
  }
}
console.log(JSON.stringify(out, null, 2));
await prisma.$disconnect();
