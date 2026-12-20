// Physical stocktake (الجرد الفعلي) — roadmap phase 2.
// A session freezes the system quantities (snapshot), the pharmacist counts what is
// physically on the shelf, variances are reviewed, and only an APPROVED adjustment posts
// the difference back through the existing stock movements (receiveStock/decrementBatch).
// Uncounted batches stay untouched: no count = no adjustment, never assumed.

export type StocktakeStatus = 'open' | 'reviewed' | 'applied' | 'cancelled';

export interface StocktakeLine {
  batchId: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  batchNo: string;
  expiryDate: string | null;
  // System on-hand (base units) at session creation - the frozen reference.
  countedSystemQty: number;
  purchasePrice: number;
  costPrice: number;
  salePriceOverride?: number;
  // Physical count entered by the pharmacist; undefined = not counted yet.
  countedQty?: number;
  countedAt?: string;
  countedBy?: string;
}

export interface StocktakeSession {
  id: string;
  branchId: string;
  status: StocktakeStatus;
  createdAt: string;
  createdBy: string;
  notes?: string;
  lines: StocktakeLine[];
  appliedAt?: string;
  appliedBy?: string;
}

export interface StocktakeVariance {
  line: StocktakeLine;
  varianceQty: number; // counted - system
  varianceValue: number; // varianceQty x batch cost (money at stake)
}

export function stocktakeVariances(session: StocktakeSession): StocktakeVariance[] {
  return session.lines.flatMap((line) => {
    if (line.countedQty === undefined) return [];
    const varianceQty = line.countedQty - line.countedSystemQty;
    if (varianceQty === 0) return [];
    return [{ line, varianceQty, varianceValue: Math.round(varianceQty * line.costPrice * 1000) / 1000 }];
  });
}

export function stocktakeSummary(session: StocktakeSession) {
  const counted = session.lines.filter((l) => l.countedQty !== undefined);
  const variances = stocktakeVariances(session);
  return {
    lines: session.lines.length,
    countedLines: counted.length,
    varianceLines: variances.length,
    varianceValue: Math.round(variances.reduce((s, v) => s + v.varianceValue, 0) * 1000) / 1000,
    surplusQty: variances.filter((v) => v.varianceQty > 0).reduce((s, v) => s + v.varianceQty, 0),
    shortageQty: variances.filter((v) => v.varianceQty < 0).reduce((s, v) => s - v.varianceQty, 0),
  };
}
