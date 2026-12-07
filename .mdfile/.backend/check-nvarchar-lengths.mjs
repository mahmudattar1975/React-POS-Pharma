import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const q = (name) => `[${String(name).replace(/]/g, ']]')}]`;

try {
  const cols = await prisma.$queryRaw`
    SELECT TABLE_SCHEMA AS [Schema], TABLE_NAME AS [Table], COLUMN_NAME AS [Column]
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE DATA_TYPE = 'nvarchar' AND CHARACTER_MAXIMUM_LENGTH = 1000
    ORDER BY TABLE_NAME, COLUMN_NAME
  `;
  console.log(`nvarchar(1000) columns: ${cols.length}`);
  const tooLong = [];
  for (const c of cols) {
    const [row] = await prisma.$queryRawUnsafe(
      `SELECT MAX(LEN(${q(c.Column)})) AS MaxLen FROM ${q(c.Schema)}.${q(c.Table)}`,
    );
    const max = row?.MaxLen ?? 0;
    if (max > 100) tooLong.push({ table: `${c.Schema}.${c.Table}`, column: c.Column, max });
  }
  console.log(`columns containing values > 100 chars: ${tooLong.length}`);
  for (const c of tooLong) console.log(`${c.table}.${c.column}: ${c.max}`);

  const other = await prisma.$queryRaw`
    SELECT TABLE_NAME AS [Table], COLUMN_NAME AS [Column], CHARACTER_MAXIMUM_LENGTH AS Len
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE DATA_TYPE = 'nvarchar' AND CHARACTER_MAXIMUM_LENGTH NOT IN (1000, -1)
      AND CHARACTER_MAXIMUM_LENGTH > 100
    ORDER BY TABLE_NAME, COLUMN_NAME
  `;
  console.log(`other nvarchar columns longer than 100 (left alone): ${other.length}`);
  for (const c of other) console.log(`${c.Table}.${c.Column}: ${c.Len}`);
} finally {
  await prisma.$disconnect();
}
