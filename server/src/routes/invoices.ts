import { Router } from 'express';
import { audited } from '../audit.js';
import { getZatcaRuntime } from '../config.js';
import { tenantOf } from '../tenant.js';
import { withTenant } from '../store/tenantFile.js';
import { submitSaleInvoice, validateSubmissionRequest } from '../zatca/submitSaleInvoice.js';
import { findArchivedInvoice, listArchivedInvoices } from '../store/invoiceArchive.js';

export const invoicesRouter = Router();

// Retention reads. These are what the frontend's E-Invoices page uses to show the signed document
// that ZATCA actually accepted - deliberately served from the archive, never re-built from the sale,
// because a re-built document would not be the one that was stamped.
invoicesRouter.get('/', async (req, res) => {
  const tenant = tenantOf(req);
  const limit = Number(req.query.limit ?? 200);
  const invoices = await withTenant(tenant, () =>
    listArchivedInvoices(Number.isFinite(limit) && limit > 0 ? limit : 200, tenant));
  res.json({ invoices });
});

invoicesRouter.get('/:uuid', async (req, res) => {
  const tenant = tenantOf(req);
  const found = await withTenant(tenant, () => findArchivedInvoice(req.params.uuid, tenant));
  if (!found) {
    res.status(404).json({ error: `No archived invoice with UUID ${req.params.uuid}.` });
    return;
  }
  res.json(found);
});

invoicesRouter.post('/', async (req, res) => {
  const parsed = validateSubmissionRequest(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.errors.join(' '), errors: parsed.errors });
    return;
  }
  const tenant = tenantOf(req);
  try {
    await withTenant(tenant, async () => {
      // Submission must stay available to the authenticated cashier: a failed ZATCA call must never
      // block a sale. Record who sent which document to which environment, but not the customer or
      // line contents (patient/items are PHI and must not enter the security audit file).
      const runtime = await getZatcaRuntime(tenant);
      const result = await audited(req, 'zatca.invoice.submit', {
        invoiceNo: parsed.value.invoiceNo,
        invoiceType: parsed.value.invoiceType,
        documentType: parsed.value.documentType ?? 'invoice',
        environment: runtime.environment,
        mode: runtime.mode,
      }, () => submitSaleInvoice(parsed.value, tenant));
      res.json(result);
    });
  } catch (err) {
    // Submission failures (network, ZATCA rejection, no CSID yet) are business-as-usual for a POS
    // that must keep selling even when ZATCA reporting is temporarily unavailable - 502 rather
    // than 500 so the frontend can tell "ZATCA didn't accept this" apart from "server broke". The
    // message (not "Error: ...") is what the invoice's zatcaFailureReason stores.
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
