export type InteractionSeverity = 'minor' | 'moderate' | 'major' | 'contraindicated';

export interface InteractionSubstance {
  /** dbo.ScientificMaterials.MaterialID when known (preferred match key). */
  materialId?: number;
  /** Normalized English name used for matching when materialId is absent/mismatched. */
  name: string;
}

export interface DrugInteractionRule {
  id: string;
  substanceA: InteractionSubstance;
  substanceB: InteractionSubstance;
  severity: InteractionSeverity;
  effectEn: string;
  effectAr: string;
  recommendationEn?: string;
  recommendationAr?: string;
  source?: string;
  enabled: boolean;
}

export interface DrugInteractionHit {
  ruleId: string;
  severity: InteractionSeverity;
  effectEn: string;
  effectAr: string;
  recommendationEn?: string;
  recommendationAr?: string;
  // The two cart lines/items that triggered the rule (by itemId + display name).
  itemAId: string;
  itemAName: string;
  itemBId: string;
  itemBName: string;
  substanceAName: string;
  substanceBName: string;
}
