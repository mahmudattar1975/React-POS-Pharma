import fs from 'node:fs';

const root = 'F:/SOURCE/React/Pharmacy-App';
const files = [
  'src/components/Inventory/ItemMasterPage.tsx',
  'src/components/Inventory/ItemMastersPage.tsx',
  'src/components/Inventory/ItemMasterFormDialog.tsx',
];
const dict = fs.readFileSync(`${root}/src/i18n/translations.ts`, 'utf8');
const keys = new Set();
for (const m of dict.matchAll(/^\s+"((?:[^"\\]|\\.)*)":/gm)) keys.add(m[1].replace(/\\"/g, '"'));
const used = new Set();
for (const file of files) {
  const text = fs.readFileSync(`${root}/${file}`, 'utf8');
  for (const m of text.matchAll(/\btr\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) used.add(m[2].replace(/\\'/g, "'").replace(/\\"/g, '"'));
  for (const m of text.matchAll(/<T>([\s\S]*?)<\/T>/g)) {
    const value = m[1].trim();
    if (value && !value.includes('{')) used.add(value);
  }
}
const missing = [...used].filter((k) => !keys.has(k)).sort();
console.log(missing.join('\n'));
console.log(`\n${missing.length} missing of ${used.size} used`);
