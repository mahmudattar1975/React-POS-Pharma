import { badRequest } from '../validation/common.js';
import type { TenantContext } from '../tenant.js';

// Server-side document numbering (Phase 2, docs/branch-numbering-design.md). One counter row per
// (company, branch, kind) holding the NEXT number to issue. Allocation reserves a contiguous
// range in a single transaction; the browser consumes it locally and reserves the next block
// when it runs out, so two terminals of the same branch can never issue the same number while
// the server is reachable, and a reserved block keeps selling offline.
export const DOCUMENT_KINDS = [
  'sale_simplified',
  'sale_standard',
  'sale_return',
  'purchase',
  'purchase_return',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const MAX_ALLOCATION = 200;

interface CounterTx {
  documentCounter: {
    upsert: (args: {
      where: { companyId_branchId_docKind: { companyId: string; branchId: string; docKind: string } };
      create: { companyId: string; branchId: string; docKind: string; nextValue: number };
      update: Record<string, never>;
    }) => Promise<{ nextValue: number }>;
    update: (args: {
      where: { companyId_branchId_docKind: { companyId: string; branchId: string; docKind: string } };
      data: { nextValue: { increment: number } };
    }) => Promise<{ nextValue: number }>;
  };
}

export interface CounterDb {
  $transaction: <T>(fn: (tx: CounterTx) => Promise<T>) => Promise<T>;
}

export interface Allocation {
  start: number;
  end: number;
  count: number;
}

export async function allocateDocumentNumbers(
  db: CounterDb,
  tenant: TenantContext,
  kind: DocumentKind,
  count: number,
): Promise<Allocation> {
  if (!(DOCUMENT_KINDS as readonly string[]).includes(kind)) {
    throw badRequest(`Unsupported document kind: ${String(kind)}`);
  }
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_ALLOCATION) {
    throw badRequest(`count must be an integer between 1 and ${MAX_ALLOCATION}.`);
  }
  const where = {
    companyId_branchId_docKind: { companyId: tenant.companyId, branchId: tenant.branchId, docKind: kind },
  };
  return db.$transaction(async (tx) => {
    // Create the counter at 1 on first use (migration also seeds it from the largest already
    // issued number, so a fresh table here only happens on a genuinely new branch/kind).
    await tx.documentCounter.upsert({
      where,
      create: { companyId: tenant.companyId, branchId: tenant.branchId, docKind: kind, nextValue: 1 },
      update: {},
    });
    const updated = await tx.documentCounter.update({
      where,
      data: { nextValue: { increment: count } },
    });
    const end = updated.nextValue - 1;
    return { start: end - count + 1, end, count };
  });
}
