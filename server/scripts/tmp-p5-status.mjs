import 'dotenv/config';
import { SignJWT } from 'jose';
const secret = new TextEncoder().encode(process.env.AUTH_JWT_SECRET);
const claim = process.env.AUTH_JWT_CASHIER_ID_CLAIM || 'cashierId';
const mk = (extra) => new SignJWT({ [claim]: 1, username: 'admin', roles: ['admin'], isAdmin: true, companyId: 'cc-co-001', branchId: 'cc-br-001', ...extra })
  .setProtectedHeader({ alg: 'HS256' }).setIssuer(process.env.AUTH_JWT_ISSUER).setAudience(process.env.AUTH_JWT_AUDIENCE)
  .setIssuedAt().setExpirationTime('5m').sign(secret);
const token = await mk({});
for (const path of ['/api/sync/status', '/api/sync/branches']) {
  const res = await fetch(`http://127.0.0.1:4300${path}`, { headers: { authorization: `Bearer ${token}` } });
  console.log(path, res.status, (await res.text()).slice(0, 300));
}
const noAuth = await fetch('http://127.0.0.1:4300/api/sync/status');
console.log('status without auth (expect 401):', noAuth.status);
