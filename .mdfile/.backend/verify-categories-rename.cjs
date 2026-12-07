const { PrismaClient } = require('F:/SOURCE/React/Pharmacy-App/server/node_modules/@prisma/client');
const prisma = new PrismaClient();
(async () => {
  const tables = await prisma.$queryRawUnsafe(`
    SELECT
      OBJECT_ID(N'[dbo].[ItemCategories]', N'U') AS oldTableId,
      OBJECT_ID(N'[dbo].[Categories]', N'U') AS newTableId
  `);
  console.log('tables (old should be null, new non-null):', tables);

  const constraints = await prisma.$queryRawUnsafe(`
    SELECT c.name AS constraintName, c.type AS objectType
    FROM sys.objects AS c
    WHERE c.parent_object_id = OBJECT_ID(N'[dbo].[Categories]')
      AND c.type IN ('PK', 'UQ', 'F', 'D')
    ORDER BY c.type, c.name
  `);
  console.log('Categories constraints:', constraints);

  const referencingFks = await prisma.$queryRawUnsafe(`
    SELECT fk.name AS fkName, OBJECT_NAME(fk.parent_object_id) AS fromTable
    FROM sys.foreign_keys AS fk
    WHERE fk.referenced_object_id = OBJECT_ID(N'[dbo].[Categories]')
  `);
  console.log('FKs referencing Categories:', referencingFks);

  const counts = await prisma.$queryRawUnsafe(`
    SELECT
      (SELECT COUNT(*) FROM [dbo].[Categories]) AS categories,
      (SELECT COUNT(*) FROM [dbo].[Categories] WHERE [ParentCategoryID] IS NOT NULL) AS subcategories
  `);
  console.log('row counts:', counts);

  const first = await prisma.itemCategory.findFirst({ select: { categoryId: true, categoryCode: true, nameEn: true } });
  console.log('Prisma itemCategory.findFirst:', first);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
