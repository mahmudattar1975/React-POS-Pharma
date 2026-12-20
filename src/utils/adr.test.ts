import { describe, expect, it } from 'vitest';
import type { AdverseDrugReport } from '../types/adr';
import { adrReportsToCsv, summariseAdrReports } from './adr';

function report(overrides: Partial<AdverseDrugReport> = {}): AdverseDrugReport {
  return {
    id: 'ADR-1',
    patientName: 'Ahmed',
    itemNameEn: 'Amoxicillin Syrup',
    reaction: 'Rash on arms',
    severity: 'moderate',
    outcome: 'recovering',
    reporterName: 'E2E Cashier',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('adrReportsToCsv/Aoa', () => {
  it('exports one row per report with the evidence columns', () => {
    const csv = adrReportsToCsv([report({ batchNo: 'AX24C09', severity: 'severe' })]);
    const lines = csv.split('\n');
    expect(lines[0]).toContain('Reaction');
    expect(lines[1]).toContain('Amoxicillin Syrup');
    expect(lines[1]).toContain('Severe');
    expect(lines[1]).toContain('AX24C09');
  });

  it('escapes commas and quotes in free text', () => {
    const csv = adrReportsToCsv([report({ reaction: 'Itching, swelling "bad"' })]);
    expect(csv).toContain('"Itching, swelling ""bad"""');
  });
});

describe('summariseAdrReports', () => {
  it('counts by severity and outcome', () => {
    const s = summariseAdrReports([
      report(),
      report({ id: 'ADR-2', severity: 'severe', outcome: 'recovered' }),
      report({ id: 'ADR-3', severity: 'severe', outcome: 'unknown' }),
    ]);
    expect(s.total).toBe(3);
    expect(s.serious).toBe(2);
    expect(s.bySeverity).toEqual({ moderate: 1, severe: 2 });
    expect(s.byOutcome).toEqual({ recovering: 1, recovered: 1, unknown: 1 });
  });
});
