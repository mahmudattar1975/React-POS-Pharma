import { badRequest, integer, money, object, text } from '../validation/common.js';

// Phase 5.4 (Governance §14): request-boundary validation for inter-branch stock transfers. The
// source branch always comes from the verified tenant, never from this payload; the browser only
// chooses the destination and the lines. Duplicate item/batch lines are rejected because two
// decrements of the same batch in one transfer would be ambiguous in the ledger.
export const MAX_TRANSFER_LINES = 100;

export interface StockTransferLineInput {
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  batchNo: string;
  qty: number;
  unitCost: number | null;
}

export interface StockTransferInput {
  id: string;
  toBranchId: string;
  notes: string | null;
  lines: StockTransferLineInput[];
}

export function validateTransferRequest(body: unknown, sourceBranchId: string): StockTransferInput {
  const input = object(body);
  const id = text(input.id, 'id', 100);
  const toBranchId = text(input.toBranchId, 'toBranchId', 100);
  if (toBranchId === sourceBranchId) {
    throw badRequest('Source and destination branches must be different.');
  }
  const notes = text(input.notes, 'notes', 1000, false) || null;

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw badRequest('At least one transfer line is required.');
  }
  if (input.lines.length > MAX_TRANSFER_LINES) {
    throw badRequest(`A transfer may contain at most ${MAX_TRANSFER_LINES} lines.`);
  }

  const seen = new Set<string>();
  const lines = input.lines.map((raw, index): StockTransferLineInput => {
    const line = object(raw);
    const itemId = text(line.itemId, `lines[${index}].itemId`, 100);
    const batchNo = text(line.batchNo, `lines[${index}].batchNo`, 50);
    const key = `${itemId}\u0000${batchNo}`;
    if (seen.has(key)) {
      throw badRequest(`Line ${index + 1} repeats an item/batch already present in this transfer.`);
    }
    seen.add(key);
    return {
      itemId,
      itemNameEn: text(line.itemNameEn, `lines[${index}].itemNameEn`, 100, false),
      itemNameAr: text(line.itemNameAr, `lines[${index}].itemNameAr`, 200, false),
      batchNo,
      qty: integer(line.qty, `lines[${index}].qty`, 1, 1_000_000),
      unitCost:
        line.unitCost === undefined || line.unitCost === null
          ? null
          : money(line.unitCost, `lines[${index}].unitCost`),
    };
  });

  return { id, toBranchId, notes, lines };
}

// The decision endpoints accept an optional note and nothing else; anything unexpected is ignored
// so a retry that echoes the original request body still works.
export function validateDecisionNote(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const value = (body as Record<string, unknown>).decisionNote;
  if (value === undefined || value === null) return null;
  return text(value, 'decisionNote', 1000, false) || null;
}
