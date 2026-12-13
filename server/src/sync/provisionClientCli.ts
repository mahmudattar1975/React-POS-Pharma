// POS Sync Phase 4: provision/rotate a branch machine credential (SyncClients).
//
//   npm run sync:client:create -- --branch=cc-br-002
//   npm run sync:client:create -- --branch=cc-br-002 --client-id=br002-sync-1 --rotate
//
// Prints the plaintext secret ONCE (store it in the branch deployment's .env as
// SYNC_CLIENT_SECRET); only its SHA-256 hash is kept in the database.
import 'dotenv/config';
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../db/prisma.js';

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((v) => v.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

async function main(): Promise<void> {
  const branchId = arg('branch');
  const companyId = arg('company') ?? 'cc-co-001';
  if (!branchId) throw new Error('--branch=<branchId> is required (e.g. --branch=cc-br-002)');
  const rotate = process.argv.includes('--rotate');
  const clientId = arg('client-id') ?? `sync-${branchId}`;

  const branch = await prisma.branch.findFirst({
    where: { id: branchId, companyId },
    select: { id: true, companyId: true },
  });
  if (!branch) throw new Error(`branch ${branchId} not found for company ${companyId}`);

  const existing = await prisma.syncClient.findFirst({ where: { clientId }, select: { clientId: true } });
  if (existing && !rotate) {
    throw new Error(`client ${clientId} already exists - pass --rotate to replace its secret`);
  }

  const secret = randomBytes(32).toString('base64url');
  const secretHash = createHash('sha256').update(secret, 'utf8').digest('hex');
  if (existing) {
    await prisma.syncClient.update({
      where: { clientId },
      data: { secretHash, isActive: true, lastUsedAt: null },
    });
  } else {
    await prisma.syncClient.create({
      data: { clientId, secretHash, branchId, companyId },
    });
  }
  console.log(`sync client ready: clientId=${clientId} branch=${branchId} company=${companyId}`);
  console.log(`SYNC_CLIENT_SECRET=${secret}`);
  console.log('Store the secret in the branch deployment .env now - it will not be shown again.');
}

main()
  .catch((err) => {
    console.error(`[sync:client:create] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
