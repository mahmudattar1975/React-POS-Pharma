// Bulk item import for the RATEEL item sheets (D:\RATEEL\item-import-sample (2).xlsx).
//
// Runs the REAL browser planner (src/utils/itemImport.ts) and the REAL server importer
// (POST /api/items/import) so a bulk RATEEL load goes through exactly the same validation,
// alias merging, cosmetic sharing rules and master resolution as the owner's manual Apply in the
// Item Import dialog. Nothing here invents import behaviour: it only reads the workbook and
// forwards the reviewed plan.
//
//   npx tsx scripts/bulkItemImport.ts            # plan only, print counts + errors
//   npx tsx scripts/bulkItemImport.ts --apply   # plan, then POST the chunks to the server
//
// Env:
//   RATEEL_ITEM_FILE        source workbook (default D:\RATEEL\item-import-sample (2).xlsx)
//   VITE_ZATCA_SERVER_URL   Pharmacy-App server base URL (default http://localhost:4300)
//   PHARMACY_AUTH_TOKEN      admin bearer token; when absent the script logs into the dotnet-pos
//                            API with POS_USERNAME / POS_PASSWORD and reuses the returned session.
import { readFileSync } from 'node:fs';
import XLSX from 'xlsx';
import { detectItemColumns, planItemImport, type ItemImportPayloadRow } from '../src/utils/itemImport';
import { seedItemCategories } from '../src/utils/seedData';

const SERVER_URL = process.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';
const POS_BASE_URL = process.env.VITE_POS_API_URL ?? 'http://localhost:5000';
const ITEM_FILE = process.env.RATEEL_ITEM_FILE ?? 'D:\\RATEEL\\item-import-sample (2).xlsx';
// Must match MAX_ROWS on the server's POST /api/items/import body validation.
const MAX_ROWS = 1000;

interface Args {
  apply: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { apply: false };
  for (const arg of argv) {
    if (arg === '--apply') args.apply = true;
    else if (arg === '--dry-run' || arg === '--plan') args.apply = false;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

async function authHeaders(): Promise<Record<string, string>> {
  const bearer = process.env.PHARMACY_AUTH_TOKEN;
  if (bearer) return { Authorization: `Bearer ${bearer}` };
  const username = process.env.POS_USERNAME;
  const password = process.env.POS_PASSWORD;
  if (!username || !password) {
    throw new Error('Set PHARMACY_AUTH_TOKEN or POS_USERNAME + POS_PASSWORD.');
  }
  const res = await fetch(`${POS_BASE_URL}/Account/Login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`dotnet-pos login failed (${res.status}): ${body?.message ?? body?.title ?? ''}`);
  const token = typeof body?.token === 'string' ? body.token : '';
  if (!token) throw new Error('dotnet-pos login returned no token.');
  return { Authorization: `Bearer ${token}` };
}

async function applyChunk(
  items: ItemImportPayloadRow[],
  headers: Record<string, string>,
): Promise<{ created: number; updated: number }> {
  const res = await fetch(`${SERVER_URL}/api/items/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ items }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(body?.rollbackErrors) && body.rollbackErrors.length > 0
      ? ` Rollback: ${body.rollbackErrors.join('; ')}`
      : '';
    throw new Error(`Item import failed (${res.status}): ${body?.error ?? 'unknown error'}.${detail}`);
  }
  return { created: body?.created ?? 0, updated: body?.updated ?? 0 };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const workbook = XLSX.read(readFileSync(ITEM_FILE), { type: 'buffer' });
  const worksheet = workbook.Sheets[workbook.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    raw: false,
    defval: '',
    dateNF: 'yyyy-mm-dd',
  });
  const headers = Object.keys(raw[0] ?? {});
  if (headers.length === 0) throw new Error('That sheet has no header row or data.');
  const rows: Record<string, unknown>[] = [];
  const rowNumbers: number[] = [];
  raw.forEach((row, index) => {
    if (Object.values(row).some((value) => String(value ?? '').trim() !== '')) {
      rows.push(row);
      rowNumbers.push(index + 2);
    }
  });
  if (rows.length === 0) throw new Error('That sheet has no data rows.');

  const columns = detectItemColumns(headers);
  const plan = planItemImport(rows, columns, [], 2, rowNumbers, seedItemCategories);

  console.log(JSON.stringify({
    file: ITEM_FILE,
    sheet: workbook.SheetNames[0],
    rows: rows.length,
    create: plan.create,
    update: plan.update,
    errors: plan.errors,
  }, null, 2));
  for (const row of plan.rows.filter((row) => row.status === 'error')) {
    console.log(
      `row ${row.row}: ${row.note ?? 'error'}` +
      `${row.nameEn ? ` | nameEn=${row.nameEn}` : ''}` +
      `${row.nameAr ? ` | nameAr=${row.nameAr}` : ''}` +
      `${row.category ? ` | category=${row.category}` : ''}` +
      `${row.categoryId ? ` | categoryId=${row.categoryId}` : ''}` +
      `${row.basePrice ? ` | basePrice=${row.basePrice}` : ''}` +
      `${row.costPrice !== undefined ? ` | costPrice=${row.costPrice}` : ''}` +
      `${row.vatRate ? ` | vatRate=${row.vatRate}` : ''}` +
      `${row.unit ? ` | unit=${row.unit}` : ''}` +
      `${row.registrationNo ? ` | regNo=${row.registrationNo}` : ''}` +
      `${row.vendorNo ? ` | vendorNo=${row.vendorNo}` : ''}` +
      `${row.manufacturerNo ? ` | manufacturerNo=${row.manufacturerNo}` : ''}`,
    );
  }
  if (plan.errors > 0) {
    console.log(`Skipped ${plan.errors} error rows during planning; applying the remaining valid rows.`);
  }
  if (plan.apply.length === 0) {
    throw new Error('The plan has no rows to apply.');
  }

  if (!args.apply) {
    console.log('Dry run only: pass --apply to POST the plan to the server.');
    return;
  }

  const headersAuth = await authHeaders();
  const summary = { chunks: 0, created: 0, updated: 0 };
  for (let index = 0; index < plan.apply.length; index += MAX_ROWS) {
    const chunk = plan.apply.slice(index, index + MAX_ROWS);
    const result = await applyChunk(chunk, headersAuth);
    summary.chunks += 1;
    summary.created += result.created;
    summary.updated += result.updated;
    console.log(`chunk ${summary.chunks}: created ${result.created}, updated ${result.updated}`);
  }
  console.log(JSON.stringify({ ...summary, requested: plan.apply.length, skipped: plan.errors }));
}

main().catch((err) => {
  console.error(`Item bulk import failed: ${err instanceof Error ? err.message : String(err)}`);
  if (err instanceof Error && err.stack) console.error(err.stack);
  process.exitCode = 1;
});
