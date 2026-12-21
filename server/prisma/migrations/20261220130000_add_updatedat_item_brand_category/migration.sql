-- Add UpdatedAt for change-detection (roadmap 4.2 near-live refresh). Additive, nullable.

IF COL_LENGTH('dbo.items', 'UpdatedAt') IS NULL
  ALTER TABLE [dbo].[items] ADD [UpdatedAt] DATETIME2 NULL;

IF COL_LENGTH('dbo.BrandMaster', 'UpdatedAt') IS NULL
  ALTER TABLE [dbo].[BrandMaster] ADD [UpdatedAt] DATETIME2 NULL;

IF COL_LENGTH('dbo.Categories', 'UpdatedAt') IS NULL
  ALTER TABLE [dbo].[Categories] ADD [UpdatedAt] DATETIME2 NULL;
