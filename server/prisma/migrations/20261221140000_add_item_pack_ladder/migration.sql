-- Multi-level pack ladder for the Item Master (1 carton = N boxes, 1 box = N strips,
-- 1 strip = N tablets). Additive + nullable: NULL on all three keeps the plain
-- single-unit behaviour every existing row has today. packSize (the replenishment
-- order-pack factor) is a different concept and is intentionally untouched.

IF COL_LENGTH('dbo.items', 'packCartonSize') IS NULL
  ALTER TABLE [dbo].[items] ADD [packCartonSize] INT NULL;

IF COL_LENGTH('dbo.items', 'packBoxSize') IS NULL
  ALTER TABLE [dbo].[items] ADD [packBoxSize] INT NULL;

IF COL_LENGTH('dbo.items', 'packStripSize') IS NULL
  ALTER TABLE [dbo].[items] ADD [packStripSize] INT NULL;
