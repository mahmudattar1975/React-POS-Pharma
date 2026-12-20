import type { AdverseDrugReport, AdrSeverity, AdrOutcome } from '../types/adr';
import { ADR_OUTCOME_LABELS, ADR_SEVERITY_LABELS } from '../types/adr';

export function adrReportsToAoa(reports: AdverseDrugReport[]): Array<Array<string | number>> {
  const header = [
    'Report ID', 'Reported At', 'Patient Name', 'Age', 'Sex', 'Phone',
    'Suspected Drug', 'Batch', 'Reaction', 'Onset Date', 'Severity', 'Outcome', 'Action Taken', 'Reporter',
  ];
  return [
    header,
    ...reports.map((r) => [
      r.id,
      r.createdAt.slice(0, 16).replace('T', ' '),
      r.patientName ?? '',
      r.patientAge ?? '',
      r.patientSex ?? '',
      r.patientPhone ?? '',
      r.itemNameEn,
      r.batchNo ?? '',
      r.reaction,
      r.onsetDate ?? '',
      ADR_SEVERITY_LABELS[r.severity],
      ADR_OUTCOME_LABELS[r.outcome],
      r.actionTaken ?? '',
      r.reporterName,
    ]),
  ];
}

export function adrReportsToCsv(reports: AdverseDrugReport[]): string {
  const escape = (value: string | number): string => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return adrReportsToAoa(reports).map((cells) => cells.map(escape).join(',')).join('\n');
}

export interface AdrSummary {
  total: number;
  serious: number; // severe + life-threatening
  bySeverity: Partial<Record<AdrSeverity, number>>;
  byOutcome: Partial<Record<AdrOutcome, number>>;
}

export function summariseAdrReports(reports: AdverseDrugReport[]): AdrSummary {
  const bySeverity: Partial<Record<AdrSeverity, number>> = {};
  const byOutcome: Partial<Record<AdrOutcome, number>> = {};
  let serious = 0;
  for (const r of reports) {
    bySeverity[r.severity] = (bySeverity[r.severity] ?? 0) + 1;
    byOutcome[r.outcome] = (byOutcome[r.outcome] ?? 0) + 1;
    if (r.severity === 'severe' || r.severity === 'life_threatening') serious += 1;
  }
  return { total: reports.length, serious, bySeverity, byOutcome };
}
