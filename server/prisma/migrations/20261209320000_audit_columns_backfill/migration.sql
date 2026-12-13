-- Drift fix (found during split branch<->HQ deployment verification, 2026-12-14):
-- the live dotnet_pos database carries CreatedBy/UpdatedBy/CreatedById/UpdatedById
-- audit columns that were added manually and never migrated. A fresh database built
-- from migrations alone therefore misses them and every Prisma write touching those
-- models fails with "column does not exist". This migration adds the four audit
-- columns (types per schema.prisma) to every mapped table that lacks them.
-- Fully guarded/idempotent: existing columns are skipped.

BEGIN TRY
BEGIN TRAN;
IF OBJECT_ID(N'dbo.BrandMaster') IS NOT NULL AND COL_LENGTH('dbo.BrandMaster', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[BrandMaster] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.BrandMaster') IS NOT NULL AND COL_LENGTH('dbo.BrandMaster', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[BrandMaster] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.BrandMaster') IS NOT NULL AND COL_LENGTH('dbo.BrandMaster', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[BrandMaster] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.BrandMaster') IS NOT NULL AND COL_LENGTH('dbo.BrandMaster', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[BrandMaster] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.Categories') IS NOT NULL AND COL_LENGTH('dbo.Categories', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[Categories] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Categories') IS NOT NULL AND COL_LENGTH('dbo.Categories', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[Categories] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Categories') IS NOT NULL AND COL_LENGTH('dbo.Categories', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[Categories] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.Categories') IS NOT NULL AND COL_LENGTH('dbo.Categories', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[Categories] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.CustVendor') IS NOT NULL AND COL_LENGTH('dbo.CustVendor', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[CustVendor] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.CustVendor') IS NOT NULL AND COL_LENGTH('dbo.CustVendor', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[CustVendor] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.CustVendor') IS NOT NULL AND COL_LENGTH('dbo.CustVendor', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[CustVendor] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.CustVendor') IS NOT NULL AND COL_LENGTH('dbo.CustVendor', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[CustVendor] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.InventoryMovements') IS NOT NULL AND COL_LENGTH('dbo.InventoryMovements', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[InventoryMovements] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.InventoryMovements') IS NOT NULL AND COL_LENGTH('dbo.InventoryMovements', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[InventoryMovements] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.InventoryMovements') IS NOT NULL AND COL_LENGTH('dbo.InventoryMovements', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[InventoryMovements] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.InventoryMovements') IS NOT NULL AND COL_LENGTH('dbo.InventoryMovements', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[InventoryMovements] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.ItemScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ItemScientificMaterials', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[ItemScientificMaterials] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.ItemScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ItemScientificMaterials', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[ItemScientificMaterials] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.ItemScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ItemScientificMaterials', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[ItemScientificMaterials] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.ItemScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ItemScientificMaterials', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[ItemScientificMaterials] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.Locations') IS NOT NULL AND COL_LENGTH('dbo.Locations', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[Locations] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Locations') IS NOT NULL AND COL_LENGTH('dbo.Locations', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[Locations] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Locations') IS NOT NULL AND COL_LENGTH('dbo.Locations', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[Locations] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.Locations') IS NOT NULL AND COL_LENGTH('dbo.Locations', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[Locations] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.ManufacturerLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.ManufacturerLegacyCodes', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[ManufacturerLegacyCodes] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.ManufacturerLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.ManufacturerLegacyCodes', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[ManufacturerLegacyCodes] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.ManufacturerLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.ManufacturerLegacyCodes', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[ManufacturerLegacyCodes] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.ManufacturerLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.ManufacturerLegacyCodes', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[ManufacturerLegacyCodes] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.Manufacturers') IS NOT NULL AND COL_LENGTH('dbo.Manufacturers', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[Manufacturers] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Manufacturers') IS NOT NULL AND COL_LENGTH('dbo.Manufacturers', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[Manufacturers] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Manufacturers') IS NOT NULL AND COL_LENGTH('dbo.Manufacturers', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[Manufacturers] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.Manufacturers') IS NOT NULL AND COL_LENGTH('dbo.Manufacturers', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[Manufacturers] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.MasterDataChangeLog') IS NOT NULL AND COL_LENGTH('dbo.MasterDataChangeLog', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[MasterDataChangeLog] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.MasterDataChangeLog') IS NOT NULL AND COL_LENGTH('dbo.MasterDataChangeLog', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[MasterDataChangeLog] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.MasterDataChangeLog') IS NOT NULL AND COL_LENGTH('dbo.MasterDataChangeLog', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[MasterDataChangeLog] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.MasterDataChangeLog') IS NOT NULL AND COL_LENGTH('dbo.MasterDataChangeLog', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[MasterDataChangeLog] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.ScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ScientificMaterials', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[ScientificMaterials] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.ScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ScientificMaterials', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[ScientificMaterials] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.ScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ScientificMaterials', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[ScientificMaterials] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.ScientificMaterials') IS NOT NULL AND COL_LENGTH('dbo.ScientificMaterials', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[ScientificMaterials] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncClients') IS NOT NULL AND COL_LENGTH('dbo.SyncClients', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[SyncClients] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncClients') IS NOT NULL AND COL_LENGTH('dbo.SyncClients', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[SyncClients] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncClients') IS NOT NULL AND COL_LENGTH('dbo.SyncClients', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[SyncClients] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncClients') IS NOT NULL AND COL_LENGTH('dbo.SyncClients', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[SyncClients] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncErrors') IS NOT NULL AND COL_LENGTH('dbo.SyncErrors', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[SyncErrors] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncErrors') IS NOT NULL AND COL_LENGTH('dbo.SyncErrors', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[SyncErrors] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncErrors') IS NOT NULL AND COL_LENGTH('dbo.SyncErrors', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[SyncErrors] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncErrors') IS NOT NULL AND COL_LENGTH('dbo.SyncErrors', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[SyncErrors] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncInbox') IS NOT NULL AND COL_LENGTH('dbo.SyncInbox', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[SyncInbox] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncInbox') IS NOT NULL AND COL_LENGTH('dbo.SyncInbox', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[SyncInbox] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncInbox') IS NOT NULL AND COL_LENGTH('dbo.SyncInbox', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[SyncInbox] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncInbox') IS NOT NULL AND COL_LENGTH('dbo.SyncInbox', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[SyncInbox] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncLog') IS NOT NULL AND COL_LENGTH('dbo.SyncLog', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[SyncLog] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncLog') IS NOT NULL AND COL_LENGTH('dbo.SyncLog', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[SyncLog] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncLog') IS NOT NULL AND COL_LENGTH('dbo.SyncLog', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[SyncLog] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncLog') IS NOT NULL AND COL_LENGTH('dbo.SyncLog', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[SyncLog] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncOutbox') IS NOT NULL AND COL_LENGTH('dbo.SyncOutbox', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[SyncOutbox] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncOutbox') IS NOT NULL AND COL_LENGTH('dbo.SyncOutbox', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[SyncOutbox] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncOutbox') IS NOT NULL AND COL_LENGTH('dbo.SyncOutbox', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[SyncOutbox] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncOutbox') IS NOT NULL AND COL_LENGTH('dbo.SyncOutbox', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[SyncOutbox] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncPullCursor') IS NOT NULL AND COL_LENGTH('dbo.SyncPullCursor', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[SyncPullCursor] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncPullCursor') IS NOT NULL AND COL_LENGTH('dbo.SyncPullCursor', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[SyncPullCursor] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncPullCursor') IS NOT NULL AND COL_LENGTH('dbo.SyncPullCursor', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[SyncPullCursor] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncPullCursor') IS NOT NULL AND COL_LENGTH('dbo.SyncPullCursor', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[SyncPullCursor] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncReceipts') IS NOT NULL AND COL_LENGTH('dbo.SyncReceipts', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[SyncReceipts] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncReceipts') IS NOT NULL AND COL_LENGTH('dbo.SyncReceipts', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[SyncReceipts] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.SyncReceipts') IS NOT NULL AND COL_LENGTH('dbo.SyncReceipts', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[SyncReceipts] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.SyncReceipts') IS NOT NULL AND COL_LENGTH('dbo.SyncReceipts', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[SyncReceipts] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.UnitLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.UnitLegacyCodes', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[UnitLegacyCodes] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.UnitLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.UnitLegacyCodes', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[UnitLegacyCodes] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.UnitLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.UnitLegacyCodes', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[UnitLegacyCodes] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.UnitLegacyCodes') IS NOT NULL AND COL_LENGTH('dbo.UnitLegacyCodes', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[UnitLegacyCodes] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.Units') IS NOT NULL AND COL_LENGTH('dbo.Units', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[Units] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Units') IS NOT NULL AND COL_LENGTH('dbo.Units', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[Units] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.Units') IS NOT NULL AND COL_LENGTH('dbo.Units', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[Units] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.Units') IS NOT NULL AND COL_LENGTH('dbo.Units', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[Units] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.batches') IS NOT NULL AND COL_LENGTH('dbo.batches', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[batches] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.batches') IS NOT NULL AND COL_LENGTH('dbo.batches', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[batches] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.batches') IS NOT NULL AND COL_LENGTH('dbo.batches', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[batches] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.batches') IS NOT NULL AND COL_LENGTH('dbo.batches', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[batches] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.branches') IS NOT NULL AND COL_LENGTH('dbo.branches', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[branches] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.branches') IS NOT NULL AND COL_LENGTH('dbo.branches', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[branches] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.branches') IS NOT NULL AND COL_LENGTH('dbo.branches', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[branches] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.branches') IS NOT NULL AND COL_LENGTH('dbo.branches', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[branches] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier') IS NOT NULL AND COL_LENGTH('dbo.cashier', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[cashier] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier') IS NOT NULL AND COL_LENGTH('dbo.cashier', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[cashier] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier') IS NOT NULL AND COL_LENGTH('dbo.cashier', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[cashier] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier') IS NOT NULL AND COL_LENGTH('dbo.cashier', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[cashier] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier_branches') IS NOT NULL AND COL_LENGTH('dbo.cashier_branches', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[cashier_branches] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier_branches') IS NOT NULL AND COL_LENGTH('dbo.cashier_branches', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[cashier_branches] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier_branches') IS NOT NULL AND COL_LENGTH('dbo.cashier_branches', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[cashier_branches] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier_branches') IS NOT NULL AND COL_LENGTH('dbo.cashier_branches', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[cashier_branches] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier_permission_overrides') IS NOT NULL AND COL_LENGTH('dbo.cashier_permission_overrides', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[cashier_permission_overrides] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier_permission_overrides') IS NOT NULL AND COL_LENGTH('dbo.cashier_permission_overrides', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[cashier_permission_overrides] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier_permission_overrides') IS NOT NULL AND COL_LENGTH('dbo.cashier_permission_overrides', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[cashier_permission_overrides] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier_permission_overrides') IS NOT NULL AND COL_LENGTH('dbo.cashier_permission_overrides', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[cashier_permission_overrides] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier_roles') IS NOT NULL AND COL_LENGTH('dbo.cashier_roles', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[cashier_roles] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier_roles') IS NOT NULL AND COL_LENGTH('dbo.cashier_roles', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[cashier_roles] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.cashier_roles') IS NOT NULL AND COL_LENGTH('dbo.cashier_roles', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[cashier_roles] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.cashier_roles') IS NOT NULL AND COL_LENGTH('dbo.cashier_roles', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[cashier_roles] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.couriers') IS NOT NULL AND COL_LENGTH('dbo.couriers', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[couriers] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.couriers') IS NOT NULL AND COL_LENGTH('dbo.couriers', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[couriers] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.couriers') IS NOT NULL AND COL_LENGTH('dbo.couriers', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[couriers] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.couriers') IS NOT NULL AND COL_LENGTH('dbo.couriers', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[couriers] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.delivery_order_lines') IS NOT NULL AND COL_LENGTH('dbo.delivery_order_lines', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[delivery_order_lines] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.delivery_order_lines') IS NOT NULL AND COL_LENGTH('dbo.delivery_order_lines', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[delivery_order_lines] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.delivery_order_lines') IS NOT NULL AND COL_LENGTH('dbo.delivery_order_lines', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[delivery_order_lines] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.delivery_order_lines') IS NOT NULL AND COL_LENGTH('dbo.delivery_order_lines', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[delivery_order_lines] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.delivery_orders') IS NOT NULL AND COL_LENGTH('dbo.delivery_orders', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[delivery_orders] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.delivery_orders') IS NOT NULL AND COL_LENGTH('dbo.delivery_orders', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[delivery_orders] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.delivery_orders') IS NOT NULL AND COL_LENGTH('dbo.delivery_orders', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[delivery_orders] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.delivery_orders') IS NOT NULL AND COL_LENGTH('dbo.delivery_orders', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[delivery_orders] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.delivery_settings') IS NOT NULL AND COL_LENGTH('dbo.delivery_settings', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[delivery_settings] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.delivery_settings') IS NOT NULL AND COL_LENGTH('dbo.delivery_settings', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[delivery_settings] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.delivery_settings') IS NOT NULL AND COL_LENGTH('dbo.delivery_settings', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[delivery_settings] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.delivery_settings') IS NOT NULL AND COL_LENGTH('dbo.delivery_settings', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[delivery_settings] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.document_counters') IS NOT NULL AND COL_LENGTH('dbo.document_counters', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[document_counters] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.document_counters') IS NOT NULL AND COL_LENGTH('dbo.document_counters', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[document_counters] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.document_counters') IS NOT NULL AND COL_LENGTH('dbo.document_counters', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[document_counters] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.document_counters') IS NOT NULL AND COL_LENGTH('dbo.document_counters', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[document_counters] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.item_daily_sales') IS NOT NULL AND COL_LENGTH('dbo.item_daily_sales', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[item_daily_sales] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.item_daily_sales') IS NOT NULL AND COL_LENGTH('dbo.item_daily_sales', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[item_daily_sales] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.item_daily_sales') IS NOT NULL AND COL_LENGTH('dbo.item_daily_sales', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[item_daily_sales] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.item_daily_sales') IS NOT NULL AND COL_LENGTH('dbo.item_daily_sales', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[item_daily_sales] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.items') IS NOT NULL AND COL_LENGTH('dbo.items', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[items] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.items') IS NOT NULL AND COL_LENGTH('dbo.items', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[items] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.items') IS NOT NULL AND COL_LENGTH('dbo.items', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[items] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.items') IS NOT NULL AND COL_LENGTH('dbo.items', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[items] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.notification_deliveries') IS NOT NULL AND COL_LENGTH('dbo.notification_deliveries', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[notification_deliveries] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.notification_deliveries') IS NOT NULL AND COL_LENGTH('dbo.notification_deliveries', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[notification_deliveries] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.notification_deliveries') IS NOT NULL AND COL_LENGTH('dbo.notification_deliveries', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[notification_deliveries] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.notification_deliveries') IS NOT NULL AND COL_LENGTH('dbo.notification_deliveries', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[notification_deliveries] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.offers') IS NOT NULL AND COL_LENGTH('dbo.offers', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[offers] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.offers') IS NOT NULL AND COL_LENGTH('dbo.offers', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[offers] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.offers') IS NOT NULL AND COL_LENGTH('dbo.offers', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[offers] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.offers') IS NOT NULL AND COL_LENGTH('dbo.offers', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[offers] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.payments') IS NOT NULL AND COL_LENGTH('dbo.payments', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[payments] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.payments') IS NOT NULL AND COL_LENGTH('dbo.payments', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[payments] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.payments') IS NOT NULL AND COL_LENGTH('dbo.payments', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[payments] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.payments') IS NOT NULL AND COL_LENGTH('dbo.payments', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[payments] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.permissions') IS NOT NULL AND COL_LENGTH('dbo.permissions', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[permissions] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.permissions') IS NOT NULL AND COL_LENGTH('dbo.permissions', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[permissions] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.permissions') IS NOT NULL AND COL_LENGTH('dbo.permissions', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[permissions] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.permissions') IS NOT NULL AND COL_LENGTH('dbo.permissions', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[permissions] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_invoices') IS NOT NULL AND COL_LENGTH('dbo.purchase_invoices', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_invoices] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_invoices') IS NOT NULL AND COL_LENGTH('dbo.purchase_invoices', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_invoices] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_invoices') IS NOT NULL AND COL_LENGTH('dbo.purchase_invoices', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[purchase_invoices] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_invoices') IS NOT NULL AND COL_LENGTH('dbo.purchase_invoices', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[purchase_invoices] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_lines', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_lines] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_lines', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_lines] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_lines', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[purchase_lines] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_lines', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[purchase_lines] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_order_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_lines', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_order_lines] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_order_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_lines', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_order_lines] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_order_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_lines', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[purchase_order_lines] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_order_lines') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_lines', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[purchase_order_lines] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_order_sources') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_sources', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_order_sources] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_order_sources') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_sources', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_order_sources] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_order_sources') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_sources', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[purchase_order_sources] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_order_sources') IS NOT NULL AND COL_LENGTH('dbo.purchase_order_sources', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[purchase_order_sources] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_orders') IS NOT NULL AND COL_LENGTH('dbo.purchase_orders', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_orders] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_orders') IS NOT NULL AND COL_LENGTH('dbo.purchase_orders', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[purchase_orders] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.purchase_orders') IS NOT NULL AND COL_LENGTH('dbo.purchase_orders', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[purchase_orders] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.purchase_orders') IS NOT NULL AND COL_LENGTH('dbo.purchase_orders', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[purchase_orders] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.receiving_backup_events') IS NOT NULL AND COL_LENGTH('dbo.receiving_backup_events', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[receiving_backup_events] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.receiving_backup_events') IS NOT NULL AND COL_LENGTH('dbo.receiving_backup_events', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[receiving_backup_events] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.receiving_backup_events') IS NOT NULL AND COL_LENGTH('dbo.receiving_backup_events', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[receiving_backup_events] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.receiving_backup_events') IS NOT NULL AND COL_LENGTH('dbo.receiving_backup_events', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[receiving_backup_events] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.replenishment_policies') IS NOT NULL AND COL_LENGTH('dbo.replenishment_policies', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[replenishment_policies] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.replenishment_policies') IS NOT NULL AND COL_LENGTH('dbo.replenishment_policies', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[replenishment_policies] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.replenishment_policies') IS NOT NULL AND COL_LENGTH('dbo.replenishment_policies', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[replenishment_policies] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.replenishment_policies') IS NOT NULL AND COL_LENGTH('dbo.replenishment_policies', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[replenishment_policies] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.replenishment_request_lines') IS NOT NULL AND COL_LENGTH('dbo.replenishment_request_lines', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[replenishment_request_lines] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.replenishment_request_lines') IS NOT NULL AND COL_LENGTH('dbo.replenishment_request_lines', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[replenishment_request_lines] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.replenishment_request_lines') IS NOT NULL AND COL_LENGTH('dbo.replenishment_request_lines', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[replenishment_request_lines] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.replenishment_request_lines') IS NOT NULL AND COL_LENGTH('dbo.replenishment_request_lines', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[replenishment_request_lines] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.replenishment_requests') IS NOT NULL AND COL_LENGTH('dbo.replenishment_requests', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[replenishment_requests] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.replenishment_requests') IS NOT NULL AND COL_LENGTH('dbo.replenishment_requests', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[replenishment_requests] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.replenishment_requests') IS NOT NULL AND COL_LENGTH('dbo.replenishment_requests', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[replenishment_requests] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.replenishment_requests') IS NOT NULL AND COL_LENGTH('dbo.replenishment_requests', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[replenishment_requests] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.return_lines') IS NOT NULL AND COL_LENGTH('dbo.return_lines', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[return_lines] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.return_lines') IS NOT NULL AND COL_LENGTH('dbo.return_lines', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[return_lines] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.return_lines') IS NOT NULL AND COL_LENGTH('dbo.return_lines', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[return_lines] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.return_lines') IS NOT NULL AND COL_LENGTH('dbo.return_lines', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[return_lines] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.return_records') IS NOT NULL AND COL_LENGTH('dbo.return_records', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.return_records') IS NOT NULL AND COL_LENGTH('dbo.return_records', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.return_records') IS NOT NULL AND COL_LENGTH('dbo.return_records', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.return_records') IS NOT NULL AND COL_LENGTH('dbo.return_records', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.role_permissions') IS NOT NULL AND COL_LENGTH('dbo.role_permissions', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[role_permissions] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.role_permissions') IS NOT NULL AND COL_LENGTH('dbo.role_permissions', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[role_permissions] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.role_permissions') IS NOT NULL AND COL_LENGTH('dbo.role_permissions', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[role_permissions] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.role_permissions') IS NOT NULL AND COL_LENGTH('dbo.role_permissions', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[role_permissions] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.roles') IS NOT NULL AND COL_LENGTH('dbo.roles', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[roles] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.roles') IS NOT NULL AND COL_LENGTH('dbo.roles', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[roles] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.roles') IS NOT NULL AND COL_LENGTH('dbo.roles', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[roles] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.roles') IS NOT NULL AND COL_LENGTH('dbo.roles', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[roles] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.sale_lines') IS NOT NULL AND COL_LENGTH('dbo.sale_lines', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.sale_lines') IS NOT NULL AND COL_LENGTH('dbo.sale_lines', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.sale_lines') IS NOT NULL AND COL_LENGTH('dbo.sale_lines', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.sale_lines') IS NOT NULL AND COL_LENGTH('dbo.sale_lines', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[sale_lines] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.sales') IS NOT NULL AND COL_LENGTH('dbo.sales', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[sales] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.sales') IS NOT NULL AND COL_LENGTH('dbo.sales', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[sales] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.sales') IS NOT NULL AND COL_LENGTH('dbo.sales', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[sales] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.sales') IS NOT NULL AND COL_LENGTH('dbo.sales', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[sales] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.stock_transfer_lines') IS NOT NULL AND COL_LENGTH('dbo.stock_transfer_lines', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[stock_transfer_lines] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.stock_transfer_lines') IS NOT NULL AND COL_LENGTH('dbo.stock_transfer_lines', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[stock_transfer_lines] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.stock_transfer_lines') IS NOT NULL AND COL_LENGTH('dbo.stock_transfer_lines', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[stock_transfer_lines] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.stock_transfer_lines') IS NOT NULL AND COL_LENGTH('dbo.stock_transfer_lines', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[stock_transfer_lines] ADD [UpdatedById] INT NULL;
IF OBJECT_ID(N'dbo.stock_transfers') IS NOT NULL AND COL_LENGTH('dbo.stock_transfers', 'CreatedBy') IS NULL
    ALTER TABLE [dbo].[stock_transfers] ADD [CreatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.stock_transfers') IS NOT NULL AND COL_LENGTH('dbo.stock_transfers', 'UpdatedBy') IS NULL
    ALTER TABLE [dbo].[stock_transfers] ADD [UpdatedBy] NVARCHAR(30) NULL;
IF OBJECT_ID(N'dbo.stock_transfers') IS NOT NULL AND COL_LENGTH('dbo.stock_transfers', 'CreatedById') IS NULL
    ALTER TABLE [dbo].[stock_transfers] ADD [CreatedById] INT NULL;
IF OBJECT_ID(N'dbo.stock_transfers') IS NOT NULL AND COL_LENGTH('dbo.stock_transfers', 'UpdatedById') IS NULL
    ALTER TABLE [dbo].[stock_transfers] ADD [UpdatedById] INT NULL;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
