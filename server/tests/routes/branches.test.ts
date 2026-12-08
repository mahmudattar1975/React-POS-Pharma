// Phase 4.4 (Governance §14): the branch master is security-relevant configuration.
// - A cashier needs codes/names to run the till, but not VAT/CR/phone.
// - Changing a branch code is only safe while nothing references the branch; after Phase 3 that
//   includes purchase mirrors and inventory, not just sales/returns.
// - Create/update/denial must be audited with field NAMES only, never the VAT/CR/phone values.
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { branch, counts } = vi.hoisted(() => ({
  branch: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  counts: {
    sale: vi.fn(),
    returnRecord: vi.fn(),
    purchaseInvoiceMirror: vi.fn(),
    batch: vi.fn(),
    receivingBackupEvent: vi.fn(),
    documentCounter: vi.fn(),
  },
}));

vi.mock('../../src/db/prisma.js', () => ({
  prisma: {
    branch,
    sale: { count: counts.sale },
    returnRecord: { count: counts.returnRecord },
    purchaseInvoiceMirror: { count: counts.purchaseInvoiceMirror },
    batch: { count: counts.batch },
    receivingBackupEvent: { count: counts.receivingBackupEvent },
    documentCounter: { count: counts.documentCounter },
  },
}));

// Keep the offline cache out of the repo during the run; this test is about the HTTP contract.
vi.mock('../../src/branchesCache.js', () => ({
  fallbackBranches: () => [],
  loadBranchesCache: () => null,
  saveBranchesCache: () => true,
}));

const { branchesRouter } = await import('../../src/routes/branches.js');
const { contextRouter } = await import('../../src/routes/context.js');

const TENANT = { companyId: 'cc-co-001', branchId: 'cc-br-001' };

const SECRET_PHONE = '0550000000';
const SECRET_VAT = '300000000000003';
const SECRET_CR = '1010101010';
const NEW_SECRET_VAT = '300000000000113';
const NEW_SECRET_PHONE = '0551111111';

const FULL_BRANCH = {
  id: 'cc-br-001',
  companyId: TENANT.companyId,
  code: 'BR001',
  nameEn: 'Main Branch',
  nameAr: 'الفرع الرئيسي',
  address: 'Riyadh',
  phone: SECRET_PHONE,
  vatNumber: SECRET_VAT,
  crNumber: SECRET_CR,
  glnNo: '6286479000015',
  costCenterId: 'CC-1',
  isActive: true,
};

let dir = '';
let auditFile = '';
let server: Server;
let base = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'branch-route-'));
  auditFile = join(dir, 'security-audit.jsonl');
  process.env.SECURITY_AUDIT_FILE = auditFile;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = String(req.headers['x-role'] ?? 'cashier');
    req.tenant = TENANT;
    req.auth = role === 'admin'
      ? { cashierId: 1, username: 'admin', fullName: 'Test Admin', isAdmin: true, roles: ['admin'] }
      : { cashierId: 2, username: 'cashier', fullName: 'Test Cashier', isAdmin: false, roles: ['cashier'] };
    next();
  });
  app.use('/api/branches', branchesRouter);
  app.use('/api/context', contextRouter);

  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  delete process.env.SECURITY_AUDIT_FILE;
  await rm(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  vi.clearAllMocks();
  await writeFile(auditFile, '', 'utf8');
  branch.findMany.mockResolvedValue([{ ...FULL_BRANCH }]);
  branch.findFirst.mockResolvedValue(null);
  branch.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...data }));
  branch.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...FULL_BRANCH, ...data }));
  for (const model of Object.values(counts)) model.mockResolvedValue(0);
});

async function call(method: string, path: string, role: 'admin' | 'cashier', body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-role': role },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) as any };
}

async function audits(): Promise<Array<Record<string, any>>> {
  const text = await readFile(auditFile, 'utf8');
  return text.trim() ? text.trim().split('\n').map((line) => JSON.parse(line)) : [];
}

describe('branch read redaction', () => {
  it('hides VAT/CR/phone from a cashier on /api/branches and /api/context', async () => {
    const list = await call('GET', '/api/branches', 'cashier');
    expect(list.status).toBe(200);
    expect(list.body.branches[0]).toMatchObject({
      id: FULL_BRANCH.id,
      code: FULL_BRANCH.code,
      glnNo: FULL_BRANCH.glnNo,
      isActive: true,
    });
    expect(list.body.branches[0]).not.toHaveProperty('vatNumber');
    expect(list.body.branches[0]).not.toHaveProperty('crNumber');
    expect(list.body.branches[0]).not.toHaveProperty('phone');
    expect(JSON.stringify(list.body)).not.toContain(SECRET_VAT);
    expect(JSON.stringify(list.body)).not.toContain(SECRET_CR);
    expect(JSON.stringify(list.body)).not.toContain(SECRET_PHONE);

    const context = await call('GET', '/api/context', 'cashier');
    expect(context.status).toBe(200);
    for (const row of [context.body.branch, context.body.branches[0]]) {
      expect(row).not.toHaveProperty('vatNumber');
      expect(row).not.toHaveProperty('crNumber');
      expect(row).not.toHaveProperty('phone');
    }
    expect(JSON.stringify(context.body)).not.toContain(SECRET_VAT);
    expect(JSON.stringify(context.body)).not.toContain(SECRET_PHONE);
  });

  it('keeps the registration fields for an admin', async () => {
    const list = await call('GET', '/api/branches', 'admin');
    expect(list.body.branches[0]).toMatchObject({
      vatNumber: SECRET_VAT,
      crNumber: SECRET_CR,
      phone: SECRET_PHONE,
    });

    const context = await call('GET', '/api/context', 'admin');
    expect(context.body.branch).toMatchObject({ vatNumber: SECRET_VAT, crNumber: SECRET_CR });
  });
});

describe('branch code change guard', () => {
  it('rejects a code change when only a purchase mirror references the branch', async () => {
    branch.findFirst.mockResolvedValue({ ...FULL_BRANCH });
    counts.purchaseInvoiceMirror.mockResolvedValue(1);

    const res = await call('PATCH', '/api/branches/cc-br-001', 'admin', {
      code: 'BR002',
      nameEn: FULL_BRANCH.nameEn,
      nameAr: FULL_BRANCH.nameAr,
    });

    expect(res.status).toBe(409);
    expect(branch.update).not.toHaveBeenCalled();
    expect(counts.purchaseInvoiceMirror).toHaveBeenCalledWith({
      where: { companyId: TENANT.companyId, branchId: FULL_BRANCH.id },
    });
    const records = await audits();
    expect(records).toEqual([expect.objectContaining({
      action: 'branch.update',
      outcome: 'denied',
      detail: expect.objectContaining({ reason: 'code_in_use', usage: 1 }),
    })]);
  });

  it('rejects a code change when a reserved document block exists', async () => {
    branch.findFirst.mockResolvedValue({ ...FULL_BRANCH });
    counts.documentCounter.mockResolvedValue(1);

    const res = await call('PATCH', '/api/branches/cc-br-001', 'admin', {
      code: 'BR002',
      nameEn: FULL_BRANCH.nameEn,
      nameAr: FULL_BRANCH.nameAr,
    });

    expect(res.status).toBe(409);
    expect(branch.update).not.toHaveBeenCalled();
  });

  it('allows a non-code edit even when documents exist', async () => {
    branch.findFirst.mockResolvedValue({ ...FULL_BRANCH });

    const res = await call('PATCH', '/api/branches/cc-br-001', 'admin', {
      code: FULL_BRANCH.code,
      nameEn: 'Main Branch 2',
      nameAr: FULL_BRANCH.nameAr,
      address: FULL_BRANCH.address,
      costCenterId: FULL_BRANCH.costCenterId,
      isActive: true,
      vatNumber: NEW_SECRET_VAT,
      phone: NEW_SECRET_PHONE,
    });

    expect(res.status).toBe(200);
    // The code is unchanged, so no document counts are needed at all.
    expect(counts.sale).not.toHaveBeenCalled();
    expect(counts.purchaseInvoiceMirror).not.toHaveBeenCalled();

    const raw = await readFile(auditFile, 'utf8');
    expect(raw).not.toContain(NEW_SECRET_VAT);
    expect(raw).not.toContain(NEW_SECRET_PHONE);
    const [record] = await audits();
    expect(record).toMatchObject({ action: 'branch.update', outcome: 'success' });
    expect(record.detail.changed).toContain('nameEn');
    expect(record.detail.changed).toContain('vatNumber');
    expect(record.detail.changed).toContain('phone');
  });
});

describe('branch create audit', () => {
  const createBody = {
    code: 'BR009',
    nameEn: 'New Branch',
    nameAr: 'فرع جديد',
    phone: SECRET_PHONE,
    vatNumber: SECRET_VAT,
    crNumber: SECRET_CR,
  };

  it('audits a successful create without writing registration values', async () => {
    const res = await call('POST', '/api/branches', 'admin', createBody);
    expect(res.status).toBe(201);

    const raw = await readFile(auditFile, 'utf8');
    expect(raw).not.toContain(SECRET_VAT);
    expect(raw).not.toContain(SECRET_CR);
    expect(raw).not.toContain(SECRET_PHONE);
    const [record] = await audits();
    expect(record).toMatchObject({
      action: 'branch.create',
      outcome: 'success',
      detail: expect.objectContaining({ code: 'BR009' }),
    });
  });

  it('audits a duplicate create denial', async () => {
    branch.findFirst.mockResolvedValue({ id: 'cc-br-001', code: 'BR001' });

    const res = await call('POST', '/api/branches', 'admin', createBody);
    expect(res.status).toBe(409);
    expect(branch.create).not.toHaveBeenCalled();
    const records = await audits();
    expect(records).toEqual([expect.objectContaining({
      action: 'branch.create',
      outcome: 'denied',
      detail: expect.objectContaining({ reason: 'duplicate_id_or_code', code: 'BR009' }),
    })]);
  });
});
