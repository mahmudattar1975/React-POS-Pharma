import { describe, it, expect } from 'vitest';
import { detectDrugInteractions } from './drugInteractions';
import type { DrugInteractionRule } from '../types/drugInteraction';
import type { Item } from '../types/catalog';

const rules: DrugInteractionRule[] = [
  {
    id: 'r1',
    substanceA: { materialId: 10, name: 'warfarin' },
    substanceB: { materialId: 20, name: 'ibuprofen' },
    severity: 'major',
    effectEn: 'Increased bleeding risk',
    effectAr: 'زيادة خطر النزيف',
    recommendationEn: 'Avoid combination.',
    enabled: true,
  },
  {
    id: 'r2',
    substanceA: { name: 'omeprazole' },
    substanceB: { name: 'clopidogrel' },
    severity: 'moderate',
    effectEn: 'Reduced clopidogrel effect',
    effectAr: 'انخفاض فعالية كلوبيدوجريل',
    enabled: true,
  },
  {
    id: 'r3',
    substanceA: { name: 'amoxicillin' },
    substanceB: { name: 'methotrexate' },
    severity: 'major',
    effectEn: 'Methotrexate toxicity',
    effectAr: 'سمية ميثوتريكسات',
    enabled: false, // disabled
  },
];

function item(id: string, nameEn: string, materials: Array<{ materialId?: number; nameEn: string }>, scientificName?: string): Item {
  return {
    id, nameEn, nameAr: nameEn, barcode: id, unit: 'tab', category: 'med', vatRate: 0.15,
    basePrice: 10, costPrice: 5, isControlled: false,
    scientificName,
    scientificMaterials: materials.map((m, i) => ({ materialId: m.materialId ?? i + 1, sequence: i + 1, nameEn: m.nameEn, nameAr: m.nameEn, materialCode: `M${i}` })),
  } as unknown as Item;
}

describe('detectDrugInteractions', () => {
  it('detects a major interaction by materialId when adding a candidate to cart', () => {
    const warfarin = item('i-war', 'Warfarin 5mg', [{ materialId: 10, nameEn: 'Warfarin' }]);
    const ibuprofen = item('i-ibu', 'Ibuprofen 400mg', [{ materialId: 20, nameEn: 'Ibuprofen' }]);
    const byId = (id: string) => (id === warfarin.id ? warfarin : undefined);
    const hits = detectDrugInteractions({
      cartLines: [{ itemId: warfarin.id, itemNameEn: warfarin.nameEn, itemNameAr: warfarin.nameAr }],
      candidateItem: ibuprofen,
      itemById: byId,
      rules,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].severity).toBe('major');
    expect(hits[0].itemAName).toContain('Ibuprofen');
    expect(hits[0].itemBName).toContain('Warfarin');
  });

  it('detects interaction by normalized name fallback (no materialId)', () => {
    const ome = item('i-ome', 'Omeprazole 20mg', [{ nameEn: 'Omeprazole' }]);
    const clo = item('i-clo', 'Clopidogrel 75mg', [{ nameEn: 'Clopidogrel' }]);
    const byId = (id: string) => ({ 'i-ome': ome, 'i-clo': clo }[id]);
    const hits = detectDrugInteractions({
      cartLines: [
        { itemId: ome.id, itemNameEn: ome.nameEn, itemNameAr: ome.nameAr },
        { itemId: clo.id, itemNameEn: clo.nameEn, itemNameAr: clo.nameAr },
      ],
      itemById: byId,
      rules,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].ruleId).toBe('r2');
  });

  it('ignores disabled rules and non-matching items', () => {
    const amox = item('i-amox', 'Amoxicillin', [{ nameEn: 'Amoxicillin' }]);
    const mtx = item('i-mtx', 'Methotrexate', [{ nameEn: 'Methotrexate' }]);
    const hits = detectDrugInteractions({
      cartLines: [{ itemId: amox.id, itemNameEn: amox.nameEn, itemNameAr: amox.nameAr }],
      candidateItem: mtx,
      itemById: () => amox,
      rules,
    });
    expect(hits).toHaveLength(0);
  });

  it('falls back to legacy scientificName when no material links exist', () => {
    const a = item('i-a', 'Drug A', [], 'Warfarin');
    const b = item('i-b', 'Drug B', [], 'Ibuprofen');
    const hits = detectDrugInteractions({
      cartLines: [{ itemId: a.id, itemNameEn: a.nameEn, itemNameAr: a.nameAr }],
      candidateItem: b,
      itemById: () => a,
      rules,
    });
    expect(hits).toHaveLength(1);
  });
});
