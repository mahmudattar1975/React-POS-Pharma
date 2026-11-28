// Retention archive for every ZATCA submission attempt.
//
// ZATCA requires the seller to keep the signed invoice (and produce it on request), and this app's
// frontend deliberately does NOT store the ~10 KB signed XML per sale in browser localStorage - that
// would blow the quota within a few hundred invoices and put a legal record in the least durable
// place the system has. The signed document therefore lives here, next to the CSID that signed it.
//
// Two properties this file guarantees, because the invoice chain depends on them:
//  - an accepted document is archived BEFORE the ICV/PIH chain advances (see submitSaleInvoice),
//    so a crash between the two can only ever cause a duplicate archive row, never a gap in the
//    chain;
//  - writes are serialised per tenant file - two simultaneous checkouts would otherwise
//    read-modify-write the same JSON and silently lose one invoice.
//
// SEC-07: idempotency is companyId + branchId + invoiceNo, and every list/get filters by the
// verified tenant. Like secureStore.ts, this is DEV-GRADE plaintext-on-disk: fine locally, not a
// production retention solution (that needs an append-only store with access control and backups).
import type { TenantContext } from '../tenant.js';
import {
  resolveTenant,
  resolveTenantFile,
  tagTenantRecord,
  tenantBranchMatches,
  withFileWriteLock,
  type TenantTags,
} from './tenantFile.js';
import { readTenantArray, writeTenantArray } from './tenantFile.js';

const FILENAME = 'zatca-invoices.json';

export interface ArchivedInvoiceRecord extends TenantTags {
  uuid: string;
  icv: number;
  invoiceNo: string;
  invoiceType: 'standard' | 'simplified';
  // A return produces a credit note, not another sales invoice. Kept on the archive row so the
  // retention list can distinguish them and a dispute can show what the document actually was.
  documentType?: 'invoice' | 'credit_note' | 'debit_note';
  billingReference?: { id: string; uuid?: string; issueDate?: string };
  note?: string;
  issueDate: string; // ISO - the document's own issue timestamp
  status: 'cleared' | 'reported' | 'accepted_with_warnings' | 'failed';
  invoiceHashBase64: string;
  qrBase64: string;
  signedXml: string;
  // For clearance submissions ZATCA returns the stamped legal copy; retain it too, not just the
  // document we sent.
  clearedInvoiceXmlBase64?: string;
  reason?: string; // structured failure/validation reason from the gateway
  response: unknown;
  submittedAt: string; // ISO - when this attempt was made
  environment: 'sandbox' | 'simulation' | 'production';
}

// What the list endpoint returns: everything except the two large fields, so the e-invoices page can
// render a table without downloading every document.
export type ArchivedInvoiceSummary = Omit<ArchivedInvoiceRecord, 'signedXml' | 'qrBase64' | 'response'>;

function readAll(tenant?: TenantContext): Promise<ArchivedInvoiceRecord[]> {
  const scope = resolveTenant(tenant);
  return readTenantArray<ArchivedInvoiceRecord>(scope.tenant, FILENAME);
}

// Append-only by design: a resubmitted invoice produces a NEW attempt row rather than replacing the
// earlier one, because "what did ZATCA answer on attempt 1" is exactly the question a dispute asks.
export function archiveInvoice(
  record: ArchivedInvoiceRecord,
  tenant?: TenantContext,
): Promise<void> {
  const scope = resolveTenant(tenant);
  const { file } = resolveTenantFile(scope.tenant, FILENAME);
  return withFileWriteLock(file, async () => {
    const all = await readAll(scope.tenant);
    all.push(scope.scoped ? tagTenantRecord(record, scope.tenant) : record);
    await writeTenantArray(scope.tenant, FILENAME, all);
  });
}

export async function listArchivedInvoices(
  limit = 200,
  tenant?: TenantContext,
): Promise<ArchivedInvoiceSummary[]> {
  const all = await readAll(tenant);
  return all
    .slice(-Math.max(1, limit))
    .reverse()
    .map(({ signedXml: _xml, qrBase64: _qr, response: _res, ...summary }) => summary);
}

// The most recent FAILED attempt for a document number. A retry must reuse the UUID of the attempt
// it is correcting: ZATCA expects one document identity per invoice/credit note, and generating a
// new UUID on every retry would create a second document with the same invoice number. The tenant
// composite key (companyId + branchId + invoiceNo) prevents one company's failed attempt from
// supplying another company's UUID.
export async function findFailedSubmissionByInvoiceNo(
  invoiceNo: string,
  tenant?: TenantContext,
): Promise<ArchivedInvoiceRecord | undefined> {
  const scope = resolveTenant(tenant);
  const all = await readAll(scope.tenant);
  for (let i = all.length - 1; i >= 0; i -= 1) {
    const row = all[i];
    if (row.invoiceNo === invoiceNo && row.status === 'failed') {
      if (scope.scoped && (row.companyId !== scope.tenant.companyId || !tenantBranchMatches(row.branchId, scope.tenant))) continue;
      return row;
    }
  }
  return undefined;
}

export async function findArchivedInvoice(
  uuid: string,
  tenant?: TenantContext,
): Promise<ArchivedInvoiceRecord | undefined> {
  const scope = resolveTenant(tenant);
  const all = await readAll(scope.tenant);
  // A UUID is one document, but retries may archive it twice; the newest accepted attempt wins.
  for (let i = all.length - 1; i >= 0; i -= 1) {
    const row = all[i];
    if (row.uuid === uuid) {
      if (scope.scoped && row.companyId !== scope.tenant.companyId) continue;
      return row;
    }
  }
  return undefined;
}
