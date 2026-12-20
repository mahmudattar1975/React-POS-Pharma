// Persisted ADR reports (local-first till store, per ADR evidence rules: a report is never
// edited or deleted from the UI - corrections would be a new report referencing the old one).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AdverseDrugReport } from '../types/adr';

interface AdrState {
  reports: AdverseDrugReport[];
  addReport: (report: Omit<AdverseDrugReport, 'id' | 'createdAt'>) => AdverseDrugReport;
}

export const useAdrStore = create<AdrState>()(
  persist(
    (set) => ({
      reports: [],
      addReport: (input) => {
        const report: AdverseDrugReport = {
          ...input,
          id: `ADR-${Date.now().toString(36).toUpperCase()}`,
          createdAt: new Date().toISOString(),
        };
        set((s) => ({ reports: [report, ...s.reports] }));
        return report;
      },
    }),
    { name: 'pharmacy-adr-reports', version: 1 },
  ),
);
