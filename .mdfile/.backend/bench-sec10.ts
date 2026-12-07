import { performance } from 'node:perf_hooks';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = 'F:\\SOURCE\\React\\Pharmacy-App\\server\\src';
const dir = await mkdtemp(join(tmpdir(), 'sec10-bench-'));
process.env.SECURITY_AUDIT_FILE = join(dir, 'security-audit.jsonl');

const { securityAudit, audited } = await import(pathToFileURL(`${root}\\audit.ts`).href);
const { confirmationMatches } = await import(pathToFileURL(`${root}\\auth\\confirmation.ts`).href);

const req = {
  body: { confirmation: 'ENABLE LIVE' },
  auth: { cashierId: 1, username: 'bench', fullName: 'Bench User', roles: [], isAdmin: true, claims: {} },
} as any;

async function bench(name: string, fn: () => Promise<void>, iterations = 2000): Promise<void> {
  for (let i = 0; i < 200; i++) await fn();
  const start = performance.now();
  for (let i = 0; i < iterations; i++) await fn();
  const total = performance.now() - start;
  console.log(`${name}: ${total.toFixed(2)} ms / ${iterations} = ${(total / iterations).toFixed(4)} ms per action`);
}

await bench('securityAudit append', () => securityAudit(req, 'bench.append', 'attempt', { environment: 'test' }));
await bench('audited wrapper (attempt + success)', () =>
  audited(req, 'bench.wrapper', { environment: 'test' }, async () => undefined).then(() => undefined));
await bench('confirmationMatches (correct phrase)', () =>
  confirmationMatches(req, 'ENABLE LIVE', 'bench.confirm').then(() => undefined));
await bench('confirmationMatches (denied + audit)', () =>
  confirmationMatches(req, 'WRONG', 'bench.confirm').then(() => undefined));

await rm(dir, { recursive: true, force: true });
