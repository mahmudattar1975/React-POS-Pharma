const { PrismaClient } = require('F:/SOURCE/React/Pharmacy-App/server/node_modules/@prisma/client');
const prisma = new PrismaClient();
(async () => {
  const cols = await prisma.$queryRawUnsafe(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = 'items' ORDER BY ORDINAL_POSITION"
  );
  console.log('items columns:', cols.map((c) => c.COLUMN_NAME).join(', '));
  const applied = await prisma.$queryRawUnsafe(
    "SELECT MigrationName FROM dbo._prisma_migrations ORDER BY FinishedAt"
  );
  console.log('applied migrations:', applied.map((m) => m.MigrationName).join(', ') || '(none)');
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
