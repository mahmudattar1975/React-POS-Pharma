// Server-side companion to the browser's item code helper. The server is the writer for imported
// and received items, so it assigns codes from the highest suffix already stored in SQL rather than
// trusting a code invented by a terminal.
// Works with both prisma and a $transaction client: only itemCode projection is needed.
type CodeDatabase = {
  item: {
    findMany(args: { select: { itemCode: true } }): Promise<Array<{ itemCode: string | null }>>;
  };
};

const PREFIX = 'ITM-';
const CODE_WIDTH = 3;
const PATTERN = /^ITM-(\d+)$/i;

export function formatItemCode(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const match = PATTERN.exec(value.trim().toUpperCase());
  if (!match) return undefined;
  const suffix = Number(match[1]);
  return Number.isSafeInteger(suffix) && suffix > 0
    ? `${PREFIX}${String(suffix).padStart(CODE_WIDTH, '0')}`
    : undefined;
}

// Distinct codes for `count` new rows. The unique index on dbo.items.itemCode is the final guard if
// two imports race; a collision is reported instead of silently overwriting an existing item.
export async function nextItemCodes(appDb: CodeDatabase, count: number): Promise<string[]> {
  if (count <= 0) return [];
  const rows = await appDb.item.findMany({ select: { itemCode: true } });
  let max = 0;
  for (const row of rows) {
    const code = formatItemCode(row.itemCode);
    if (!code) continue;
    const suffix = Number(code.slice(PREFIX.length));
    if (suffix > max) max = suffix;
  }
  return Array.from({ length: count }, (_, index) =>
    `${PREFIX}${String(max + index + 1).padStart(CODE_WIDTH, '0')}`);
}
