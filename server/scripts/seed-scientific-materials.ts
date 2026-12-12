// Seed common scientific materials (active ingredients) into dbo.ScientificMaterials so the
// master has realistic rows to pick from and test with. Idempotent: a material whose English
// name already exists is skipped, and codes continue the SCI-#### sequence in use.
// Run from server/:  npx tsx scripts/seed-scientific-materials.ts
import { prisma } from '../src/db/prisma.js';
import { nextMasterCode } from '../src/routes/masterHelpers.js';

const MATERIALS: Array<{ nameEn: string; nameAr: string; description: string }> = [
  { nameEn: 'Paracetamol', nameAr: 'باراسيتامول', description: 'Pain reliever and fever reducer' },
  { nameEn: 'Ibuprofen', nameAr: 'إيبوبروفين', description: 'NSAID pain reliever and anti-inflammatory' },
  { nameEn: 'Aspirin', nameAr: 'أسبرين', description: 'NSAID; antiplatelet at low dose' },
  { nameEn: 'Diclofenac', nameAr: 'ديكلوفيناك', description: 'NSAID pain reliever and anti-inflammatory' },
  { nameEn: 'Amoxicillin', nameAr: 'أموكسيسيلين', description: 'Beta-lactam antibiotic' },
  { nameEn: 'Clavulanic Acid', nameAr: 'حمض الكلافولانيك', description: 'Beta-lactamase inhibitor (with amoxicillin)' },
  { nameEn: 'Azithromycin', nameAr: 'أزيثروميسين', description: 'Macrolide antibiotic' },
  { nameEn: 'Ciprofloxacin', nameAr: 'سيبروفلوكساسين', description: 'Fluoroquinolone antibiotic' },
  { nameEn: 'Metronidazole', nameAr: 'ميترونيدازول', description: 'Antiprotozoal and antibacterial' },
  { nameEn: 'Cetirizine', nameAr: 'سيتريزين', description: 'Antihistamine for allergy' },
  { nameEn: 'Loratadine', nameAr: 'لوراتادين', description: 'Antihistamine for allergy' },
  { nameEn: 'Omeprazole', nameAr: 'أوميبرازول', description: 'Proton-pump inhibitor for acid reflux' },
  { nameEn: 'Pantoprazole', nameAr: 'بانتوبرازول', description: 'Proton-pump inhibitor for acid reflux' },
  { nameEn: 'Metformin', nameAr: 'ميتفورمين', description: 'First-line treatment for type 2 diabetes' },
  { nameEn: 'Glimepiride', nameAr: 'غليميبيريد', description: 'Sulfonylurea for type 2 diabetes' },
  { nameEn: 'Insulin Glargine', nameAr: 'إنسولين غلارجين', description: 'Long-acting insulin' },
  { nameEn: 'Atorvastatin', nameAr: 'أتورفاستاتين', description: 'Statin for high cholesterol' },
  { nameEn: 'Rosuvastatin', nameAr: 'روسوفاستاتين', description: 'Statin for high cholesterol' },
  { nameEn: 'Amlodipine', nameAr: 'أملوديبين', description: 'Calcium-channel blocker for hypertension' },
  { nameEn: 'Losartan', nameAr: 'لوسارتان', description: 'Angiotensin receptor blocker for hypertension' },
  { nameEn: 'Salbutamol', nameAr: 'سالبوتامول', description: 'Bronchodilator for asthma' },
  { nameEn: 'Prednisolone', nameAr: 'بريدنيزولون', description: 'Corticosteroid anti-inflammatory' },
  { nameEn: 'Hydrocortisone', nameAr: 'هيدروكورتيزون', description: 'Corticosteroid anti-inflammatory' },
  { nameEn: 'Dextromethorphan', nameAr: 'ديكستروميثورفان', description: 'Cough suppressant' },
  { nameEn: 'Cholecalciferol (Vitamin D3)', nameAr: 'فيتامين د3 (كوليكالسيفيرول)', description: 'Vitamin D supplement' },
  // Second batch: the other ingredients a Saudi pharmacy catalogue hits every day.
  { nameEn: 'Naproxen', nameAr: 'نابروكسين', description: 'NSAID pain reliever and anti-inflammatory' },
  { nameEn: 'Ketoprofen', nameAr: 'كيتوبروفين', description: 'NSAID pain reliever and anti-inflammatory' },
  { nameEn: 'Celecoxib', nameAr: 'سيليكوكسيب', description: 'COX-2 NSAID pain reliever' },
  { nameEn: 'Tramadol', nameAr: 'ترامادول', description: 'Opioid pain reliever' },
  { nameEn: 'Cefuroxime', nameAr: 'سيفوروكسيم', description: 'Cephalosporin antibiotic' },
  { nameEn: 'Ceftriaxone', nameAr: 'سيفترياكسون', description: 'Cephalosporin antibiotic (injectable)' },
  { nameEn: 'Levofloxacin', nameAr: 'ليفوفلوكساسين', description: 'Fluoroquinolone antibiotic' },
  { nameEn: 'Doxycycline', nameAr: 'دوكسيسيكلين', description: 'Tetracycline antibiotic' },
  { nameEn: 'Clarithromycin', nameAr: 'كلاريثروميسين', description: 'Macrolide antibiotic' },
  { nameEn: 'Fluconazole', nameAr: 'فلوكونازول', description: 'Antifungal' },
  { nameEn: 'Acyclovir', nameAr: 'أسيكلوفير', description: 'Antiviral for herpes infections' },
  { nameEn: 'Oseltamivir', nameAr: 'أوسيلتاميفير', description: 'Antiviral for influenza' },
  { nameEn: 'Fexofenadine', nameAr: 'فيكسوفينادين', description: 'Antihistamine for allergy' },
  { nameEn: 'Desloratadine', nameAr: 'ديسلوراتادين', description: 'Antihistamine for allergy' },
  { nameEn: 'Montelukast', nameAr: 'مونتلوكاست', description: 'Leukotriene modifier for asthma' },
  { nameEn: 'Budesonide', nameAr: 'بوديسونيد', description: 'Inhaled corticosteroid for asthma' },
  { nameEn: 'Fluticasone', nameAr: 'فلوتيكازون', description: 'Inhaled/nasal corticosteroid' },
  { nameEn: 'Beclometasone', nameAr: 'بيكلوميثازون', description: 'Inhaled corticosteroid for asthma' },
  { nameEn: 'Gliclazide', nameAr: 'غليكلازيد', description: 'Sulfonylurea for type 2 diabetes' },
  { nameEn: 'Sitagliptin', nameAr: 'سيتاغليبتين', description: 'DPP-4 inhibitor for type 2 diabetes' },
  { nameEn: 'Empagliflozin', nameAr: 'إمباغليفلوزين', description: 'SGLT2 inhibitor for type 2 diabetes' },
  { nameEn: 'Simvastatin', nameAr: 'سيمفاستاتين', description: 'Statin for high cholesterol' },
  { nameEn: 'Fenofibrate', nameAr: 'فينوفايبرات', description: 'Fibrate for high triglycerides' },
  { nameEn: 'Carvedilol', nameAr: 'كارفيديلول', description: 'Beta blocker for hypertension and heart failure' },
  { nameEn: 'Metoprolol', nameAr: 'ميتوبرولول', description: 'Beta blocker for hypertension' },
  { nameEn: 'Atenolol', nameAr: 'أتينولول', description: 'Beta blocker for hypertension' },
  { nameEn: 'Valsartan', nameAr: 'فالسارتان', description: 'Angiotensin receptor blocker for hypertension' },
  { nameEn: 'Enalapril', nameAr: 'إنالابريل', description: 'ACE inhibitor for hypertension' },
  { nameEn: 'Ramipril', nameAr: 'راميبريل', description: 'ACE inhibitor for hypertension' },
  { nameEn: 'Furosemide', nameAr: 'فوروسيميد', description: 'Loop diuretic' },
  { nameEn: 'Hydrochlorothiazide', nameAr: 'هيدروكلوروثيازيد', description: 'Thiazide diuretic for hypertension' },
  { nameEn: 'Spironolactone', nameAr: 'سبيرونولاكتون', description: 'Potassium-sparing diuretic' },
  { nameEn: 'Gabapentin', nameAr: 'غابابنتين', description: 'Nerve pain and seizure medicine' },
  { nameEn: 'Pregabalin', nameAr: 'بريغابالين', description: 'Nerve pain and seizure medicine' },
  { nameEn: 'Sertraline', nameAr: 'سيرترالين', description: 'SSRI antidepressant' },
  { nameEn: 'Escitalopram', nameAr: 'إسيتالوبرام', description: 'SSRI antidepressant' },
  { nameEn: 'Fluoxetine', nameAr: 'فلوكسيتين', description: 'SSRI antidepressant' },
  { nameEn: 'Alprazolam', nameAr: 'ألبرازولام', description: 'Benzodiazepine for anxiety' },
  { nameEn: 'Clonazepam', nameAr: 'كلونازيبام', description: 'Benzodiazepine for anxiety and seizures' },
  { nameEn: 'Zolpidem', nameAr: 'زولبيديم', description: 'Sleep medicine' },
  { nameEn: 'Domperidone', nameAr: 'دومبيريدون', description: 'Anti-nausea medicine' },
  { nameEn: 'Ondansetron', nameAr: 'أوندانسيترون', description: 'Anti-nausea medicine' },
  { nameEn: 'Metoclopramide', nameAr: 'ميتوكلوبراميد', description: 'Anti-nausea and prokinetic medicine' },
  { nameEn: 'Hyoscine Butylbromide', nameAr: 'هيوسين بوتيل بروميد', description: 'Antispasmodic for abdominal cramps' },
  { nameEn: 'Mebeverine', nameAr: 'ميبيفيرين', description: 'Antispasmodic for irritable bowel syndrome' },
  { nameEn: 'Lactulose', nameAr: 'لاكتولوز', description: 'Osmotic laxative' },
  { nameEn: 'Bisacodyl', nameAr: 'بيساكوديل', description: 'Stimulant laxative' },
  { nameEn: 'Ferrous Sulfate', nameAr: 'كبريتات الحديدوز', description: 'Iron supplement' },
  { nameEn: 'Folic Acid', nameAr: 'حمض الفوليك', description: 'Vitamin B9 supplement' },
  { nameEn: 'Cyanocobalamin (Vitamin B12)', nameAr: 'فيتامين ب12 (سيانوكوبالامين)', description: 'Vitamin B12 supplement' },
  { nameEn: 'Calcium Carbonate', nameAr: 'كربونات الكالسيوم', description: 'Calcium supplement and antacid' },
  { nameEn: 'Mupirocin', nameAr: 'موبيروسين', description: 'Topical antibiotic' },
  { nameEn: 'Fusidic Acid', nameAr: 'حمض الفوسيديك', description: 'Topical antibiotic' },
  { nameEn: 'Clotrimazole', nameAr: 'كلوتريمازول', description: 'Topical antifungal' },
  { nameEn: 'Terbinafine', nameAr: 'تيربينافين', description: 'Antifungal' },
  { nameEn: 'Betamethasone', nameAr: 'بيتاميثازون', description: 'Corticosteroid anti-inflammatory' },
  { nameEn: 'Zinc Oxide', nameAr: 'أكسيد الزنك', description: 'Topical skin protectant' },
  // Third batch: cross-checked against the WHO Model List of Essential Medicines.
  { nameEn: 'Morphine', nameAr: 'مورفين', description: 'Opioid pain reliever' },
  { nameEn: 'Codeine', nameAr: 'كودايين', description: 'Opioid pain reliever and cough suppressant' },
  { nameEn: 'Lidocaine', nameAr: 'ليدوكايين', description: 'Local anaesthetic' },
  { nameEn: 'Adrenaline', nameAr: 'أدرينالين', description: 'Epinephrine; anaphylaxis and resuscitation' },
  { nameEn: 'Atropine', nameAr: 'أتروبين', description: 'Anticholinergic for bradycardia and poisoning' },
  { nameEn: 'Midazolam', nameAr: 'ميدازولام', description: 'Benzodiazepine sedative' },
  { nameEn: 'Diazepam', nameAr: 'ديازيبام', description: 'Benzodiazepine for anxiety and seizures' },
  { nameEn: 'Lorazepam', nameAr: 'لورازيبام', description: 'Benzodiazepine for anxiety and seizures' },
  { nameEn: 'Haloperidol', nameAr: 'هالوبيريدول', description: 'Antipsychotic' },
  { nameEn: 'Chlorpromazine', nameAr: 'كلوربرومازين', description: 'Antipsychotic' },
  { nameEn: 'Amitriptyline', nameAr: 'أميتريبتيلين', description: 'Tricyclic antidepressant' },
  { nameEn: 'Carbamazepine', nameAr: 'كاربامازيبين', description: 'Antiseizure medicine' },
  { nameEn: 'Phenytoin', nameAr: 'فينيتوين', description: 'Antiseizure medicine' },
  { nameEn: 'Valproic Acid', nameAr: 'حمض الفالبرويك', description: 'Antiseizure and mood medicine' },
  { nameEn: 'Levetiracetam', nameAr: 'ليفيتيراسيتام', description: 'Antiseizure medicine' },
  { nameEn: 'Lamotrigine', nameAr: 'لاموتريجين', description: 'Antiseizure medicine' },
  { nameEn: 'Sumatriptan', nameAr: 'سوماتريبتان', description: 'Migraine treatment' },
  { nameEn: 'Methotrexate', nameAr: 'ميثوتريكسات', description: 'Immunosuppressant and chemotherapy' },
  { nameEn: 'Tamoxifen', nameAr: 'تاموكسيفين', description: 'Breast cancer hormone therapy' },
  { nameEn: 'Heparin', nameAr: 'هيبارين', description: 'Anticoagulant' },
  { nameEn: 'Warfarin', nameAr: 'وارفارين', description: 'Anticoagulant' },
  { nameEn: 'Clopidogrel', nameAr: 'كلوبيدوغريل', description: 'Antiplatelet medicine' },
  { nameEn: 'Digoxin', nameAr: 'ديجوكسين', description: 'Heart failure and rate control' },
  { nameEn: 'Amiodarone', nameAr: 'أميودارون', description: 'Antiarrhythmic medicine' },
  { nameEn: 'Verapamil', nameAr: 'فيراباميل', description: 'Calcium-channel blocker' },
  { nameEn: 'Levothyroxine', nameAr: 'ليفوثيروكسين', description: 'Thyroid hormone replacement' },
  { nameEn: 'Prednisone', nameAr: 'بريدنيزون', description: 'Corticosteroid anti-inflammatory' },
  { nameEn: 'Dexamethasone', nameAr: 'ديكساميثازون', description: 'Corticosteroid anti-inflammatory' },
  { nameEn: 'Methylprednisolone', nameAr: 'ميثيل بريدنيزولون', description: 'Corticosteroid anti-inflammatory' },
  { nameEn: 'Chlorhexidine', nameAr: 'كلورهيكسيدين', description: 'Topical antiseptic' },
  { nameEn: 'Itraconazole', nameAr: 'إيتراكونازول', description: 'Antifungal' },
  { nameEn: 'Erythromycin', nameAr: 'إريثروميسين', description: 'Macrolide antibiotic' },
  { nameEn: 'Gentamicin', nameAr: 'جنتاميسين', description: 'Aminoglycoside antibiotic' },
  { nameEn: 'Vancomycin', nameAr: 'فانكوميسين', description: 'Glycopeptide antibiotic' },
  { nameEn: 'Albendazole', nameAr: 'ألبيندازول', description: 'Intestinal worm treatment' },
  { nameEn: 'Mebendazole', nameAr: 'ميبيندازول', description: 'Intestinal worm treatment' },
  { nameEn: 'Loperamide', nameAr: 'لوبيراميد', description: 'Antidiarrhoeal medicine' },
  { nameEn: 'Acetylcysteine', nameAr: 'أسيتيل سيستئين', description: 'Mucolytic and paracetamol overdose antidote' },
  { nameEn: 'Ipratropium', nameAr: 'إبراتروبيوم', description: 'Inhaled anticholinergic bronchodilator' },
  { nameEn: 'Tiotropium', nameAr: 'تيوتروبيوم', description: 'Inhaled anticholinergic for COPD' },
  { nameEn: 'Glucagon', nameAr: 'غلوكاغون', description: 'Treatment for severe hypoglycaemia' },
  // Fourth batch: ingredients behind the commonest retail brands (for auto-mapping).
  { nameEn: 'Esomeprazole', nameAr: 'إيسوميبرازول', description: 'Proton-pump inhibitor for acid reflux' },
  { nameEn: 'Rabeprazole', nameAr: 'رابيبرازول', description: 'Proton-pump inhibitor for acid reflux' },
  { nameEn: 'Cefixime', nameAr: 'سيفيكسيم', description: 'Cephalosporin antibiotic' },
  { nameEn: 'Cephalexin', nameAr: 'سيفالكسين', description: 'Cephalosporin antibiotic' },
  { nameEn: 'Ampicillin', nameAr: 'أمبيسيلين', description: 'Beta-lactam antibiotic' },
  { nameEn: 'Sulbactam', nameAr: 'سولباكتام', description: 'Beta-lactamase inhibitor (with ampicillin)' },
  { nameEn: 'Sulfamethoxazole', nameAr: 'سلفاميثوكسازول', description: 'Sulfonamide antibiotic (with trimethoprim)' },
  { nameEn: 'Trimethoprim', nameAr: 'تريميثوبريم', description: 'Antibiotic (with sulfamethoxazole)' },
  { nameEn: 'Perindopril', nameAr: 'بيريندوبريل', description: 'ACE inhibitor for hypertension' },
  { nameEn: 'Irbesartan', nameAr: 'إيربيسارتان', description: 'Angiotensin receptor blocker for hypertension' },
  { nameEn: 'Bisoprolol', nameAr: 'بيسوبرولول', description: 'Beta blocker for hypertension and heart failure' },
  { nameEn: 'Nifedipine', nameAr: 'نيفيديبين', description: 'Calcium-channel blocker for angina and hypertension' },
  { nameEn: 'Paroxetine', nameAr: 'باروكسيتين', description: 'SSRI antidepressant' },
  { nameEn: 'Venlafaxine', nameAr: 'فينلافاكسين', description: 'SNRI antidepressant' },
  { nameEn: 'Duloxetine', nameAr: 'دولوكسيتين', description: 'SNRI antidepressant and nerve-pain medicine' },
  { nameEn: 'Risperidone', nameAr: 'ريسبيريدون', description: 'Antipsychotic' },
  { nameEn: 'Quetiapine', nameAr: 'كيتيابين', description: 'Antipsychotic' },
  { nameEn: 'Olanzapine', nameAr: 'أولانزابين', description: 'Antipsychotic' },
  { nameEn: 'Metamizole', nameAr: 'ميتاميزول', description: 'Pain reliever and fever reducer' },
  { nameEn: 'Mefenamic Acid', nameAr: 'حمض الميفيناميك', description: 'NSAID pain reliever' },
  { nameEn: 'Insulin Aspart', nameAr: 'إنسولين أسبارت', description: 'Rapid-acting insulin' },
  { nameEn: 'Insulin Lispro', nameAr: 'إنسولين ليسبرو', description: 'Rapid-acting insulin' },
  { nameEn: 'Terbutaline', nameAr: 'تيربوتالين', description: 'Bronchodilator for asthma' },
  { nameEn: 'Melatonin', nameAr: 'ميلاتونين', description: 'Sleep hormone supplement' },
  { nameEn: 'Aluminium Hydroxide', nameAr: 'هيدروكسيد الألومنيوم', description: 'Antacid' },
  { nameEn: 'Magnesium Hydroxide', nameAr: 'هيدروكسيد المغنيسيوم', description: 'Antacid and laxative' },
  // Fifth batch: ingredients behind the unmatched Drug-category brands in the live catalogue.
  { nameEn: 'Povidone-Iodine', nameAr: 'بوفيدون يود', description: 'Topical antiseptic' },
  { nameEn: 'Tirzepatide', nameAr: 'تيرزيباتيد', description: 'GLP-1/GIP medicine for type 2 diabetes and obesity' },
  { nameEn: 'Clindamycin', nameAr: 'كلينداميسين', description: 'Antibiotic' },
  { nameEn: 'Enoxaparin', nameAr: 'إينوكسابارين', description: 'Anticoagulant (injectable heparin)' },
  { nameEn: 'Paliperidone', nameAr: 'باليبيريدون', description: 'Antipsychotic' },
  { nameEn: 'Olmesartan', nameAr: 'أولميسارتان', description: 'Angiotensin receptor blocker for hypertension' },
  // Sixth batch: ingredients behind the remaining unmatched Drug-category brands.
  { nameEn: 'Mometasone', nameAr: 'موميتازون', description: 'Corticosteroid anti-inflammatory (topical/nasal)' },
  { nameEn: 'Sodium Alginate', nameAr: 'ألجينات الصوديوم', description: 'Alginate raft former for reflux (with bicarbonate/carbonate)' },
  { nameEn: 'Sodium Bicarbonate', nameAr: 'بيكربونات الصوديوم', description: 'Antacid' },
];

async function main() {
  const codes = (await prisma.scientificMaterial.findMany({ select: { materialCode: true } }))
    .map((row) => row.materialCode);
  let created = 0;
  let skipped = 0;
  for (const material of MATERIALS) {
    const existing = await prisma.scientificMaterial.findFirst({
      where: { nameEn: { equals: material.nameEn } },
      select: { materialId: true, materialCode: true },
    });
    if (existing) {
      skipped += 1;
      console.log(`skip  ${existing.materialCode} ${material.nameEn} (already exists)`);
      continue;
    }
    const code = nextMasterCode(codes, 'SCI-', 4);
    codes.push(code);
    const row = await prisma.scientificMaterial.create({
      data: { materialCode: code, ...material, isActive: true },
      select: { materialCode: true, nameEn: true },
    });
    created += 1;
    console.log(`added ${row.materialCode} ${row.nameEn}`);
  }
  const total = await prisma.scientificMaterial.count();
  console.log(`Done: ${created} created, ${skipped} skipped, ${total} materials in table.`);

  // Sample links so the junction + POS material search can be exercised immediately.
  // Keyed by item barcode (seeded catalogue items); skipped silently when the item or
  // material is absent. Remove them any time from the Item Master form.
  const SAMPLE_LINKS = [
    { barcode: '6281007320014', materialNameEn: 'Paracetamol', strengthValue: 500, strengthUnit: 'mg' },
    { barcode: '6281007320021', materialNameEn: 'Amoxicillin', strengthValue: 125, strengthUnit: 'mg/5ml' },
  ];
  for (const sample of SAMPLE_LINKS) {
    const item = await prisma.item.findFirst({ where: { barcode: sample.barcode }, select: { id: true, nameEn: true } });
    const material = await prisma.scientificMaterial.findFirst({
      where: { nameEn: { equals: sample.materialNameEn } }, select: { materialId: true },
    });
    if (!item || !material) {
      console.log(`link skip ${sample.barcode} -> ${sample.materialNameEn} (item or material not found)`);
      continue;
    }
    await prisma.itemScientificMaterial.upsert({
      where: { itemId_materialId: { itemId: item.id, materialId: material.materialId } },
      update: { strengthValue: sample.strengthValue, strengthUnit: sample.strengthUnit, sequence: 0 },
      create: {
        itemId: item.id, materialId: material.materialId,
        strengthValue: sample.strengthValue, strengthUnit: sample.strengthUnit, sequence: 0,
      },
    });
    console.log(`linked ${item.nameEn} -> ${sample.materialNameEn} ${sample.strengthValue} ${sample.strengthUnit}`);
  }
  console.log(`ItemScientificMaterials links in table: ${await prisma.itemScientificMaterial.count()}`);
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
