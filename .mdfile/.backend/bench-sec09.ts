import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const root = 'F:\\\\SOURCE\\\\React\\\\Pharmacy-App\\\\server\\\\src';
const { readSecretJson, writeSecretJson } = await import(pathToFileURL(`${root}\\\\store\\\\secretFile.ts`).href);
const dir = await mkdtemp(join(tmpdir(), 'sec09-bench-'));
const originalKey = process.env.SECURE_STORE_KEY;
const originalEnv = process.env.NODE_ENV;
const value = {
  environment: 'sandbox',
  mode: 'live',
  icv: 12345,
  lastInvoiceHash: 'base64-chain-hash',
  production: {
    requestId: 'req-1',
    binarySecurityToken: 'token',
    secret: 'csid-secret',
    certificatePem: 'certificate',
    privateKeyPem: 'private-key',
    issuedAt: new Date(0).toISOString(),
  },
};

async function bench(name: string, fn: () => Promise<void>, iterations = 2000): Promise<void> {
  for (let i = 0; i < 200; i++) await fn();
  const start = performance.now();
  for (let i = 0; i < iterations; i++) await fn();
  const total = performance.now() - start;
  console.log(`${name}: ${total.toFixed(2)} ms / ${iterations} = ${(total / iterations).toFixed(4)} ms per operation`);
}

process.env.NODE_ENV = 'test';
delete process.env.SECURE_STORE_KEY;
const plaintextFile = join(dir, 'plaintext.json');
await bench('plaintext write (dev fallback)', () => writeSecretJson(plaintextFile, value));
await bench('plaintext read (dev fallback)', () => readSecretJson(plaintextFile).then(() => undefined));

process.env.SECURE_STORE_KEY = randomBytes(32).toString('base64');
const encryptedFile = join(dir, 'encrypted.json');
await bench('AES-256-GCM write', () => writeSecretJson(encryptedFile, value));
await bench('AES-256-GCM read', () => readSecretJson(encryptedFile).then(() => undefined));
await bench('AES-256-GCM round trip', async () => {
  await writeSecretJson(encryptedFile, value);
  await readSecretJson(encryptedFile);
});

if (originalKey === undefined) delete process.env.SECURE_STORE_KEY;
else process.env.SECURE_STORE_KEY = originalKey;
if (originalEnv === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = originalEnv;
await rm(dir, { recursive: true, force: true });
