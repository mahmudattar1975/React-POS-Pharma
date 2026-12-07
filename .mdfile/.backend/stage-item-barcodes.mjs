// Stage the multi-barcode / ERP-column work while leaving the unrelated ItemCategories -> Categories
// renames (and the sidebar language toggle) unstaged. Each file is copied from the working tree,
// the unrelated lines are restored to their HEAD wording, and the filtered blob is written straight
// to the index so the working tree itself is never modified.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = 'F:/SOURCE/React/Pharmacy-App';
const tmp = 'C:/Users/User/AppData/Local/Temp/opencode';

const reverts = {
  'server/src/items/import.ts': [
    [
      '  // Optional link to dbo.Categories. Blank Excel cells leave an existing link untouched.',
      '  // Optional link to dbo.ItemCategories. Blank Excel cells leave an existing link untouched.',
    ],
  ],
  'server/src/routes/items.ts': [
    [
      '      res.status(400).json({ error: `Unknown Categories id(s): ${missing.join(\', \')}.` });',
      '      res.status(400).json({ error: `Unknown ItemCategories id(s): ${missing.join(\', \')}.` });',
    ],
  ],
  'server/tests/items/import.test.ts': [
    ["  it('accepts a positive Categories id', () => {", "  it('accepts a positive ItemCategories id', () => {"],
    [
      "  it('rejects a malformed Categories id before any write', () => {",
      "  it('rejects a malformed ItemCategories id before any write', () => {",
    ],
  ],
  'e2e/item-import-sample.spec.ts': [
    [
      "test('Item Master links CategoryID and fills the category label from Categories', async ({ page }) => {",
      "test('Item Master links CategoryID and fills the category label from ItemCategories', async ({ page }) => {",
    ],
  ],
  'src/App.tsx': [
    [
      '  // The Categories master is shared like the item catalogue. A failed sync keeps the seeded',
      '  // The ItemCategories master is shared like the item catalogue. A failed sync keeps the seeded',
    ],
  ],
  'src/components/Inventory/ItemImportDialog.tsx': [
    ["  itemCategories: 'CategoryID (Categories)',", "  itemCategories: 'CategoryID (ItemCategories)',"],
  ],
  'src/components/Inventory/ItemMasterFormDialog.tsx': [
    [
      "                <FormHelperText>{tr('Linked to dbo.Categories')}</FormHelperText>",
      "                <FormHelperText>{tr('Linked to dbo.ItemCategories')}</FormHelperText>",
    ],
    [
      "                  ? tr('Filled from Categories; clear the link to edit manually')",
      "                  ? tr('Filled from ItemCategories; clear the link to edit manually')",
    ],
  ],
  'src/i18n/translations.ts': [
    [
      '  "CategoryID (Categories)": "معرّف الفئة (فئات الأصناف)",',
      '  "CategoryID (ItemCategories)": "معرّف الفئة (فئات الأصناف)",',
    ],
    [
      '  "Filled from Categories; clear the link to edit manually": "يُملأ من فئات الأصناف؛ أزل الارتباط للتحرير يدويًا",',
      '  "Filled from ItemCategories; clear the link to edit manually": "يُملأ من فئات الأصناف؛ أزل الارتباط للتحرير يدويًا",',
    ],
    [
      '  "Linked to dbo.Categories": "مرتبط بجدول فئات الأصناف",',
      '  "Linked to dbo.ItemCategories": "مرتبط بجدول فئات الأصناف",',
    ],
  ],
  'src/utils/itemMaster.ts': [
    [
      '  // numeric Categories link; the category text is kept in sync with the selected master row.',
      '  // numeric ItemCategories link; the category text is kept in sync with the selected master row.',
    ],
  ],
};

for (const [rel, pairs] of Object.entries(reverts)) {
  let text = fs.readFileSync(path.join(root, rel), 'utf8');
  for (const [from, to] of pairs) {
    const count = text.split(from).length - 1;
    if (count !== 1) throw new Error(`${rel}: expected 1 occurrence, found ${count}: ${from}`);
    text = text.replace(from, to);
  }
  const temp = path.join(tmp, `stage-${rel.replace(/[\\/]/g, '_')}`);
  fs.writeFileSync(temp, text, 'utf8');
  const sha = execFileSync('git', ['hash-object', '-w', `--path=${rel}`, '--', temp], {
    cwd: root, encoding: 'utf8',
  }).trim();
  execFileSync('git', ['update-index', '--add', '--cacheinfo', `100644,${sha},${rel}`], {
    cwd: root, encoding: 'utf8',
  });
  console.log(`staged filtered: ${rel}`);
}
