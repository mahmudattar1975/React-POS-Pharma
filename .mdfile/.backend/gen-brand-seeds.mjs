import fs from 'node:fs';

const names = `ANGEL
ANIVAGENE
Argenta
BABY ZONE
BABY DAR
BABY JOY
BAMBI
BAMBOO
BEBEDOR
BECUTAN
BELLE
BOLVER
BLUE CAP
BOREAL
CARIBBEAN
CONWELL
COOGIE
CORAKJN
CREATIVE
DAX
DCL
DE LA CRUZE
DEBEST
DEEP
DELUX
DELUXE
DENTEK
PIAVE
SILVER CARE
DEO 7
DEONAT
DEPEND
DEPURDENT
DERMA
DERMA-E
DERMA PELLA
DERMACUTIC
DERMADOCTOR
DERMAGOR
DERMAQUAL
DERMARAYS
DERMARINE
DERMASENCE
DERMEDIC
DERMELAR
DERMIKELP
DIFEEL
DIFEELVITAMIN
DINADAX
HAIR CLIPPER
DOLPHIN
DURU
ELEA
ELGYDIUM
ELISHACOY
LOREAL
EMBRYOLISSE
ENERGIA
ENSURE
FE
FEATHER
FOUR FRUIT
FRIENVITA
FRISO GOLD
GABRINI
GERBER
GARDEN
OLIA
GAZELLE
GB
GENOVE
GMP
GERARDES
GERATHERM
JOHNSON
GIGA FRESH
GILLETTE
GINGER
GIOVANI
GIOVANNI
GLAMOUR
GLITZ
GLOBAL
GLOV
JARDIN OLEAN
Gumazing
H&B
H&T
HAIR DYE
I-M
IOUD
ISILAC
KOTEX
LASER
MALIBU
MANDY CARE
MECITEFENDI
MEDIHEAL
NOW
NURALAC
OLAY
OMRON
optifree
ORALGIN
ORG
ORGANIC
ORGANYC
ORTHO
ORTHOMOL
PANTHOPHIL
RDL
PARACHUT
PARAFFIN
PARAID
PARANOVA
PARIS
PARODONT
PHILIPS
PHYTORELAX
PIC
PLASTIC
PLUMP
POHLI
PREVIA
PRIFA
PROWAX
PROZIS
PRRETI
REXSOL
RIYADH NAHIL
ROKLE`.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

const map = {
  a: 'ا', b: 'ب', c: 'ك', d: 'د', e: 'ي', f: 'ف', g: 'ج', h: 'ه', i: 'ي',
  j: 'ج', k: 'ك', l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'پ', q: 'ك', r: 'ر',
  s: 'س', t: 'ت', u: 'و', v: 'ڤ', w: 'و', x: 'كس', y: 'ي', z: 'ز',
};
const transliterate = (name) => name.replace(/&/g, ' و ').replace(/[a-z]/gi, (ch) => map[ch.toLowerCase()] ?? ch).replace(/\s+/g, ' ').trim();

if (names.length !== 131) throw new Error(`Expected 131 brands, got ${names.length}`);
const rows = names.map((name, index) => ({
  id: index + 1,
  code: `BR-${String(index + 1).padStart(4, '0')}`,
  en: name,
  ar: transliterate(name),
}));

const ts = `// Offline fallback for dbo.BrandMaster. Generated from the owner's approved 131-name list:\n// BrandCode is stable/read-only (BR-0001..BR-0131), BrandNameEn is the name verbatim, and\n// BrandNameAr is an Arabic-script transliteration (brand names are proper nouns, not translatable\n// words). The SQL seed in migration 20261127030000 uses the same ids/codes/names.\nimport type { Brand } from '../types/brand';\n\nexport const seedBrands: Brand[] = [\n${rows
  .map((r) => `  { brandId: ${r.id}, brandCode: '${r.code}', nameEn: '${r.en}', nameAr: '${r.ar}', isActive: true },`)
  .join('\n')}\n];\n`;

const values = rows
  .map((r) => `        (${r.id}, N'${r.code}', N'${r.ar.replace(/'/g, "''")}', N'${r.en.replace(/'/g, "''")}')`)
  .join(',\n');

const sql = `-- Seeds the approved BrandMaster lookup for the Item Master. Ids and codes are stable\n-- (BR-0001..BR-0131) so an offline terminal and the SQL master resolve the same brand. The Arabic\n-- column holds Arabic-script transliterations of these proper nouns; the English column is verbatim.\n-- Guarded by both BrandID and BrandCode, so rerunning the migration is a no-op.\n\nBEGIN TRY\n\nBEGIN TRAN;\n\nIF OBJECT_ID(N'[dbo].[BrandMaster]', N'U') IS NULL\nBEGIN\n    CREATE TABLE [dbo].[BrandMaster] (\n        [BrandID] INT IDENTITY(1, 1) NOT NULL\n            CONSTRAINT [BrandMaster_pkey] PRIMARY KEY CLUSTERED,\n        [BrandCode] NVARCHAR(50) NOT NULL\n            CONSTRAINT [BrandMaster_BrandCode_key] UNIQUE NONCLUSTERED,\n        [BrandNameEn] NVARCHAR(150) NOT NULL,\n        [BrandNameAr] NVARCHAR(150) NOT NULL,\n        [IsActive] BIT NOT NULL CONSTRAINT [DF_BrandMaster_IsActive] DEFAULT 1\n    );\nEND;\n\nSET IDENTITY_INSERT [dbo].[BrandMaster] ON;\n\n;WITH [seed] ([BrandID], [BrandCode], [BrandNameAr], [BrandNameEn]) AS (\n    SELECT * FROM (VALUES\n${values}\n    ) AS [v] ([BrandID], [BrandCode], [BrandNameAr], [BrandNameEn])\n)\nINSERT INTO [dbo].[BrandMaster] ([BrandID], [BrandCode], [BrandNameEn], [BrandNameAr], [IsActive])\nSELECT [s].[BrandID], [s].[BrandCode], [s].[BrandNameEn], [s].[BrandNameAr], 1\nFROM [seed] AS [s]\nWHERE NOT EXISTS (\n    SELECT 1 FROM [dbo].[BrandMaster] AS [b]\n    WHERE [b].[BrandID] = [s].[BrandID] OR [b].[BrandCode] = [s].[BrandCode]\n);\n\nSET IDENTITY_INSERT [dbo].[BrandMaster] OFF;\n\nCOMMIT TRAN;\n\nEND TRY\nBEGIN CATCH\n    IF @@TRANCOUNT > 0 ROLLBACK TRAN;\n    THROW;\nEND CATCH;\n`;

fs.writeFileSync('F:/SOURCE/React/Pharmacy-App/src/utils/brandSeeds.ts', ts, 'utf8');
fs.mkdirSync('F:/SOURCE/React/Pharmacy-App/server/prisma/migrations/20261127030000_seed_brand_master', { recursive: true });
fs.writeFileSync('F:/SOURCE/React/Pharmacy-App/server/prisma/migrations/20261127030000_seed_brand_master/migration.sql', sql, 'utf8');
console.log(`generated ${rows.length} brand rows`);
