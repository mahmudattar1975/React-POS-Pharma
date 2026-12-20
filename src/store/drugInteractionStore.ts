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
    id: 'di-warfarin-diclofenac',
    substanceA: { name: 'warfarin' },
    substanceB: { name: 'diclofenac' },
    severity: 'major',
    effectEn: 'NSAIDs increase bleeding risk and may raise INR with warfarin.',
    effectAr: 'مضادات الالتهاب تزيد خطر النزيف وقد ترفع INR مع الوارفارين.',
    recommendationEn: 'Avoid NSAID; prefer paracetamol if appropriate.',
    recommendationAr: 'تجنّب مضاد الالتهاب؛ يُفضّل الباراسيتامول عند الملاءمة.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-warfarin-naproxen',
    substanceA: { name: 'warfarin' },
    substanceB: { name: 'naproxen' },
    severity: 'major',
    effectEn: 'NSAIDs increase bleeding risk and may raise INR with warfarin.',
    effectAr: 'مضادات الالتهاب تزيد خطر النزيف وقد ترفع INR مع الوارفارين.',
    recommendationEn: 'Avoid NSAID; prefer paracetamol if appropriate.',
    recommendationAr: 'تجنّب مضاد الالتهاب؛ يُفضّل الباراسيتامول عند الملاءمة.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-warfarin-metronidazole',
    substanceA: { name: 'warfarin' },
    substanceB: { name: 'metronidazole' },
    severity: 'major',
    effectEn: 'Metronidazole can markedly increase warfarin effect and bleeding risk.',
    effectAr: 'قد يزيد الميترونيدازول تأثير الوارفارين وخطر النزيف بشكل ملحوظ.',
    recommendationEn: 'Avoid if possible or monitor INR closely and reduce warfarin dose.',
    recommendationAr: 'تجنّب إن أمكن أو راقب INR عن كثب وعدّل جرعة الوارفارين.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-warfarin-fluconazole',
    substanceA: { name: 'warfarin' },
    substanceB: { name: 'fluconazole' },
    severity: 'major',
    effectEn: 'Fluconazole increases warfarin effect and bleeding risk.',
    effectAr: 'يزيد الفلوكونازول تأثير الوارفارين وخطر النزيف.',
    recommendationEn: 'Monitor INR closely; adjust warfarin dose.',
    recommendationAr: 'راقب INR عن كثب وعدّل جرعة الوارفارين.',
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
    id: 'di-clopidogrel-esomeprazole',
    substanceA: { name: 'clopidogrel' },
    substanceB: { name: 'esomeprazole' },
    severity: 'moderate',
    effectEn: 'Esomeprazole may reduce clopidogrel activation.',
    effectAr: 'قد يقلل الإيزوميبرازول تفعيل الكلوبيدوجريل.',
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
  {
    id: 'di-digoxin-amiodarone',
    substanceA: { name: 'digoxin' },
    substanceB: { name: 'amiodarone' },
    severity: 'major',
    effectEn: 'Amiodarone increases digoxin levels (toxicity risk).',
    effectAr: 'يزيد الأميودارون مستوى الديجوكسين (خطر سمية).',
    recommendationEn: 'Reduce digoxin dose and monitor levels/signs of toxicity.',
    recommendationAr: 'خفّض جرعة الديجوكسين وراقب مستواه وأعراض السمية.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-lithium-ibuprofen',
    substanceA: { name: 'lithium' },
    substanceB: { name: 'ibuprofen' },
    severity: 'major',
    effectEn: 'NSAIDs can raise lithium levels and cause toxicity.',
    effectAr: 'قد ترفع مضادات الالتهاب مستوى الليثيوم وتسبب سمية.',
    recommendationEn: 'Avoid NSAID or monitor lithium level closely.',
    recommendationAr: 'تجنّب مضاد الالتهاب أو راقب مستوى الليثيوم عن كثب.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-methotrexate-ibuprofen',
    substanceA: { name: 'methotrexate' },
    substanceB: { name: 'ibuprofen' },
    severity: 'major',
    effectEn: 'NSAIDs may reduce methotrexate clearance and increase toxicity.',
    effectAr: 'قد تقلل مضادات الالتهاب طرح الميثوتريكسات وتزيد سميته.',
    recommendationEn: 'Avoid NSAID with high-dose methotrexate; use caution otherwise.',
    recommendationAr: 'تجنّب مضاد الالتهاب مع جرعات الميثوتريكسات العالية؛ واحذر في غير ذلك.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-ciprofloxacin-theophylline',
    substanceA: { name: 'ciprofloxacin' },
    substanceB: { name: 'theophylline' },
    severity: 'major',
    effectEn: 'Ciprofloxacin can raise theophylline levels (toxicity/seizure risk).',
    effectAr: 'قد يرفع السيبروفلوكساسين مستوى الثيوفيلين (خطر سمية/تشنجات).',
    recommendationEn: 'Avoid combination or monitor theophylline level.',
    recommendationAr: 'تجنّب الجمع أو راقب مستوى الثيوفيلين.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-levothyroxine-calcium-carbonate',
    substanceA: { name: 'levothyroxine' },
    substanceB: { name: 'calcium carbonate' },
    severity: 'moderate',
    effectEn: 'Calcium reduces levothyroxine absorption.',
    effectAr: 'يقلل الكالسيوم امتصاص الليفوثيروكسين.',
    recommendationEn: 'Separate doses by at least 4 hours.',
    recommendationAr: 'افصل بين الجرعتين 4 ساعات على الأقل.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-levothyroxine-omeprazole',
    substanceA: { name: 'levothyroxine' },
    substanceB: { name: 'omeprazole' },
    severity: 'moderate',
    effectEn: 'PPIs may reduce levothyroxine absorption.',
    effectAr: 'قد تقلل مثبطات مضخة البروتون امتصاص الليفوثيروكسين.',
    recommendationEn: 'Monitor TSH and separate timing if needed.',
    recommendationAr: 'راقب TSH وافصل التوقيت عند الحاجة.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-sertraline-tramadol',
    substanceA: { name: 'sertraline' },
    substanceB: { name: 'tramadol' },
    severity: 'major',
    effectEn: 'Serotonin syndrome and seizure risk when combined.',
    effectAr: 'خطر متلازمة السيروتونين والتشنجات عند الجمع.',
    recommendationEn: 'Avoid combination or use with extreme caution and counsel patient.',
    recommendationAr: 'تجنّب الجمع أو استخدم بحذر شديد مع تثقيف المريض.',
    source: 'Common interaction',
    enabled: true,
  },
  {
    id: 'di-spironolactone-potassium-chloride',
    substanceA: { name: 'spironolactone' },
    substanceB: { name: 'potassium chloride' },
    severity: 'major',
    effectEn: 'Hyperkalemia risk (potassium-sparing diuretic + potassium).',
    effectAr: 'خطر فرط بوتاسيوم الدم (مدر حافظ للبوتاسيوم + بوتاسيوم).',
    recommendationEn: 'Avoid or monitor potassium closely.',
    recommendationAr: 'تجنّب أو راقب البوتاسيوم عن كثب.',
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

const SEED_VERSION = 2;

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
