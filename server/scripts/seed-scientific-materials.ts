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
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
