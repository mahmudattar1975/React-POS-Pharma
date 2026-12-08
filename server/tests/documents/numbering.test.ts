import { describe, expect, it } from 'vitest';
import { allocateDocumentNumbers } from '../../src/documents/numbering.js';
import type { TenantContext } from '../../src/tenant.js';

// Phase 2 (docs/branch-numbering-design.md): the server counter is the authority when reachable.
// The fake below implements only the upsert/increment surface the allocator uses, in-memory.
interface CounterRow { companyId: string; branchId: string; docKind: string; nextValue: number }

function fakeDb() {
  const rows = new Map<string, CounterRow>();
  const key = (c: string, b: string, k: string) => `${c}|${b}|${k}`;
  const tx = {
    documentCounter: {
      upsert: async ({ where, create }: { where: { companyId_branchId_docKind: { companyId: string; branchId: string; docKind: string } }; create: CounterRow }) => {
        const w = where.companyId_branchId_docKind;
        const k = key(w.companyId, w.branchId, w.docKind);
        if (!rows.has(k)) rows.set(k, { ...create });
        return rows.get(k)!;
      },
      update: async ({ where, data }: { where: { companyId_branchId_docKind: { companyId: string; branchId: string; docKind: string } }; data: { nextValue: { increment: number } } }) => {
        const w = where.companyId_branchId_docKind;
        const row = rows.get(key(w.companyId, w.branchId, w.docKind))!;
        row.nextValue += data.nextValue.increment;
        return { ...row };
      },
    },
  };
  return {
    rows,
    db: { $transaction: async (fn: (tx: typeof tx) => Promise<unknown>) => fn(tx) },
  };
}

const ph001: TenantContext = { companyId: 'cc-co-001', branchId: 'br-ph001' };
const riy: TenantContext = { companyId: 'cc-co-001', branchId: 'cc-br-001' };

describe('allocateDocumentNumbers', () => {
  it('reserves a contiguous range starting at 1 for a new counter', async () => {
    const { db } = fakeDb();
    await expect(allocateDocumentNumbers(db as never, ph001, 'sale_simplified', 100))
      .resolves.toEqual({ start: 1, end: 100, count: 100 });
  });

  it('continues after the reserved range instead of reissuing numbers', async () => {
    const { db } = fakeDb();
    await allocateDocumentNumbers(db as never, ph001, 'sale_simplified', 100);
    await expect(allocateDocumentNumbers(db as never, ph001, 'sale_simplified', 50))
      .resolves.toEqual({ start: 101, end: 150, count: 50 });
  });

  it('keeps counters independent per branch, kind and company', async () => {
    const { db } = fakeDb();
    await allocateDocumentNumbers(db as never, ph001, 'sale_simplified', 100);
    await expect(allocateDocumentNumbers(db as never, riy, 'sale_simplified', 1))
      .resolves.toEqual({ start: 1, end: 1, count: 1 });
    await expect(allocateDocumentNumbers(db as never, ph001, 'sale_standard', 1))
      .resolves.toEqual({ start: 1, end: 1, count: 1 });
    await expect(allocateDocumentNumbers(db as never, { companyId: 'co-2', branchId: 'br-ph001' }, 'sale_simplified', 1))
      .resolves.toEqual({ start: 1, end: 1, count: 1 });
  });

  it('rejects unknown kinds and out-of-range counts', async () => {
    const { db } = fakeDb();
    await expect(allocateDocumentNumbers(db as never, ph001, 'nope' as never, 1))
      .rejects.toMatchObject({ status: 400 });
    await expect(allocateDocumentNumbers(db as never, ph001, 'sale_return', 0))
      .rejects.toMatchObject({ status: 400 });
    await expect(allocateDocumentNumbers(db as never, ph001, 'sale_return', 201))
      .rejects.toMatchObject({ status: 400 });
  });
});
