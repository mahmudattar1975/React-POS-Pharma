import { test, expect } from './fixtures';
import { seedItems } from '../src/utils/seedData';

// Scientific Materials (المواد العلمية): create the master, link it to an item with a
// strength from the Item Master form, verify it reloads on edit, and find the item
// again through the material's "view items" alternatives list. The :4300 API is stubbed
// in-memory (fixtures already stub the item import echo; this spec layers the materials
// endpoints + an import capture on top).

interface StubMaterial {
  materialId: number; materialCode: string; nameEn: string; nameAr: string;
  description: string | null; isActive: boolean;
}

test.describe('Scientific Materials', () => {
  test('create material, link to item with strength, reload, and find item by material', async ({ page }) => {
    test.setTimeout(120_000);
    const materials: StubMaterial[] = [];
    const linksByItemId = new Map<string, Array<{ materialId: number; strengthValue?: number; strengthUnit?: string; sequence: number }>>();
    let nextId = 1;

    await page.route('**/api/scientific-materials**', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      const itemsMatch = url.pathname.match(/\/api\/scientific-materials\/(\d+)\/items$/);
      const json = (body: unknown, status = 200) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, json: body });
      if (itemsMatch) {
        const materialId = Number(itemsMatch[1]);
        const items = [...linksByItemId.entries()].flatMap(([legacyId, links]) =>
          links.filter((l) => l.materialId === materialId).map((link) => {
            const seed = seedItems.find((i) => i.id === legacyId);
            return {
              itemId: 9001, legacyId, itemCode: 'ITM-9001', barcode: seed?.barcode ?? '',
              nameEn: seed?.nameEn ?? legacyId, nameAr: seed?.nameAr ?? '',
              strengthValue: link.strengthValue ?? null, strengthUnit: link.strengthUnit ?? null, sequence: link.sequence,
            };
          }));
        return json({ items });
      }
      if (method === 'GET') {
        const q = (url.searchParams.get('q') ?? '').toLowerCase();
        const activeOnly = url.searchParams.get('activeOnly') === '1';
        const rows = materials.filter((m) =>
          (!activeOnly || m.isActive)
          && (!q || m.materialCode.toLowerCase().includes(q) || m.nameEn.toLowerCase().includes(q) || m.nameAr.includes(q)));
        return json({ materials: rows, total: rows.length });
      }
      if (method === 'POST') {
        const body = route.request().postDataJSON() as StubMaterial;
        const row: StubMaterial = {
          materialId: nextId++,
          materialCode: body.materialCode?.trim() || `SCI-${String(materials.length + 1).padStart(4, '0')}`,
          nameEn: body.nameEn, nameAr: body.nameAr,
          description: body.description ?? null, isActive: body.isActive ?? true,
        };
        materials.push(row);
        return json({ material: row }, 201);
      }
      if (method === 'PATCH') {
        const id = Number(url.pathname.split('/').pop());
        const body = route.request().postDataJSON() as Partial<StubMaterial>;
        const row = materials.find((m) => m.materialId === id)!;
        Object.assign(row, body);
        return json({ material: row });
      }
      return route.fallback();
    });

    await page.route('**/api/items/*/scientific-materials', async (route) => {
      const legacyId = decodeURIComponent(new URL(route.request().url()).pathname.split('/').slice(-2)[0]);
      const materialById = new Map(materials.map((m) => [m.materialId, m]));
      const links = (linksByItemId.get(legacyId) ?? []).flatMap((link) => {
        const mat = materialById.get(link.materialId);
        return mat ? [{
          materialId: link.materialId, materialCode: mat.materialCode,
          nameEn: mat.nameEn, nameAr: mat.nameAr,
          strengthValue: link.strengthValue ?? null, strengthUnit: link.strengthUnit ?? null,
          sequence: link.sequence,
        }] : [];
      });
      await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { links } });
    });

    // Import capture: remember the links each item was saved with, echo like the fixture stub.
    await page.route('http://localhost:4300/api/items/import', async (route) => {
      const body = route.request().postDataJSON() as { items: Array<Record<string, unknown>> };
      for (const item of body.items) {
        const key = (item.preferredId as string) || (item.barcode as string);
        if (Array.isArray(item.scientificMaterials)) {
          linksByItemId.set(key, item.scientificMaterials as Array<{ materialId: number; strengthValue?: number; strengthUnit?: string; sequence: number }>);
        }
      }
      await route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: {
          created: 0, updated: body.items.length, app: { created: 0, updated: body.items.length },
          items: body.items.map((item) => ({ ...item, id: (item.preferredId as string) || 'itm-e2e-amoxicillin' })),
        },
      });
    });

    await page.goto('/items');
    await page.getByRole('tab', { name: 'Item masters' }).click();
    await page.getByRole('tab', { name: /Scientific Materials/ }).click();
    await page.getByRole('button', { name: 'Add Scientific Material' }).click();
    await page.getByLabel('English name').fill('Paracetamol');
    await page.getByLabel('Arabic name').fill('باراسيتامول');
    await page.getByLabel('Description').fill('Pain relief');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('SCI-0001')).toBeVisible();

    // Link it to Amoxicillin Syrup with a 500 mg strength from the item form.
    await page.getByRole('tab', { name: 'Items' }).click();
    await page.getByLabel(/Scan barcode or search item no/).fill('Amoxicillin');
    await page.getByText('Amoxicillin Syrup').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/Scientific Materials/)).toBeVisible();
    const materialSearch = dialog.getByLabel(/Search by English or Arabic name or code/);
    await materialSearch.scrollIntoViewIfNeeded();
    await materialSearch.fill('Para');
    await page.getByRole('option', { name: /Paracetamol/ }).click();
    await dialog.getByLabel('Strength value', { exact: true }).fill('500');
    await dialog.getByLabel('Strength unit', { exact: true }).fill('mg');
    await dialog.getByRole('button', { name: 'Save Changes' }).click();
    await expect(dialog).toHaveCount(0);

    // Reopening the item reloads the saved link with its strength.
    await page.getByText('Amoxicillin Syrup').first().click();
    await expect(dialog.getByText('Paracetamol')).toBeVisible();
    await expect(dialog.getByLabel('Strength value', { exact: true })).toHaveValue('500');
    await page.keyboard.press('Escape');

    // Alternatives: the material master lists the items that contain it.
    await page.getByRole('tab', { name: 'Item masters' }).click();
    await page.getByRole('tab', { name: /Scientific Materials/ }).click();
    await expect(page.getByText('SCI-0001')).toBeVisible();
    await page.getByRole('button', { name: 'View items Paracetamol' }).click();
    await expect(page.getByRole('dialog').getByText(/Amoxicillin Syrup/)).toBeVisible();
    await expect(page.getByRole('dialog').getByText(/500 mg/)).toBeVisible();
  });

  test('add dialog focuses English name and shows the next code read-only', async ({ page }) => {
    await page.goto('/items');
    await page.getByRole('tab', { name: 'Item masters' }).click();
    await page.getByRole('tab', { name: /Scientific Materials/ }).click();
    await page.getByRole('button', { name: 'Add Scientific Material' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('English name')).toBeFocused();
    // Offline seed fallback holds SCI-0001..0155, so the previewed next code is SCI-0156.
    await expect(dialog.getByLabel('Code', { exact: true })).toHaveValue('SCI-0156');
    await expect(dialog.getByLabel('Code', { exact: true })).toBeDisabled();
  });
});
