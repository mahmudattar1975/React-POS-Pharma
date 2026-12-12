// Offline fallback copy of dbo.ScientificMaterials (same pattern as seedBrands /
// seedManufacturers): keeps the Masters tab and the item form's material picker usable
// before the boot sync lands or while the server is unreachable. SQL remains authoritative -
// App.tsx replaces this list after every successful sync. Generated from the seeded dev DB
// (server/scripts/seed-scientific-materials.ts, SCI-0001.. codes are stable identities).
import type { ScientificMaterial } from '../types/scientificMaterial';

export const seedScientificMaterials: ScientificMaterial[] = [
  {
    "materialId": 1,
    "materialCode": "SCI-0001",
    "nameEn": "Paracetamol",
    "nameAr": "باراسيتامول",
    "description": "Pain reliever and fever reducer",
    "isActive": true
  },
  {
    "materialId": 2,
    "materialCode": "SCI-0002",
    "nameEn": "Ibuprofen",
    "nameAr": "إيبوبروفين",
    "description": "NSAID pain reliever and anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 3,
    "materialCode": "SCI-0003",
    "nameEn": "Aspirin",
    "nameAr": "أسبرين",
    "description": "NSAID; antiplatelet at low dose",
    "isActive": true
  },
  {
    "materialId": 4,
    "materialCode": "SCI-0004",
    "nameEn": "Diclofenac",
    "nameAr": "ديكلوفيناك",
    "description": "NSAID pain reliever and anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 5,
    "materialCode": "SCI-0005",
    "nameEn": "Amoxicillin",
    "nameAr": "أموكسيسيلين",
    "description": "Beta-lactam antibiotic",
    "isActive": true
  },
  {
    "materialId": 6,
    "materialCode": "SCI-0006",
    "nameEn": "Clavulanic Acid",
    "nameAr": "حمض الكلافولانيك",
    "description": "Beta-lactamase inhibitor (with amoxicillin)",
    "isActive": true
  },
  {
    "materialId": 7,
    "materialCode": "SCI-0007",
    "nameEn": "Azithromycin",
    "nameAr": "أزيثروميسين",
    "description": "Macrolide antibiotic",
    "isActive": true
  },
  {
    "materialId": 8,
    "materialCode": "SCI-0008",
    "nameEn": "Ciprofloxacin",
    "nameAr": "سيبروفلوكساسين",
    "description": "Fluoroquinolone antibiotic",
    "isActive": true
  },
  {
    "materialId": 9,
    "materialCode": "SCI-0009",
    "nameEn": "Metronidazole",
    "nameAr": "ميترونيدازول",
    "description": "Antiprotozoal and antibacterial",
    "isActive": true
  },
  {
    "materialId": 10,
    "materialCode": "SCI-0010",
    "nameEn": "Cetirizine",
    "nameAr": "سيتريزين",
    "description": "Antihistamine for allergy",
    "isActive": true
  },
  {
    "materialId": 11,
    "materialCode": "SCI-0011",
    "nameEn": "Loratadine",
    "nameAr": "لوراتادين",
    "description": "Antihistamine for allergy",
    "isActive": true
  },
  {
    "materialId": 12,
    "materialCode": "SCI-0012",
    "nameEn": "Omeprazole",
    "nameAr": "أوميبرازول",
    "description": "Proton-pump inhibitor for acid reflux",
    "isActive": true
  },
  {
    "materialId": 13,
    "materialCode": "SCI-0013",
    "nameEn": "Pantoprazole",
    "nameAr": "بانتوبرازول",
    "description": "Proton-pump inhibitor for acid reflux",
    "isActive": true
  },
  {
    "materialId": 14,
    "materialCode": "SCI-0014",
    "nameEn": "Metformin",
    "nameAr": "ميتفورمين",
    "description": "First-line treatment for type 2 diabetes",
    "isActive": true
  },
  {
    "materialId": 15,
    "materialCode": "SCI-0015",
    "nameEn": "Glimepiride",
    "nameAr": "غليميبيريد",
    "description": "Sulfonylurea for type 2 diabetes",
    "isActive": true
  },
  {
    "materialId": 16,
    "materialCode": "SCI-0016",
    "nameEn": "Insulin Glargine",
    "nameAr": "إنسولين غلارجين",
    "description": "Long-acting insulin",
    "isActive": true
  },
  {
    "materialId": 17,
    "materialCode": "SCI-0017",
    "nameEn": "Atorvastatin",
    "nameAr": "أتورفاستاتين",
    "description": "Statin for high cholesterol",
    "isActive": true
  },
  {
    "materialId": 18,
    "materialCode": "SCI-0018",
    "nameEn": "Rosuvastatin",
    "nameAr": "روسوفاستاتين",
    "description": "Statin for high cholesterol",
    "isActive": true
  },
  {
    "materialId": 19,
    "materialCode": "SCI-0019",
    "nameEn": "Amlodipine",
    "nameAr": "أملوديبين",
    "description": "Calcium-channel blocker for hypertension",
    "isActive": true
  },
  {
    "materialId": 20,
    "materialCode": "SCI-0020",
    "nameEn": "Losartan",
    "nameAr": "لوسارتان",
    "description": "Angiotensin receptor blocker for hypertension",
    "isActive": true
  },
  {
    "materialId": 21,
    "materialCode": "SCI-0021",
    "nameEn": "Salbutamol",
    "nameAr": "سالبوتامول",
    "description": "Bronchodilator for asthma",
    "isActive": true
  },
  {
    "materialId": 22,
    "materialCode": "SCI-0022",
    "nameEn": "Prednisolone",
    "nameAr": "بريدنيزولون",
    "description": "Corticosteroid anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 23,
    "materialCode": "SCI-0023",
    "nameEn": "Hydrocortisone",
    "nameAr": "هيدروكورتيزون",
    "description": "Corticosteroid anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 24,
    "materialCode": "SCI-0024",
    "nameEn": "Dextromethorphan",
    "nameAr": "ديكستروميثورفان",
    "description": "Cough suppressant",
    "isActive": true
  },
  {
    "materialId": 25,
    "materialCode": "SCI-0025",
    "nameEn": "Cholecalciferol (Vitamin D3)",
    "nameAr": "فيتامين د3 (كوليكالسيفيرول)",
    "description": "Vitamin D supplement",
    "isActive": true
  },
  {
    "materialId": 26,
    "materialCode": "SCI-0026",
    "nameEn": "Naproxen",
    "nameAr": "نابروكسين",
    "description": "NSAID pain reliever and anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 27,
    "materialCode": "SCI-0027",
    "nameEn": "Ketoprofen",
    "nameAr": "كيتوبروفين",
    "description": "NSAID pain reliever and anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 28,
    "materialCode": "SCI-0028",
    "nameEn": "Celecoxib",
    "nameAr": "سيليكوكسيب",
    "description": "COX-2 NSAID pain reliever",
    "isActive": true
  },
  {
    "materialId": 29,
    "materialCode": "SCI-0029",
    "nameEn": "Tramadol",
    "nameAr": "ترامادول",
    "description": "Opioid pain reliever",
    "isActive": true
  },
  {
    "materialId": 30,
    "materialCode": "SCI-0030",
    "nameEn": "Cefuroxime",
    "nameAr": "سيفوروكسيم",
    "description": "Cephalosporin antibiotic",
    "isActive": true
  },
  {
    "materialId": 31,
    "materialCode": "SCI-0031",
    "nameEn": "Ceftriaxone",
    "nameAr": "سيفترياكسون",
    "description": "Cephalosporin antibiotic (injectable)",
    "isActive": true
  },
  {
    "materialId": 32,
    "materialCode": "SCI-0032",
    "nameEn": "Levofloxacin",
    "nameAr": "ليفوفلوكساسين",
    "description": "Fluoroquinolone antibiotic",
    "isActive": true
  },
  {
    "materialId": 33,
    "materialCode": "SCI-0033",
    "nameEn": "Doxycycline",
    "nameAr": "دوكسيسيكلين",
    "description": "Tetracycline antibiotic",
    "isActive": true
  },
  {
    "materialId": 34,
    "materialCode": "SCI-0034",
    "nameEn": "Clarithromycin",
    "nameAr": "كلاريثروميسين",
    "description": "Macrolide antibiotic",
    "isActive": true
  },
  {
    "materialId": 35,
    "materialCode": "SCI-0035",
    "nameEn": "Fluconazole",
    "nameAr": "فلوكونازول",
    "description": "Antifungal",
    "isActive": true
  },
  {
    "materialId": 36,
    "materialCode": "SCI-0036",
    "nameEn": "Acyclovir",
    "nameAr": "أسيكلوفير",
    "description": "Antiviral for herpes infections",
    "isActive": true
  },
  {
    "materialId": 37,
    "materialCode": "SCI-0037",
    "nameEn": "Oseltamivir",
    "nameAr": "أوسيلتاميفير",
    "description": "Antiviral for influenza",
    "isActive": true
  },
  {
    "materialId": 38,
    "materialCode": "SCI-0038",
    "nameEn": "Fexofenadine",
    "nameAr": "فيكسوفينادين",
    "description": "Antihistamine for allergy",
    "isActive": true
  },
  {
    "materialId": 39,
    "materialCode": "SCI-0039",
    "nameEn": "Desloratadine",
    "nameAr": "ديسلوراتادين",
    "description": "Antihistamine for allergy",
    "isActive": true
  },
  {
    "materialId": 40,
    "materialCode": "SCI-0040",
    "nameEn": "Montelukast",
    "nameAr": "مونتلوكاست",
    "description": "Leukotriene modifier for asthma",
    "isActive": true
  },
  {
    "materialId": 41,
    "materialCode": "SCI-0041",
    "nameEn": "Budesonide",
    "nameAr": "بوديسونيد",
    "description": "Inhaled corticosteroid for asthma",
    "isActive": true
  },
  {
    "materialId": 42,
    "materialCode": "SCI-0042",
    "nameEn": "Fluticasone",
    "nameAr": "فلوتيكازون",
    "description": "Inhaled/nasal corticosteroid",
    "isActive": true
  },
  {
    "materialId": 43,
    "materialCode": "SCI-0043",
    "nameEn": "Beclometasone",
    "nameAr": "بيكلوميثازون",
    "description": "Inhaled corticosteroid for asthma",
    "isActive": true
  },
  {
    "materialId": 44,
    "materialCode": "SCI-0044",
    "nameEn": "Gliclazide",
    "nameAr": "غليكلازيد",
    "description": "Sulfonylurea for type 2 diabetes",
    "isActive": true
  },
  {
    "materialId": 45,
    "materialCode": "SCI-0045",
    "nameEn": "Sitagliptin",
    "nameAr": "سيتاغليبتين",
    "description": "DPP-4 inhibitor for type 2 diabetes",
    "isActive": true
  },
  {
    "materialId": 46,
    "materialCode": "SCI-0046",
    "nameEn": "Empagliflozin",
    "nameAr": "إمباغليفلوزين",
    "description": "SGLT2 inhibitor for type 2 diabetes",
    "isActive": true
  },
  {
    "materialId": 47,
    "materialCode": "SCI-0047",
    "nameEn": "Simvastatin",
    "nameAr": "سيمفاستاتين",
    "description": "Statin for high cholesterol",
    "isActive": true
  },
  {
    "materialId": 48,
    "materialCode": "SCI-0048",
    "nameEn": "Fenofibrate",
    "nameAr": "فينوفايبرات",
    "description": "Fibrate for high triglycerides",
    "isActive": true
  },
  {
    "materialId": 49,
    "materialCode": "SCI-0049",
    "nameEn": "Carvedilol",
    "nameAr": "كارفيديلول",
    "description": "Beta blocker for hypertension and heart failure",
    "isActive": true
  },
  {
    "materialId": 50,
    "materialCode": "SCI-0050",
    "nameEn": "Metoprolol",
    "nameAr": "ميتوبرولول",
    "description": "Beta blocker for hypertension",
    "isActive": true
  },
  {
    "materialId": 51,
    "materialCode": "SCI-0051",
    "nameEn": "Atenolol",
    "nameAr": "أتينولول",
    "description": "Beta blocker for hypertension",
    "isActive": true
  },
  {
    "materialId": 52,
    "materialCode": "SCI-0052",
    "nameEn": "Valsartan",
    "nameAr": "فالسارتان",
    "description": "Angiotensin receptor blocker for hypertension",
    "isActive": true
  },
  {
    "materialId": 53,
    "materialCode": "SCI-0053",
    "nameEn": "Enalapril",
    "nameAr": "إنالابريل",
    "description": "ACE inhibitor for hypertension",
    "isActive": true
  },
  {
    "materialId": 54,
    "materialCode": "SCI-0054",
    "nameEn": "Ramipril",
    "nameAr": "راميبريل",
    "description": "ACE inhibitor for hypertension",
    "isActive": true
  },
  {
    "materialId": 55,
    "materialCode": "SCI-0055",
    "nameEn": "Furosemide",
    "nameAr": "فوروسيميد",
    "description": "Loop diuretic",
    "isActive": true
  },
  {
    "materialId": 56,
    "materialCode": "SCI-0056",
    "nameEn": "Hydrochlorothiazide",
    "nameAr": "هيدروكلوروثيازيد",
    "description": "Thiazide diuretic for hypertension",
    "isActive": true
  },
  {
    "materialId": 57,
    "materialCode": "SCI-0057",
    "nameEn": "Spironolactone",
    "nameAr": "سبيرونولاكتون",
    "description": "Potassium-sparing diuretic",
    "isActive": true
  },
  {
    "materialId": 58,
    "materialCode": "SCI-0058",
    "nameEn": "Gabapentin",
    "nameAr": "غابابنتين",
    "description": "Nerve pain and seizure medicine",
    "isActive": true
  },
  {
    "materialId": 59,
    "materialCode": "SCI-0059",
    "nameEn": "Pregabalin",
    "nameAr": "بريغابالين",
    "description": "Nerve pain and seizure medicine",
    "isActive": true
  },
  {
    "materialId": 60,
    "materialCode": "SCI-0060",
    "nameEn": "Sertraline",
    "nameAr": "سيرترالين",
    "description": "SSRI antidepressant",
    "isActive": true
  },
  {
    "materialId": 61,
    "materialCode": "SCI-0061",
    "nameEn": "Escitalopram",
    "nameAr": "إسيتالوبرام",
    "description": "SSRI antidepressant",
    "isActive": true
  },
  {
    "materialId": 62,
    "materialCode": "SCI-0062",
    "nameEn": "Fluoxetine",
    "nameAr": "فلوكسيتين",
    "description": "SSRI antidepressant",
    "isActive": true
  },
  {
    "materialId": 63,
    "materialCode": "SCI-0063",
    "nameEn": "Alprazolam",
    "nameAr": "ألبرازولام",
    "description": "Benzodiazepine for anxiety",
    "isActive": true
  },
  {
    "materialId": 64,
    "materialCode": "SCI-0064",
    "nameEn": "Clonazepam",
    "nameAr": "كلونازيبام",
    "description": "Benzodiazepine for anxiety and seizures",
    "isActive": true
  },
  {
    "materialId": 65,
    "materialCode": "SCI-0065",
    "nameEn": "Zolpidem",
    "nameAr": "زولبيديم",
    "description": "Sleep medicine",
    "isActive": true
  },
  {
    "materialId": 66,
    "materialCode": "SCI-0066",
    "nameEn": "Domperidone",
    "nameAr": "دومبيريدون",
    "description": "Anti-nausea medicine",
    "isActive": true
  },
  {
    "materialId": 67,
    "materialCode": "SCI-0067",
    "nameEn": "Ondansetron",
    "nameAr": "أوندانسيترون",
    "description": "Anti-nausea medicine",
    "isActive": true
  },
  {
    "materialId": 68,
    "materialCode": "SCI-0068",
    "nameEn": "Metoclopramide",
    "nameAr": "ميتوكلوبراميد",
    "description": "Anti-nausea and prokinetic medicine",
    "isActive": true
  },
  {
    "materialId": 69,
    "materialCode": "SCI-0069",
    "nameEn": "Hyoscine Butylbromide",
    "nameAr": "هيوسين بوتيل بروميد",
    "description": "Antispasmodic for abdominal cramps",
    "isActive": true
  },
  {
    "materialId": 70,
    "materialCode": "SCI-0070",
    "nameEn": "Mebeverine",
    "nameAr": "ميبيفيرين",
    "description": "Antispasmodic for irritable bowel syndrome",
    "isActive": true
  },
  {
    "materialId": 71,
    "materialCode": "SCI-0071",
    "nameEn": "Lactulose",
    "nameAr": "لاكتولوز",
    "description": "Osmotic laxative",
    "isActive": true
  },
  {
    "materialId": 72,
    "materialCode": "SCI-0072",
    "nameEn": "Bisacodyl",
    "nameAr": "بيساكوديل",
    "description": "Stimulant laxative",
    "isActive": true
  },
  {
    "materialId": 73,
    "materialCode": "SCI-0073",
    "nameEn": "Ferrous Sulfate",
    "nameAr": "كبريتات الحديدوز",
    "description": "Iron supplement",
    "isActive": true
  },
  {
    "materialId": 74,
    "materialCode": "SCI-0074",
    "nameEn": "Folic Acid",
    "nameAr": "حمض الفوليك",
    "description": "Vitamin B9 supplement",
    "isActive": true
  },
  {
    "materialId": 75,
    "materialCode": "SCI-0075",
    "nameEn": "Cyanocobalamin (Vitamin B12)",
    "nameAr": "فيتامين ب12 (سيانوكوبالامين)",
    "description": "Vitamin B12 supplement",
    "isActive": true
  },
  {
    "materialId": 76,
    "materialCode": "SCI-0076",
    "nameEn": "Calcium Carbonate",
    "nameAr": "كربونات الكالسيوم",
    "description": "Calcium supplement and antacid",
    "isActive": true
  },
  {
    "materialId": 77,
    "materialCode": "SCI-0077",
    "nameEn": "Mupirocin",
    "nameAr": "موبيروسين",
    "description": "Topical antibiotic",
    "isActive": true
  },
  {
    "materialId": 78,
    "materialCode": "SCI-0078",
    "nameEn": "Fusidic Acid",
    "nameAr": "حمض الفوسيديك",
    "description": "Topical antibiotic",
    "isActive": true
  },
  {
    "materialId": 79,
    "materialCode": "SCI-0079",
    "nameEn": "Clotrimazole",
    "nameAr": "كلوتريمازول",
    "description": "Topical antifungal",
    "isActive": true
  },
  {
    "materialId": 80,
    "materialCode": "SCI-0080",
    "nameEn": "Terbinafine",
    "nameAr": "تيربينافين",
    "description": "Antifungal",
    "isActive": true
  },
  {
    "materialId": 81,
    "materialCode": "SCI-0081",
    "nameEn": "Betamethasone",
    "nameAr": "بيتاميثازون",
    "description": "Corticosteroid anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 82,
    "materialCode": "SCI-0082",
    "nameEn": "Zinc Oxide",
    "nameAr": "أكسيد الزنك",
    "description": "Topical skin protectant",
    "isActive": true
  },
  {
    "materialId": 83,
    "materialCode": "SCI-0083",
    "nameEn": "Morphine",
    "nameAr": "مورفين",
    "description": "Opioid pain reliever",
    "isActive": true
  },
  {
    "materialId": 84,
    "materialCode": "SCI-0084",
    "nameEn": "Codeine",
    "nameAr": "كودايين",
    "description": "Opioid pain reliever and cough suppressant",
    "isActive": true
  },
  {
    "materialId": 85,
    "materialCode": "SCI-0085",
    "nameEn": "Lidocaine",
    "nameAr": "ليدوكايين",
    "description": "Local anaesthetic",
    "isActive": true
  },
  {
    "materialId": 86,
    "materialCode": "SCI-0086",
    "nameEn": "Adrenaline",
    "nameAr": "أدرينالين",
    "description": "Epinephrine; anaphylaxis and resuscitation",
    "isActive": true
  },
  {
    "materialId": 87,
    "materialCode": "SCI-0087",
    "nameEn": "Atropine",
    "nameAr": "أتروبين",
    "description": "Anticholinergic for bradycardia and poisoning",
    "isActive": true
  },
  {
    "materialId": 88,
    "materialCode": "SCI-0088",
    "nameEn": "Midazolam",
    "nameAr": "ميدازولام",
    "description": "Benzodiazepine sedative",
    "isActive": true
  },
  {
    "materialId": 89,
    "materialCode": "SCI-0089",
    "nameEn": "Diazepam",
    "nameAr": "ديازيبام",
    "description": "Benzodiazepine for anxiety and seizures",
    "isActive": true
  },
  {
    "materialId": 90,
    "materialCode": "SCI-0090",
    "nameEn": "Lorazepam",
    "nameAr": "لورازيبام",
    "description": "Benzodiazepine for anxiety and seizures",
    "isActive": true
  },
  {
    "materialId": 91,
    "materialCode": "SCI-0091",
    "nameEn": "Haloperidol",
    "nameAr": "هالوبيريدول",
    "description": "Antipsychotic",
    "isActive": true
  },
  {
    "materialId": 92,
    "materialCode": "SCI-0092",
    "nameEn": "Chlorpromazine",
    "nameAr": "كلوربرومازين",
    "description": "Antipsychotic",
    "isActive": true
  },
  {
    "materialId": 93,
    "materialCode": "SCI-0093",
    "nameEn": "Amitriptyline",
    "nameAr": "أميتريبتيلين",
    "description": "Tricyclic antidepressant",
    "isActive": true
  },
  {
    "materialId": 94,
    "materialCode": "SCI-0094",
    "nameEn": "Carbamazepine",
    "nameAr": "كاربامازيبين",
    "description": "Antiseizure medicine",
    "isActive": true
  },
  {
    "materialId": 95,
    "materialCode": "SCI-0095",
    "nameEn": "Phenytoin",
    "nameAr": "فينيتوين",
    "description": "Antiseizure medicine",
    "isActive": true
  },
  {
    "materialId": 96,
    "materialCode": "SCI-0096",
    "nameEn": "Valproic Acid",
    "nameAr": "حمض الفالبرويك",
    "description": "Antiseizure and mood medicine",
    "isActive": true
  },
  {
    "materialId": 97,
    "materialCode": "SCI-0097",
    "nameEn": "Levetiracetam",
    "nameAr": "ليفيتيراسيتام",
    "description": "Antiseizure medicine",
    "isActive": true
  },
  {
    "materialId": 98,
    "materialCode": "SCI-0098",
    "nameEn": "Lamotrigine",
    "nameAr": "لاموتريجين",
    "description": "Antiseizure medicine",
    "isActive": true
  },
  {
    "materialId": 99,
    "materialCode": "SCI-0099",
    "nameEn": "Sumatriptan",
    "nameAr": "سوماتريبتان",
    "description": "Migraine treatment",
    "isActive": true
  },
  {
    "materialId": 100,
    "materialCode": "SCI-0100",
    "nameEn": "Methotrexate",
    "nameAr": "ميثوتريكسات",
    "description": "Immunosuppressant and chemotherapy",
    "isActive": true
  },
  {
    "materialId": 101,
    "materialCode": "SCI-0101",
    "nameEn": "Tamoxifen",
    "nameAr": "تاموكسيفين",
    "description": "Breast cancer hormone therapy",
    "isActive": true
  },
  {
    "materialId": 102,
    "materialCode": "SCI-0102",
    "nameEn": "Heparin",
    "nameAr": "هيبارين",
    "description": "Anticoagulant",
    "isActive": true
  },
  {
    "materialId": 103,
    "materialCode": "SCI-0103",
    "nameEn": "Warfarin",
    "nameAr": "وارفارين",
    "description": "Anticoagulant",
    "isActive": true
  },
  {
    "materialId": 104,
    "materialCode": "SCI-0104",
    "nameEn": "Clopidogrel",
    "nameAr": "كلوبيدوغريل",
    "description": "Antiplatelet medicine",
    "isActive": true
  },
  {
    "materialId": 105,
    "materialCode": "SCI-0105",
    "nameEn": "Digoxin",
    "nameAr": "ديجوكسين",
    "description": "Heart failure and rate control",
    "isActive": true
  },
  {
    "materialId": 106,
    "materialCode": "SCI-0106",
    "nameEn": "Amiodarone",
    "nameAr": "أميودارون",
    "description": "Antiarrhythmic medicine",
    "isActive": true
  },
  {
    "materialId": 107,
    "materialCode": "SCI-0107",
    "nameEn": "Verapamil",
    "nameAr": "فيراباميل",
    "description": "Calcium-channel blocker",
    "isActive": true
  },
  {
    "materialId": 108,
    "materialCode": "SCI-0108",
    "nameEn": "Levothyroxine",
    "nameAr": "ليفوثيروكسين",
    "description": "Thyroid hormone replacement",
    "isActive": true
  },
  {
    "materialId": 109,
    "materialCode": "SCI-0109",
    "nameEn": "Prednisone",
    "nameAr": "بريدنيزون",
    "description": "Corticosteroid anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 110,
    "materialCode": "SCI-0110",
    "nameEn": "Dexamethasone",
    "nameAr": "ديكساميثازون",
    "description": "Corticosteroid anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 111,
    "materialCode": "SCI-0111",
    "nameEn": "Methylprednisolone",
    "nameAr": "ميثيل بريدنيزولون",
    "description": "Corticosteroid anti-inflammatory",
    "isActive": true
  },
  {
    "materialId": 112,
    "materialCode": "SCI-0112",
    "nameEn": "Chlorhexidine",
    "nameAr": "كلورهيكسيدين",
    "description": "Topical antiseptic",
    "isActive": true
  },
  {
    "materialId": 113,
    "materialCode": "SCI-0113",
    "nameEn": "Itraconazole",
    "nameAr": "إيتراكونازول",
    "description": "Antifungal",
    "isActive": true
  },
  {
    "materialId": 114,
    "materialCode": "SCI-0114",
    "nameEn": "Erythromycin",
    "nameAr": "إريثروميسين",
    "description": "Macrolide antibiotic",
    "isActive": true
  },
  {
    "materialId": 115,
    "materialCode": "SCI-0115",
    "nameEn": "Gentamicin",
    "nameAr": "جنتاميسين",
    "description": "Aminoglycoside antibiotic",
    "isActive": true
  },
  {
    "materialId": 116,
    "materialCode": "SCI-0116",
    "nameEn": "Vancomycin",
    "nameAr": "فانكوميسين",
    "description": "Glycopeptide antibiotic",
    "isActive": true
  },
  {
    "materialId": 117,
    "materialCode": "SCI-0117",
    "nameEn": "Albendazole",
    "nameAr": "ألبيندازول",
    "description": "Intestinal worm treatment",
    "isActive": true
  },
  {
    "materialId": 118,
    "materialCode": "SCI-0118",
    "nameEn": "Mebendazole",
    "nameAr": "ميبيندازول",
    "description": "Intestinal worm treatment",
    "isActive": true
  },
  {
    "materialId": 119,
    "materialCode": "SCI-0119",
    "nameEn": "Loperamide",
    "nameAr": "لوبيراميد",
    "description": "Antidiarrhoeal medicine",
    "isActive": true
  },
  {
    "materialId": 120,
    "materialCode": "SCI-0120",
    "nameEn": "Acetylcysteine",
    "nameAr": "أسيتيل سيستئين",
    "description": "Mucolytic and paracetamol overdose antidote",
    "isActive": true
  },
  {
    "materialId": 121,
    "materialCode": "SCI-0121",
    "nameEn": "Ipratropium",
    "nameAr": "إبراتروبيوم",
    "description": "Inhaled anticholinergic bronchodilator",
    "isActive": true
  },
  {
    "materialId": 122,
    "materialCode": "SCI-0122",
    "nameEn": "Tiotropium",
    "nameAr": "تيوتروبيوم",
    "description": "Inhaled anticholinergic for COPD",
    "isActive": true
  },
  {
    "materialId": 123,
    "materialCode": "SCI-0123",
    "nameEn": "Glucagon",
    "nameAr": "غلوكاغون",
    "description": "Treatment for severe hypoglycaemia",
    "isActive": true
  },
  {
    "materialId": 124,
    "materialCode": "SCI-0124",
    "nameEn": "Esomeprazole",
    "nameAr": "إيسوميبرازول",
    "description": "Proton-pump inhibitor for acid reflux",
    "isActive": true
  },
  {
    "materialId": 125,
    "materialCode": "SCI-0125",
    "nameEn": "Rabeprazole",
    "nameAr": "رابيبرازول",
    "description": "Proton-pump inhibitor for acid reflux",
    "isActive": true
  },
  {
    "materialId": 126,
    "materialCode": "SCI-0126",
    "nameEn": "Cefixime",
    "nameAr": "سيفيكسيم",
    "description": "Cephalosporin antibiotic",
    "isActive": true
  },
  {
    "materialId": 127,
    "materialCode": "SCI-0127",
    "nameEn": "Cephalexin",
    "nameAr": "سيفالكسين",
    "description": "Cephalosporin antibiotic",
    "isActive": true
  },
  {
    "materialId": 128,
    "materialCode": "SCI-0128",
    "nameEn": "Ampicillin",
    "nameAr": "أمبيسيلين",
    "description": "Beta-lactam antibiotic",
    "isActive": true
  },
  {
    "materialId": 129,
    "materialCode": "SCI-0129",
    "nameEn": "Sulbactam",
    "nameAr": "سولباكتام",
    "description": "Beta-lactamase inhibitor (with ampicillin)",
    "isActive": true
  },
  {
    "materialId": 130,
    "materialCode": "SCI-0130",
    "nameEn": "Sulfamethoxazole",
    "nameAr": "سلفاميثوكسازول",
    "description": "Sulfonamide antibiotic (with trimethoprim)",
    "isActive": true
  },
  {
    "materialId": 131,
    "materialCode": "SCI-0131",
    "nameEn": "Trimethoprim",
    "nameAr": "تريميثوبريم",
    "description": "Antibiotic (with sulfamethoxazole)",
    "isActive": true
  },
  {
    "materialId": 132,
    "materialCode": "SCI-0132",
    "nameEn": "Perindopril",
    "nameAr": "بيريندوبريل",
    "description": "ACE inhibitor for hypertension",
    "isActive": true
  },
  {
    "materialId": 133,
    "materialCode": "SCI-0133",
    "nameEn": "Irbesartan",
    "nameAr": "إيربيسارتان",
    "description": "Angiotensin receptor blocker for hypertension",
    "isActive": true
  },
  {
    "materialId": 134,
    "materialCode": "SCI-0134",
    "nameEn": "Bisoprolol",
    "nameAr": "بيسوبرولول",
    "description": "Beta blocker for hypertension and heart failure",
    "isActive": true
  },
  {
    "materialId": 135,
    "materialCode": "SCI-0135",
    "nameEn": "Nifedipine",
    "nameAr": "نيفيديبين",
    "description": "Calcium-channel blocker for angina and hypertension",
    "isActive": true
  },
  {
    "materialId": 136,
    "materialCode": "SCI-0136",
    "nameEn": "Paroxetine",
    "nameAr": "باروكسيتين",
    "description": "SSRI antidepressant",
    "isActive": true
  },
  {
    "materialId": 137,
    "materialCode": "SCI-0137",
    "nameEn": "Venlafaxine",
    "nameAr": "فينلافاكسين",
    "description": "SNRI antidepressant",
    "isActive": true
  },
  {
    "materialId": 138,
    "materialCode": "SCI-0138",
    "nameEn": "Duloxetine",
    "nameAr": "دولوكسيتين",
    "description": "SNRI antidepressant and nerve-pain medicine",
    "isActive": true
  },
  {
    "materialId": 139,
    "materialCode": "SCI-0139",
    "nameEn": "Risperidone",
    "nameAr": "ريسبيريدون",
    "description": "Antipsychotic",
    "isActive": true
  },
  {
    "materialId": 140,
    "materialCode": "SCI-0140",
    "nameEn": "Quetiapine",
    "nameAr": "كيتيابين",
    "description": "Antipsychotic",
    "isActive": true
  },
  {
    "materialId": 141,
    "materialCode": "SCI-0141",
    "nameEn": "Olanzapine",
    "nameAr": "أولانزابين",
    "description": "Antipsychotic",
    "isActive": true
  },
  {
    "materialId": 142,
    "materialCode": "SCI-0142",
    "nameEn": "Metamizole",
    "nameAr": "ميتاميزول",
    "description": "Pain reliever and fever reducer",
    "isActive": true
  },
  {
    "materialId": 143,
    "materialCode": "SCI-0143",
    "nameEn": "Mefenamic Acid",
    "nameAr": "حمض الميفيناميك",
    "description": "NSAID pain reliever",
    "isActive": true
  },
  {
    "materialId": 144,
    "materialCode": "SCI-0144",
    "nameEn": "Insulin Aspart",
    "nameAr": "إنسولين أسبارت",
    "description": "Rapid-acting insulin",
    "isActive": true
  },
  {
    "materialId": 145,
    "materialCode": "SCI-0145",
    "nameEn": "Insulin Lispro",
    "nameAr": "إنسولين ليسبرو",
    "description": "Rapid-acting insulin",
    "isActive": true
  },
  {
    "materialId": 146,
    "materialCode": "SCI-0146",
    "nameEn": "Terbutaline",
    "nameAr": "تيربوتالين",
    "description": "Bronchodilator for asthma",
    "isActive": true
  },
  {
    "materialId": 147,
    "materialCode": "SCI-0147",
    "nameEn": "Melatonin",
    "nameAr": "ميلاتونين",
    "description": "Sleep hormone supplement",
    "isActive": true
  },
  {
    "materialId": 148,
    "materialCode": "SCI-0148",
    "nameEn": "Aluminium Hydroxide",
    "nameAr": "هيدروكسيد الألومنيوم",
    "description": "Antacid",
    "isActive": true
  },
  {
    "materialId": 149,
    "materialCode": "SCI-0149",
    "nameEn": "Magnesium Hydroxide",
    "nameAr": "هيدروكسيد المغنيسيوم",
    "description": "Antacid and laxative",
    "isActive": true
  },
  {
    "materialId": 150,
    "materialCode": "SCI-0150",
    "nameEn": "Povidone-Iodine",
    "nameAr": "بوفيدون يود",
    "description": "Topical antiseptic",
    "isActive": true
  },
  {
    "materialId": 151,
    "materialCode": "SCI-0151",
    "nameEn": "Tirzepatide",
    "nameAr": "تيرزيباتيد",
    "description": "GLP-1/GIP medicine for type 2 diabetes and obesity",
    "isActive": true
  },
  {
    "materialId": 152,
    "materialCode": "SCI-0152",
    "nameEn": "Clindamycin",
    "nameAr": "كلينداميسين",
    "description": "Antibiotic",
    "isActive": true
  },
  {
    "materialId": 153,
    "materialCode": "SCI-0153",
    "nameEn": "Enoxaparin",
    "nameAr": "إينوكسابارين",
    "description": "Anticoagulant (injectable heparin)",
    "isActive": true
  },
  {
    "materialId": 154,
    "materialCode": "SCI-0154",
    "nameEn": "Paliperidone",
    "nameAr": "باليبيريدون",
    "description": "Antipsychotic",
    "isActive": true
  },
  {
    "materialId": 155,
    "materialCode": "SCI-0155",
    "nameEn": "Olmesartan",
    "nameAr": "أولميسارتان",
    "description": "Angiotensin receptor blocker for hypertension",
    "isActive": true
  }
];
