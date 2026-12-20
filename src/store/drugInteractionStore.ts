import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DrugInteractionRule } from '../types/drugInteraction';

const SEED_RULES: DrugInteractionRule[] = [
  {
    id: 'di-warfarin-aspirin',
    substanceA: { name: 'warfarin' },
    substanceB: { name: 'aspirin' },
    severity: 'major',
    effectEn: 'Increased bleeding risk (additive anticoagulant/antiplatelet effect).',
    effectAr: 'زيادة خطر النزيف (تأثير مميع/مضاد للصفيحات متراكب).',
    recommendationEn: 'Avoid combination or monitor INR/bleeding closely.',
    recommendationAr: 'تجنّب الجمع أو راقب سيولة الدم والنزيف عن كثب.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-warfarin-ibuprofen',
    substanceA: { name: 'warfarin' },
    substanceB: { name: 'ibuprofen' },
    severity: 'major',
    effectEn: 'NSAIDs increase bleeding risk and may raise INR with warfarin.',
    effectAr: 'مضادات الالتهاب غير الستيرويدية تزيد خطر النزيف وقد ترفع INR مع الوارفارين.',
    recommendationEn: 'Avoid NSAID; prefer paracetamol if appropriate.',
    recommendationAr: 'تجنّب مضاد الالتهاب؛ يُفضّل الباراسيتامول عند الملاءمة.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-ibuprofen-aspirin',
    substanceA: { name: 'ibuprofen' },
    substanceB: { name: 'aspirin' },
    severity: 'moderate',
    effectEn: 'Ibuprofen may reduce aspirin cardioprotective effect and increase GI bleeding risk.',
    effectAr: 'قد يُضعف الإيبوبروفين تأثير الأسبرين القلبي الوقائي ويزيد خطر نزيف المعدة.',
    recommendationEn: 'Separate dosing; monitor GI symptoms.',
    recommendationAr: 'افصل بين الجرعات وراقب أعراض الجهاز الهضمي.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-omeprazole-clopidogrel',
    substanceA: { name: 'omeprazole' },
    substanceB: { name: 'clopidogrel' },
    severity: 'moderate',
    effectEn: 'Omeprazole may reduce clopidogrel activation and antiplatelet effect.',
    effectAr: 'قد يقلل الأوميبرازول تفعيل الكلوبيدوجريل وتأثيره المضاد للصفيحات.',
    recommendationEn: 'Consider pantoprazole as an alternative PPI.',
    recommendationAr: 'فكّر في البانتوبرازول كبديل.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-metformin-ibuprofen',
    substanceA: { name: 'metformin' },
    substanceB: { name: 'ibuprofen' },
    severity: 'moderate',
    effectEn: 'NSAIDs may impair renal function and increase metformin lactic acidosis risk.',
    effectAr: 'قد تؤثر مضادات الالتهاب على الكلى وتزيد خطر الحماض اللاكتيكي مع الميتفورمين.',
    recommendationEn: 'Use NSAID cautiously; monitor renal function.',
    recommendationAr: 'استخدم مضاد الالتهاب بحذر وراقب وظائف الكلى.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-simvastatin-clarithromycin',
    substanceA: { name: 'simvastatin' },
    substanceB: { name: 'clarithromycin' },
    severity: 'major',
    effectEn: 'Clarithromycin raises simvastatin levels (myopathy/rhabdomyolysis risk).',
    effectAr: 'يرفع الكلارثرومايسين مستوى السيمفاستاتين (خطر اعتلال/انحلال العضلات).',
    recommendationEn: 'Suspend simvastatin during clarithromycin course or use alternative.',
    recommendationAr: 'أوقف السيمفاستاتين أثناء دورة الكلارثرومايسين أو استخدم بديلًا.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-sildenafil-isosorbide-mononitrate',
    substanceA: { name: 'sildenafil' },
    substanceB: { name: 'isosorbide mononitrate' },
    severity: 'contraindicated',
    effectEn: 'Severe hypotension risk (nitrate + PDE5 inhibitor).',
    effectAr: 'خطر هبوط ضغط شديد (نيترات + مثبط PDE5).',
    recommendationEn: 'Contraindicated - do not combine.',
    recommendationAr: 'ممنوع الجمع بينهما.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-amoxicillin-methotrexate',
    substanceA: { name: 'amoxicillin' },
    substanceB: { name: 'methotrexate' },
    severity: 'major',
    effectEn: 'Amoxicillin may reduce methotrexate clearance and increase toxicity.',
    effectAr: 'قد يقلل الأموكسيسيلين طرح الميثوتريكسات ويزيد سميته.',
    recommendationEn: 'Monitor methotrexate toxicity; consider alternative antibiotic.',
    recommendationAr: 'راقب سمية الميثوتريكسات وفكّر في مضاد حيوي بديل.',
    source: 'Common interaction',
    enabled: true,
  },
];

interface DrugInteractionState {
  rules: DrugInteractionRule[];
  /** True once we've merged in any new built-in seed rules (by id). */
  seededVersion: number;
  ensureSeeded: () => void;
  setRuleEnabled: (id: string, enabled: boolean) => void;
  upsertRule: (rule: DrugInteractionRule) => void;
  removeRule: (id: string) => void;
}

const SEED_VERSION = 1;

export const useDrugInteractionStore = create<DrugInteractionState>()(
  persist(
    (set, get) => ({
      rules: SEED_RULES,
      seededVersion: 0,

      ensureSeeded: () => {
        const s = get();
        if (s.seededVersion >= SEED_VERSION) return;
        const existingIds = new Set(s.rules.map((r) => r.id));
        const merged = [...s.rules];
        for (const seed of SEED_RULES) {
          if (!existingIds.has(seed.id)) merged.push(seed);
        }
        set({ rules: merged, seededVersion: SEED_VERSION });
      },

      setRuleEnabled: (id, enabled) =>
        set((s) => ({ rules: s.rules.map((r) => (r.id === id ? { ...r, enabled } : r)) })),

      upsertRule: (rule) =>
        set((s) => {
          const idx = s.rules.findIndex((r) => r.id === rule.id);
          if (idx < 0) return { rules: [...s.rules, rule] };
          const next = s.rules.slice();
          next[idx] = rule;
          return { rules: next };
        }),

      removeRule: (id) => set((s) => ({ rules: s.rules.filter((r) => r.id !== id) })),
    }),
    { name: 'drug-interaction-rules' },
  ),
);
