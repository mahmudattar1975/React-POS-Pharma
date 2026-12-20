// Pharmacovigilance (التيقظ الدوائي): adverse drug reaction reports recorded at the counter
// and exported for the authority (SFDA/NPC). A report is evidence, not a diagnosis: it freezes
// what the patient reported, which drug/batch it followed, how serious it was, and who took the
// report - the medical assessment happens at the authority. No patient national ID is stored.

export type AdrSeverity = 'mild' | 'moderate' | 'severe' | 'life_threatening';
export type AdrOutcome = 'recovered' | 'recovering' | 'not_recovered' | 'unknown';

export interface AdverseDrugReport {
  id: string;
  // Patient snapshot as reported (name optional - anonymous reports stay valid).
  patientName?: string;
  patientAge?: number;
  patientSex?: 'male' | 'female';
  patientPhone?: string;
  // Suspected drug (frozen at report time).
  itemId?: string;
  itemNameEn: string;
  itemNameAr?: string;
  batchNo?: string;
  // The reaction as reported, free text in the reporter's words.
  reaction: string;
  onsetDate?: string; // yyyy-mm-dd the reaction started
  severity: AdrSeverity;
  outcome: AdrOutcome;
  actionTaken?: string; // e.g. "drug stopped", "referred to ER"
  reporterName: string;
  createdAt: string; // ISO datetime
}

export const ADR_SEVERITY_LABELS: Record<AdrSeverity, string> = {
  mild: 'Mild',
  moderate: 'Moderate',
  severe: 'Severe',
  life_threatening: 'Life-threatening',
};

export const ADR_OUTCOME_LABELS: Record<AdrOutcome, string> = {
  recovered: 'Recovered',
  recovering: 'Recovering',
  not_recovered: 'Not recovered',
  unknown: 'Unknown',
};
