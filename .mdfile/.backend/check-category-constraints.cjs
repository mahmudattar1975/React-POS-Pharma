const { PrismaClient } = require('F:/SOURCE/React/Pharmacy-App/server/node_modules/@prisma/client');
const prisma = new PrismaClient();
(async () => {
  for (const table of ['ItemCategories', 'Categories']) {
    const id = await prisma.$queryRawUnsafe(
      "SELECT OBJECT_ID(N'[dbo].[ItemCategories]') AS oldId, OBJECT_ID(N'[dbo].[Categories]') AS newId"
    );
    console.log('table object ids:', id);
    break;
  }
  const constraints = await prisma.$queryRawUnsafe(`
    SELECT c.name AS constraintName, c.type AS objectType
    FROM sys.objects AS c
    JOIN sys.objects AS o ON o.object_id = c.parent_object_id
    WHERE o.name IN ('ItemCategories', 'Categories')
      AND c.type IN ('PK', 'UQ', 'F', 'D')
    ORDER BY c.type, c.name
  `);
  console.log('constraints:', constraints);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
