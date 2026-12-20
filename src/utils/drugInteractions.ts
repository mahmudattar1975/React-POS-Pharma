import type { Item } from '../types/catalog';
import type { DrugInteractionHit, DrugInteractionRule } from '../types/drugInteraction';

type ItemLike = Pick<Item, 'id' | 'nameEn' | 'nameAr' | 'scientificName' | 'scientificMaterials'>;

export interface InteractionCartLineLike {
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
}

function norm(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function substancesOf(item: ItemLike | undefined): Array<{ materialId?: number; name: string }> {
  if (!item) return [];
  const out: Array<{ materialId?: number; name: string }> = [];
  for (const link of item.scientificMaterials ?? []) {
    const name = norm(link.nameEn) || norm(link.nameAr) || norm(link.materialCode);
    if (link.materialId || name) out.push({ materialId: link.materialId || undefined, name });
  }
  // Legacy free-text fallback (kept on Item, not authoritative when links exist).
  if (out.length === 0 && item.scientificName) {
    const name = norm(item.scientificName);
    if (name) out.push({ name });
  }
  return out;
}

function substanceMatches(
  sub: { materialId?: number; name: string },
  ruleSub: { materialId?: number; name: string },
): boolean {
  if (ruleSub.materialId && sub.materialId && ruleSub.materialId === sub.materialId) return true;
  const a = norm(ruleSub.name);
  const b = norm(sub.name);
  return !!a && !!b && a === b;
}

function itemMatchesSubstance(item: ItemLike | undefined, ruleSub: { materialId?: number; name: string }): string | null {
  for (const s of substancesOf(item)) {
    if (substanceMatches(s, ruleSub)) return s.name || ruleSub.name;
  }
  return null;
}

function pairKey(a: string, b: string, ruleId: string): string {
  return [a, b].sort().join('::') + '::' + ruleId;
}

/**
 * Detect interactions between items already on the cart and (optionally) a candidate item
 * being added. Pure/derived: no store mutation, no network, no business-logic change.
 * Returns one hit per (item pair, rule) so the same pair is not reported twice.
 */
export function detectDrugInteractions(args: {
  cartLines: InteractionCartLineLike[];
  /** Candidate item being added (e.g. the item just scanned). Omit to audit the cart only. */
  candidateItem?: ItemLike;
  /** Resolve a cart line's item to its scientific materials. */
  itemById: (id: string) => ItemLike | undefined;
  rules: DrugInteractionRule[];
}): DrugInteractionHit[] {
  const { cartLines, candidateItem, itemById, rules } = args;
  const enabled = rules.filter((r) => r.enabled);
  if (enabled.length === 0) return [];

  // Build distinct items present on the cart (by itemId) with a display name.
  const cartItems: Array<{ id: string; name: string; item: ItemLike | undefined }> = [];
  const seen = new Set<string>();
  for (const line of cartLines) {
    if (seen.has(line.itemId)) continue;
    seen.add(line.itemId);
    cartItems.push({
      id: line.itemId,
      name: line.itemNameEn || line.itemNameAr || line.itemId,
      item: itemById(line.itemId),
    });
  }

  const hits: DrugInteractionHit[] = [];
  const hitKeys = new Set<string>();

  const checkPair = (
    a: { id: string; name: string; item: ItemLike | undefined },
    b: { id: string; name: string; item: ItemLike | undefined },
  ) => {
    if (a.id === b.id) return;
    for (const rule of enabled) {
      const aMatchesA = itemMatchesSubstance(a.item, rule.substanceA);
      const aMatchesB = itemMatchesSubstance(a.item, rule.substanceB);
      const bMatchesA = itemMatchesSubstance(b.item, rule.substanceA);
      const bMatchesB = itemMatchesSubstance(b.item, rule.substanceB);
      // Pair matches when one side hits substanceA and the other hits substanceB.
      const forward = aMatchesA && bMatchesB;
      const reverse = aMatchesB && bMatchesA;
      if (!forward && !reverse) continue;
      const key = pairKey(a.id, b.id, rule.id);
      if (hitKeys.has(key)) continue;
      hitKeys.add(key);
      hits.push({
        ruleId: rule.id,
        severity: rule.severity,
        effectEn: rule.effectEn,
        effectAr: rule.effectAr,
        recommendationEn: rule.recommendationEn,
        recommendationAr: rule.recommendationAr,
        itemAId: a.id,
        itemAName: a.name,
        itemBId: b.id,
        itemBName: b.name,
        substanceAName: (forward ? aMatchesA : aMatchesB) || rule.substanceA.name,
        substanceBName: (forward ? bMatchesB : bMatchesA) || rule.substanceB.name,
      });
    }
  };

  if (candidateItem) {
    // Only check the candidate against existing cart items (the cart was already vetted).
    const cand = { id: candidateItem.id, name: candidateItem.nameEn || candidateItem.nameAr || candidateItem.id, item: candidateItem };
    for (const existing of cartItems) checkPair(cand, existing);
  } else {
    // Audit the whole cart (all pairs).
    for (let i = 0; i < cartItems.length; i++) {
      for (let j = i + 1; j < cartItems.length; j++) checkPair(cartItems[i], cartItems[j]);
    }
  }

  // Most severe first.
  const rank: Record<string, number> = { contraindicated: 0, major: 1, moderate: 2, minor: 3 };
  hits.sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9));
  return hits;
}

export function maxInteractionSeverity(hits: DrugInteractionHit[]): DrugInteractionHit['severity'] | null {
  return hits[0]?.severity ?? null;
}
