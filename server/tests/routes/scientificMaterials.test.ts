// Scientific Materials master HTTP contract: search, server-generated SCI codes,
// duplicate-English-name rejection (409), code immutability on edit, and the
// material -> items alternatives lookup. Prisma is mocked in-memory; auth is stubbed
// to allow (permission enforcement itself is covered by the RBAC middleware tests).
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  materialId: number; materialCode: string; nameEn: string; nameAr: string;
  description: string | null; isActive: boolean;
}

const state = vi.hoisted(() => ({
  rows: [] as Row[],
  nextId: 1,
  links: [] as unknown[],
}));

function matchesWhere(row: Row, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  if (where.isActive !== undefined && row.isActive !== where.isActive) return false;
  const or = where.OR as Array<Record<string, { startsWith?: string; contains?: string; equals?: string }>> | undefined;
  if (or) {
    const hit = or.some((cond) => Object.entries(cond).some(([field, ops]) => {
      const value = String(row[field as keyof Row] ?? '').toLowerCase();
      if (ops.startsWith) return value.startsWith(ops.startsWith.toLowerCase());
      if (ops.contains) return value.includes(ops.contains.toLowerCase());
      if (ops.equals) return value === ops.equals.toLowerCase();
      return false;
    }));
    if (!hit) return false;
  }
  const eq = where.nameEn as { equals?: string } | undefined;
  if (eq?.equals && row.nameEn.toLowerCase() !== eq.equals.toLowerCase()) return false;
  const notId = (where.materialId as { not?: number } | undefined)?.not;
  if (notId !== undefined && row.materialId === notId) return false;
  return true;
}

vi.mock('../../src/db/prisma.js', () => ({
  prisma: {
    scientificMaterial: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        state.rows.filter((r) => matchesWhere(r, where))),
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) =>
        state.rows.find((r) => matchesWhere(r, where)) ?? null),
      findUnique: vi.fn(async ({ where }: { where: { materialId: number } }) =>
        state.rows.find((r) => r.materialId === where.materialId) ?? null),
      create: vi.fn(async ({ data }: { data: Omit<Row, 'materialId'> }) => {
        const row = { materialId: state.nextId++, ...data };
        state.rows.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { materialId: number }; data: Partial<Row> }) => {
        const row = state.rows.find((r) => r.materialId === where.materialId)!;
        Object.assign(row, data);
        return row;
      }),
      count: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        state.rows.filter((r) => matchesWhere(r, where)).length),
    },
    itemScientificMaterial: {
      findMany: vi.fn(async () => state.links),
    },
  },
}));

vi.mock('../../src/auth/middleware.js', () => ({
  requirePermission: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const { scientificMaterialsRouter } = await import('../../src/routes/scientificMaterials.js');

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/scientific-materials', scientificMaterialsRouter);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/scientific-materials`;
});

afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });

beforeEach(() => {
  state.rows = [
    { materialId: 1, materialCode: 'SCI-0001', nameEn: 'Paracetamol', nameAr: 'باراسيتامول', description: null, isActive: true },
    { materialId: 2, materialCode: 'SCI-0002', nameEn: 'Amoxicillin', nameAr: 'أموكسيسيلين', description: 'Antibiotic', isActive: false },
  ];
  state.nextId = 3;
  state.links = [];
});

const post = (body: unknown) => fetch(`${base}/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const patch = (id: number, body: unknown) => fetch(`${base}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('scientific materials routes', () => {
  it('searches by code prefix and bilingual name, with activeOnly filter', async () => {
    const byCode = await (await fetch(`${base}/?q=SCI-0001`)).json();
    expect(byCode.materials.map((m: Row) => m.materialId)).toEqual([1]);
    const byArabic = await (await fetch(`${base}/?q=${encodeURIComponent('أموكسي')}`)).json();
    expect(byArabic.materials.map((m: Row) => m.materialId)).toEqual([2]);
    const active = await (await fetch(`${base}/?activeOnly=1`)).json();
    expect(active.materials.map((m: Row) => m.materialId)).toEqual([1]);
  });

  it('creates with the next server-generated SCI code and stores the description', async () => {
    const res = await post({ nameEn: 'Ibuprofen', nameAr: 'إيبوبروفين', description: 'NSAID' });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.material).toMatchObject({ materialId: 3, materialCode: 'SCI-0003', nameEn: 'Ibuprofen', description: 'NSAID', isActive: true });
  });

  it('rejects a duplicate English name with 409 on create and edit', async () => {
    const dupCreate = await post({ nameEn: 'paracetamol', nameAr: 'أيضاً' });
    expect(dupCreate.status).toBe(409);
    const dupEdit = await patch(2, { nameEn: 'Paracetamol', nameAr: 'أموكسيسيلين' });
    expect(dupEdit.status).toBe(409);
  });

  it('keeps the code immutable on edit', async () => {
    const res = await patch(1, { code: 'SCI-9999', nameEn: 'Paracetamol', nameAr: 'باراسيتامول', description: 'Fever reducer', isActive: false });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.material).toMatchObject({ materialCode: 'SCI-0001', description: 'Fever reducer', isActive: false });
  });

  it('rejects a missing Arabic name with 400', async () => {
    const res = await post({ nameEn: 'NoArabic' });
    expect(res.status).toBe(400);
  });

  it('lists items containing a material with numeric strength; 404 for unknown material', async () => {
    state.links = [{
      strengthValue: { toNumber: () => 875 },
      strengthUnit: 'mg',
      sequence: 0,
      item: { id: 42n, legacyId: 'itm-42', itemCode: 'ITM-042', barcode: '6281007', nameEn: 'Augmentin 1g', nameAr: 'أوجمنتين' },
    }];
    const ok = await fetch(`${base}/1/items`);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.items).toEqual([{
      itemId: 42, legacyId: 'itm-42', itemCode: 'ITM-042', barcode: '6281007',
      nameEn: 'Augmentin 1g', nameAr: 'أوجمنتين', strengthValue: 875, strengthUnit: 'mg', sequence: 0,
    }]);
    const missing = await fetch(`${base}/999/items`);
    expect(missing.status).toBe(404);
  });
});
