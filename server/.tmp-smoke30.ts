import 'dotenv/config';
import { request as httpRequest } from 'node:http';
import { SignJWT } from 'jose';
import { prisma } from './src/db/prisma.js';

const { loadAuthConfig } = await import('./src/auth/config.js');
const { terminalBranch } = await import('./src/branch.js');
const cfg = await loadAuthConfig(process.env);
const longName = 'audit-smoke-user-with-long-name-1234567890';
const token = await new SignJWT({
  [cfg.cashierIdClaim]: 1, [cfg.usernameClaims[0]]: longName, [cfg.adminClaim]: true,
  [cfg.companyIdClaims[0]]: cfg.tenantCompanyId, [cfg.branchIdClaims[0]]: terminalBranch.id,
}).setProtectedHeader({ alg: cfg.algorithm }).setIssuer(cfg.issuer).setAudience(cfg.audience).setIssuedAt().setExpirationTime('10m').sign(cfg.key);

function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = httpRequest({
      host: '127.0.0.1', port: 4300, path, method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Connection: 'close', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) },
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

const created = await call('POST', '/api/delivery/couriers', { name: 'Truncation Smoke', phone: '0503333333', kind: 'external', vehicle: null });
const courier = created.json.courier as { id?: string };
let afterCreate: unknown = null;
let afterPatch: unknown = null;
if (courier?.id) {
  afterCreate = (await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT CreatedBy, UpdatedBy, CreatedById, UpdatedById, LEN(CreatedBy) AS len FROM dbo.couriers WHERE id = ${courier.id}`)[0];
  await call('PATCH', `/api/delivery/couriers/${courier.id}`, { vehicle: 'Bike' });
  afterPatch = (await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT CreatedBy, UpdatedBy, CreatedById, UpdatedById, LEN(UpdatedBy) AS len FROM dbo.couriers WHERE id = ${courier.id}`)[0];
  await prisma.$executeRaw`DELETE FROM dbo.couriers WHERE id = ${courier.id}`;
}
console.log(JSON.stringify({ tokenNameLen: longName.length, createStatus: created.status, afterCreate, afterPatch, cleaned: true }, null, 2));
await prisma.$disconnect();
