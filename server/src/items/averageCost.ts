// Item-card average cost, shared by receiving and PO receiving.
//
// Each batch keeps the ACTUAL cost from its own purchase invoice (different batches of one item
// may carry different costs, and a sale snapshots the sold batch's cost). The shared item master
// instead shows the quantity-weighted average over batches still on hand (company-wide),
// refreshed on every purchase and on reversal. Returns null when nothing is on hand, leaving the
// previous average in place.
import { itemIdToDecimal } from './ids.js';

export function weightedAverageBatchCost(
  rows: readonly { qtyOnHand: number; costPrice: unknown }[],
): number | null {
  let totalQty = 0;
  let totalValue = 0;
  for (const row of rows) {
    const qty = Number(row.qtyOnHand);
    if (!(qty > 0)) continue;
    totalQty += qty;
    totalValue += qty * Number(row.costPrice ?? 0);
  }
  if (totalQty <= 0) return null;
  return Math.round((totalValue / totalQty + Number.EPSILON) * 1000) / 1000;
}

interface AverageCostTx {
  batch: { findMany(args: unknown): Promise<Array<{ qtyOnHand: number; costPrice: unknown }>> };
  item: { update(args: unknown): Promise<unknown> };
}

export async function refreshItemAverageCost(
  tx: AverageCostTx,
  companyId: string,
  itemId: number,
): Promise<void> {
  const rows = await tx.batch.findMany({
    where: { companyId, itemId, qtyOnHand: { gt: 0 } },
    select: { qtyOnHand: true, costPrice: true },
  });
  const average = weightedAverageBatchCost(rows);
  if (average === null) return;
  await tx.item.update({ where: { id: itemIdToDecimal(itemId) }, data: { costPrice: average } });
}
