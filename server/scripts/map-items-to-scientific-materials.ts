// Auto-map catalogue items to seeded Scientific Materials from their existing text fields.
// Matching (per item, strongest source wins):
//   1. activeIngredient / genericName text (currently all NULL in this DB - future-proof)
//   2. commercial name (EN/AR) containing a material name or a known brand alias
// Strength is parsed from the item's strength text or its name only when the counts line up
// exactly (one material <-> one strength); otherwise strength stays NULL for the pharmacist
// to fill in the Item Master form. Existing links are never modified or duplicated.
// Dry-run by default; pass --write to persist (and bump the catalogue version so terminals resync).
// Run from server/:  npx tsx scripts/map-items-to-scientific-materials.ts [--write]
import { prisma } from '../src/db/prisma.js';

const WRITE = process.argv.includes('--write');

// Brand/trade aliases -> material names, only where every ingredient is in the seeded master.
// Partial-combo brands (e.g. Panadol Extra) resolve to their primary ingredient only.
// Curated from the common Saudi retail brands; pharmacist-reviewable - widen carefully.
const BRAND_ALIASES: Record<string, string[]> = {
  panadol: ['Paracetamol'],
  tylenol: ['Paracetamol'],
  brufen: ['Ibuprofen'],
  cataflam: ['Diclofenac'],
  voltaren: ['Diclofenac'],
  augmentin: ['Amoxicillin', 'Clavulanic Acid'],
  amclav: ['Amoxicillin', 'Clavulanic Acid'],
  klavox: ['Amoxicillin', 'Clavulanic Acid'],
  megamox: ['Amoxicillin', 'Clavulanic Acid'],
  hibiotic: ['Amoxicillin', 'Clavulanic Acid'],
  'co-amoxiclav': ['Amoxicillin', 'Clavulanic Acid'],
  zyrtec: ['Cetirizine'],
  losec: ['Omeprazole'],
  nexium: ['Esomeprazole'],
  controloc: ['Pantoprazole'],
  pariet: ['Rabeprazole'],
  glucophage: ['Metformin'],
  diamicron: ['Gliclazide'],
  amaryl: ['Glimepiride'],
  januvia: ['Sitagliptin'],
  jardiance: ['Empagliflozin'],
  lipitor: ['Atorvastatin'],
  crestor: ['Rosuvastatin'],
  zocor: ['Simvastatin'],
  ventolin: ['Salbutamol'],
  bricanyl: ['Terbutaline'],
  flagyl: ['Metronidazole'],
  vibramycin: ['Doxycycline'],
  tavanic: ['Levofloxacin'],
  ciproxin: ['Ciprofloxacin'],
  ciprobay: ['Ciprofloxacin'],
  zithromax: ['Azithromycin'],
  garamycin: ['Gentamicin'],
  suprax: ['Cefixime'],
  keflex: ['Cephalexin'],
  bactrim: ['Sulfamethoxazole', 'Trimethoprim'],
  unasyn: ['Ampicillin', 'Sulbactam'],
  rivotril: ['Clonazepam'],
  xanax: ['Alprazolam'],
  prozac: ['Fluoxetine'],
  zoloft: ['Sertraline'],
  lexapro: ['Escitalopram'],
  cipralex: ['Escitalopram'],
  seroxat: ['Paroxetine'],
  effexor: ['Venlafaxine'],
  cymbalta: ['Duloxetine'],
  risperdal: ['Risperidone'],
  seroquel: ['Quetiapine'],
  zyprexa: ['Olanzapine'],
  neurontin: ['Gabapentin'],
  lyrica: ['Pregabalin'],
  tegretol: ['Carbamazepine'],
  depakine: ['Valproic Acid'],
  keppra: ['Levetiracetam'],
  stilnox: ['Zolpidem'],
  coversyl: ['Perindopril'],
  tritace: ['Ramipril'],
  diovan: ['Valsartan'],
  aprovel: ['Irbesartan'],
  cozaar: ['Losartan'],
  concor: ['Bisoprolol'],
  tenormin: ['Atenolol'],
  lopressor: ['Metoprolol'],
  dilatrend: ['Carvedilol'],
  norvasc: ['Amlodipine'],
  adalat: ['Nifedipine'],
  lantus: ['Insulin Glargine'],
  humalog: ['Insulin Lispro'],
  novorapid: ['Insulin Aspart'],
  euthyrox: ['Levothyroxine'],
  clarityn: ['Loratadine'],
  aerius: ['Desloratadine'],
  telfast: ['Fexofenadine'],
  singulair: ['Montelukast'],
  flutide: ['Fluticasone'],
  pulmicort: ['Budesonide'],
  atrovent: ['Ipratropium'],
  motilium: ['Domperidone'],
  primperan: ['Metoclopramide'],
  buscopan: ['Hyoscine Butylbromide'],
  duspatalin: ['Mebeverine'],
  duphalac: ['Lactulose'],
  dulcolax: ['Bisacodyl'],
  maalox: ['Aluminium Hydroxide', 'Magnesium Hydroxide'],
  novalgin: ['Metamizole'],
  ponstan: ['Mefenamic Acid'],
  apranax: ['Naproxen'],
  tramal: ['Tramadol'],
  solpadeine: ['Paracetamol', 'Codeine'],
  fucidin: ['Fusidic Acid'],
  canesten: ['Clotrimazole'],
  lamisil: ['Terbinafine'],
  bactroban: ['Mupirocin'],
  betnovate: ['Betamethasone'],
  adol: ['Paracetamol'],
  fevadol: ['Paracetamol'],
  amoclan: ['Amoxicillin', 'Clavulanic Acid'],
  julmentin: ['Amoxicillin', 'Clavulanic Acid'],
  curam: ['Amoxicillin', 'Clavulanic Acid'],
  zofran: ['Ondansetron'],
  dalacin: ['Clindamycin'],
  diclogesic: ['Diclofenac'],
  olfen: ['Diclofenac'],
  rofenac: ['Diclofenac'],
  esopole: ['Esomeprazole'],
  gasec: ['Omeprazole'],
  klacid: ['Clarithromycin'],
  lamictal: ['Lamotrigine'],
  inhixa: ['Enoxaparin'],
  arbaval: ['Irbesartan', 'Hydrochlorothiazide'],
  sevikar: ['Amlodipine', 'Olmesartan'],
  exforge: ['Amlodipine', 'Valsartan'],
  zovirax: ['Acyclovir'],
  mounjaro: ['Tirzepatide'],
  betadine: ['Povidone-Iodine'],
  invega: ['Paliperidone'],
  locasone: ['Mometasone'],
  gaviscon: ['Sodium Alginate', 'Sodium Bicarbonate', 'Calcium Carbonate'],
  sevitense: ['Amlodipine', 'Perindopril'],
  calpol: ['Paracetamol'],
  dafalgan: ['Paracetamol'],
  doliprane: ['Paracetamol'],
  efferalgan: ['Paracetamol'],
  tempra: ['Paracetamol'],
  cetamol: ['Paracetamol'],
};

// Alternate names/salt forms for a material, matched like the canonical name.
const MATERIAL_ALIASES: Record<string, string[]> = {
  Paracetamol: ['acetaminophen'],
  Adrenaline: ['epinephrine'],
  Aspirin: ['acetylsalicylic'],
  'Clavulanic Acid': ['clavulanate'],
  'Cholecalciferol (Vitamin D3)': ['vitamin d3', 'cholecalciferol'],
  'Ferrous Sulfate': ['ferrous'],
  'Valproic Acid': ['valproate'],
  'Insulin Glargine': ['glargine'],
};

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const enPattern = (name: string) => new RegExp(`(?<![a-z])${escapeRegExp(name.toLowerCase())}(?![a-z])`);

interface MatchedMaterial {
  materialId: number;
  position: number;
  source: 'pharma-text' | 'name' | 'brand-alias';
}

const STRENGTH_RE = /(\d+(?:\.\d+)?)\s*(mg\/5ml|mg\/ml|mcg|mg|g|ml|%|iu)\b/gi;

function parseStrengths(text: string): Array<{ value: number; unit: string }> {
  const out: Array<{ value: number; unit: string }> = [];
  for (const m of text.matchAll(STRENGTH_RE)) {
    out.push({ value: Number(m[1]), unit: m[2].toLowerCase() });
  }
  return out;
}

async function main() {
  const materials = await prisma.scientificMaterial.findMany({
    select: { materialId: true, nameEn: true, nameAr: true },
  });
  const byNameEn = new Map(materials.map((m) => [m.nameEn.toLowerCase(), m]));
  const matchers = materials.map((m) => ({
    materialId: m.materialId,
    enPatterns: [m.nameEn, ...(MATERIAL_ALIASES[m.nameEn] ?? [])].map(enPattern),
    nameAr: m.nameAr,
  }));

  const items = await prisma.item.findMany({
    select: {
      id: true, nameEn: true, nameAr: true, activeIngredient: true, genericName: true, strength: true,
    },
  });
  console.log(`Loaded ${items.length} items, ${materials.length} materials. Mode: ${WRITE ? 'WRITE' : 'DRY-RUN'}`);

  const proposals: Array<{
    itemId: bigint;
    itemName: string;
    links: Array<{ materialId: number; strengthValue: number | null; strengthUnit: string | null; sequence: number }>;
    sources: string[];
  }> = [];
  const bySource = { 'pharma-text': 0, name: 0, 'brand-alias': 0 };
  let itemsMatched = 0;

  for (const item of items) {
    const pharmaText = [item.activeIngredient, item.genericName]
      .filter((t): t is string => !!t && t.trim() !== '' && t.trim().toLowerCase() !== 'none')
      .join(' · ')
      .toLowerCase();
    const nameEnLower = item.nameEn.toLowerCase();
    const matched = new Map<number, MatchedMaterial>();

    const consider = (materialId: number, position: number, source: MatchedMaterial['source']) => {
      const prev = matched.get(materialId);
      const rank = (s: MatchedMaterial['source']) => (s === 'pharma-text' ? 0 : s === 'brand-alias' ? 1 : 2);
      if (!prev || rank(source) < rank(prev.source) || (rank(source) === rank(prev.source) && position < prev.position)) {
        matched.set(materialId, { materialId, position, source });
      }
    };

    const firstHit = (patterns: RegExp[], text: string): number => {
      let best = -1;
      for (const p of patterns) {
        p.lastIndex = 0;
        const at = p.exec(text)?.index;
        if (at !== undefined && at >= 0 && (best < 0 || at < best)) best = at;
      }
      return best;
    };
    for (const m of matchers) {
      if (pharmaText) {
        const at = firstHit(m.enPatterns, pharmaText);
        if (at >= 0) consider(m.materialId, at, 'pharma-text');
      }
      const nameAt = firstHit(m.enPatterns, nameEnLower);
      if (nameAt >= 0) consider(m.materialId, nameAt, 'name');
    }
    // Arabic names (exact inclusion; Arabic has no case/word-boundary casing to exploit).
    for (const m of materials) {
      const atEn = m.nameAr ? item.nameAr.indexOf(m.nameAr) : -1;
      if (atEn >= 0) consider(m.materialId, atEn, 'name');
    }
    // Curated brand aliases apply to the commercial name only, word-boundary matched so
    // e.g. 'adol' cannot fire inside 'MADOL' (tramadol) or 'tramal' inside 'TRAMADOL'.
    for (const [brand, materialNames] of Object.entries(BRAND_ALIASES)) {
      const at = enPattern(brand).exec(nameEnLower)?.index;
      if (at === undefined || at < 0) continue;
      for (const name of materialNames) {
        const mat = byNameEn.get(name.toLowerCase());
        if (mat) consider(mat.materialId, at, 'brand-alias');
      }
    }

    if (matched.size === 0) continue;
    itemsMatched += 1;

    const ordered = [...matched.values()].sort((a, b) => a.position - b.position);
    for (const m of ordered) bySource[m.source] += 1;

    // Strengths: only assign when the parsed count lines up exactly with the matched count.
    const strengthText = item.strength && item.strength.trim().toLowerCase() !== 'none' ? item.strength : item.nameEn;
    const strengths = parseStrengths(strengthText);
    const links = ordered.map((m, i) => {
      const s = strengths.length === ordered.length ? strengths[i] : undefined;
      return {
        materialId: m.materialId,
        strengthValue: s ? s.value : null,
        strengthUnit: s ? s.unit : null,
        sequence: i,
      };
    });
    proposals.push({ itemId: item.id, itemName: item.nameEn, links, sources: ordered.map((m) => m.source) });
  }

  console.log(`Items matched: ${itemsMatched} | links proposed: ${proposals.reduce((n, p) => n + p.links.length, 0)}`);
  console.log(`By source: pharma-text=${bySource['pharma-text']} name=${bySource.name} brand-alias=${bySource['brand-alias']}`);
  console.log('Sample proposals:');
  for (const p of proposals.slice(0, 8)) {
    console.log(`  ${p.itemName} -> ${p.links.map((l) => `#${l.materialId}${l.strengthValue != null ? ` ${l.strengthValue}${l.strengthUnit}` : ''}`).join(', ')}`);
  }

  if (!WRITE) {
    console.log('Dry-run only - pass --write to insert the links.');
    await prisma.$disconnect();
    return;
  }

  let created = 0;
  let existing = 0;
  for (const proposal of proposals) {
    for (const link of proposal.links) {
      const found = await prisma.itemScientificMaterial.findUnique({
        where: { itemId_materialId: { itemId: proposal.itemId, materialId: link.materialId } },
        select: { itemId: true },
      });
      if (found) { existing += 1; continue; }
      await prisma.itemScientificMaterial.create({
        data: {
          itemId: proposal.itemId,
          materialId: link.materialId,
          strengthValue: link.strengthValue,
          strengthUnit: link.strengthUnit,
          sequence: link.sequence,
          createdBy: 'auto-map',
        },
      });
      created += 1;
    }
  }
  try {
    await prisma.$executeRaw`UPDATE [dbo].[CatalogueVersion] SET [Version] = [Version] + 1 WHERE [Id] = 1`;
  } catch { /* fallback fingerprint still changes with the writes */ }
  console.log(`Written: ${created} links created, ${existing} already existed. Junction total: ${await prisma.itemScientificMaterial.count()}`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exitCode = 1;
});
