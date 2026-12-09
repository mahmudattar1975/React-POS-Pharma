-- Audit columns (CreatedBy/UpdatedBy) on every business table in dotnet_pos.
--
-- Who added / who last modified each row, stamped server-side from the verified JWT
-- identity (Prisma extension + EF SaveChanges interceptor; raw-SQL writers stamp
-- explicitly). Nullable: historical rows stay NULL (actor unknown), new writes always
-- stamp. Excluded: EF/Prisma migration history and the items_<hash> shadow copies.
--
-- APPLY (same manual sqlcmd flow as earlier migrations):
--   1. Full backup of dotnet_pos first.
--   2. sqlcmd -S <server> -d dotnet_pos -f 65001 -i migration.sql
--   3. npx prisma migrate resolve --applied 20261210130000_audit_columns
--   4. Restart the server so Prisma can pick up the schema (generate happens on the next deploy).

BEGIN TRY
BEGIN TRAN;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.batches') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[batches] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.batches') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[batches] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.branches') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[branches] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.branches') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[branches] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.BrandMaster') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[BrandMaster] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.BrandMaster') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[BrandMaster] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cashier') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[cashier] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cashier') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[cashier] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CatalogueVersion') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[CatalogueVersion] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CatalogueVersion') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[CatalogueVersion] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Categories') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[Categories] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Categories') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[Categories] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.commission_item') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[commission_item] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.commission_item') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[commission_item] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.couriers') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[couriers] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.couriers') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[couriers] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CustVendor') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[CustVendor] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CustVendor') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[CustVendor] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_order_lines') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[delivery_order_lines] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_order_lines') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[delivery_order_lines] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_orders') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[delivery_orders] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_orders') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[delivery_orders] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_settings') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[delivery_settings] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_settings') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[delivery_settings] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.document_counters') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[document_counters] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.document_counters') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[document_counters] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.item_daily_sales') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[item_daily_sales] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.item_daily_sales') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[item_daily_sales] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ItemBarcodes') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[ItemBarcodes] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ItemBarcodes') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[ItemBarcodes] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.items') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[items] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.items') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[items] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Locations') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[Locations] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Locations') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[Locations] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ManufacturerLegacyCodes') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[ManufacturerLegacyCodes] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ManufacturerLegacyCodes') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[ManufacturerLegacyCodes] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Manufacturers') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[Manufacturers] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Manufacturers') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[Manufacturers] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.notification_deliveries') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[notification_deliveries] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.notification_deliveries') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[notification_deliveries] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.offers') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[offers] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.offers') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[offers] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.payments') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[payments] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.payments') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[payments] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[pos] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[pos] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_item') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[pos_item] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_item') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[pos_item] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_payment') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[pos_payment] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_payment') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[pos_payment] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[pos_return] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[pos_return] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return_item') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[pos_return_item] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return_item') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[pos_return_item] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_invoices') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[purchase_invoices] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_invoices') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[purchase_invoices] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_lines') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[purchase_lines] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_lines') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[purchase_lines] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_lines') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[purchase_order_lines] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_lines') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[purchase_order_lines] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_sources') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[purchase_order_sources] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_sources') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[purchase_order_sources] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_orders') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[purchase_orders] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.receiving_backup_events') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[receiving_backup_events] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.receiving_backup_events') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[receiving_backup_events] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_policies') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[replenishment_policies] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_request_lines') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[replenishment_request_lines] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_request_lines') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[replenishment_request_lines] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_requests') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[replenishment_requests] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_requests') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[replenishment_requests] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_lines') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[return_lines] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_lines') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[return_lines] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_records') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[return_records] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_records') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[return_records] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sale_lines') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[sale_lines] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sale_lines') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[sale_lines] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sales') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[sales] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sales') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[sales] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[shift] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[shift] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfer_lines') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[stock_transfer_lines] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfer_lines') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[stock_transfer_lines] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfers') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[stock_transfers] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfers') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[stock_transfers] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.UnitLegacyCodes') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[UnitLegacyCodes] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.UnitLegacyCodes') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[UnitLegacyCodes] ADD [UpdatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Units') AND name = N'CreatedBy')
    ALTER TABLE [dbo].[Units] ADD [CreatedBy] NVARCHAR(100) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Units') AND name = N'UpdatedBy')
    ALTER TABLE [dbo].[Units] ADD [UpdatedBy] NVARCHAR(100) NULL;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;

-- ROLLBACK (manual; uncomment to run):
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Units') AND name = N'CreatedBy') ALTER TABLE [dbo].[Units] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Units') AND name = N'UpdatedBy') ALTER TABLE [dbo].[Units] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.UnitLegacyCodes') AND name = N'CreatedBy') ALTER TABLE [dbo].[UnitLegacyCodes] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.UnitLegacyCodes') AND name = N'UpdatedBy') ALTER TABLE [dbo].[UnitLegacyCodes] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfers') AND name = N'CreatedBy') ALTER TABLE [dbo].[stock_transfers] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfers') AND name = N'UpdatedBy') ALTER TABLE [dbo].[stock_transfers] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfer_lines') AND name = N'CreatedBy') ALTER TABLE [dbo].[stock_transfer_lines] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.stock_transfer_lines') AND name = N'UpdatedBy') ALTER TABLE [dbo].[stock_transfer_lines] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift') AND name = N'CreatedBy') ALTER TABLE [dbo].[shift] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift') AND name = N'UpdatedBy') ALTER TABLE [dbo].[shift] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sales') AND name = N'CreatedBy') ALTER TABLE [dbo].[sales] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sales') AND name = N'UpdatedBy') ALTER TABLE [dbo].[sales] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sale_lines') AND name = N'CreatedBy') ALTER TABLE [dbo].[sale_lines] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.sale_lines') AND name = N'UpdatedBy') ALTER TABLE [dbo].[sale_lines] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_records') AND name = N'CreatedBy') ALTER TABLE [dbo].[return_records] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_records') AND name = N'UpdatedBy') ALTER TABLE [dbo].[return_records] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_lines') AND name = N'CreatedBy') ALTER TABLE [dbo].[return_lines] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.return_lines') AND name = N'UpdatedBy') ALTER TABLE [dbo].[return_lines] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_requests') AND name = N'CreatedBy') ALTER TABLE [dbo].[replenishment_requests] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_requests') AND name = N'UpdatedBy') ALTER TABLE [dbo].[replenishment_requests] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_request_lines') AND name = N'CreatedBy') ALTER TABLE [dbo].[replenishment_request_lines] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_request_lines') AND name = N'UpdatedBy') ALTER TABLE [dbo].[replenishment_request_lines] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_policies') AND name = N'CreatedBy') ALTER TABLE [dbo].[replenishment_policies] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.replenishment_policies') AND name = N'UpdatedBy') ALTER TABLE [dbo].[replenishment_policies] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.receiving_backup_events') AND name = N'CreatedBy') ALTER TABLE [dbo].[receiving_backup_events] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.receiving_backup_events') AND name = N'UpdatedBy') ALTER TABLE [dbo].[receiving_backup_events] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_orders') AND name = N'CreatedBy') ALTER TABLE [dbo].[purchase_orders] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_orders') AND name = N'UpdatedBy') ALTER TABLE [dbo].[purchase_orders] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_sources') AND name = N'CreatedBy') ALTER TABLE [dbo].[purchase_order_sources] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_sources') AND name = N'UpdatedBy') ALTER TABLE [dbo].[purchase_order_sources] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_lines') AND name = N'CreatedBy') ALTER TABLE [dbo].[purchase_order_lines] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_order_lines') AND name = N'UpdatedBy') ALTER TABLE [dbo].[purchase_order_lines] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_lines') AND name = N'CreatedBy') ALTER TABLE [dbo].[purchase_lines] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_lines') AND name = N'UpdatedBy') ALTER TABLE [dbo].[purchase_lines] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_invoices') AND name = N'CreatedBy') ALTER TABLE [dbo].[purchase_invoices] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.purchase_invoices') AND name = N'UpdatedBy') ALTER TABLE [dbo].[purchase_invoices] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return_item') AND name = N'CreatedBy') ALTER TABLE [dbo].[pos_return_item] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return_item') AND name = N'UpdatedBy') ALTER TABLE [dbo].[pos_return_item] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return') AND name = N'CreatedBy') ALTER TABLE [dbo].[pos_return] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_return') AND name = N'UpdatedBy') ALTER TABLE [dbo].[pos_return] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_payment') AND name = N'CreatedBy') ALTER TABLE [dbo].[pos_payment] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_payment') AND name = N'UpdatedBy') ALTER TABLE [dbo].[pos_payment] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_item') AND name = N'CreatedBy') ALTER TABLE [dbo].[pos_item] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos_item') AND name = N'UpdatedBy') ALTER TABLE [dbo].[pos_item] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos') AND name = N'CreatedBy') ALTER TABLE [dbo].[pos] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.pos') AND name = N'UpdatedBy') ALTER TABLE [dbo].[pos] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.payments') AND name = N'CreatedBy') ALTER TABLE [dbo].[payments] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.payments') AND name = N'UpdatedBy') ALTER TABLE [dbo].[payments] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.offers') AND name = N'CreatedBy') ALTER TABLE [dbo].[offers] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.offers') AND name = N'UpdatedBy') ALTER TABLE [dbo].[offers] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.notification_deliveries') AND name = N'CreatedBy') ALTER TABLE [dbo].[notification_deliveries] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.notification_deliveries') AND name = N'UpdatedBy') ALTER TABLE [dbo].[notification_deliveries] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Manufacturers') AND name = N'CreatedBy') ALTER TABLE [dbo].[Manufacturers] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Manufacturers') AND name = N'UpdatedBy') ALTER TABLE [dbo].[Manufacturers] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ManufacturerLegacyCodes') AND name = N'CreatedBy') ALTER TABLE [dbo].[ManufacturerLegacyCodes] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ManufacturerLegacyCodes') AND name = N'UpdatedBy') ALTER TABLE [dbo].[ManufacturerLegacyCodes] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Locations') AND name = N'CreatedBy') ALTER TABLE [dbo].[Locations] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Locations') AND name = N'UpdatedBy') ALTER TABLE [dbo].[Locations] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.items') AND name = N'CreatedBy') ALTER TABLE [dbo].[items] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.items') AND name = N'UpdatedBy') ALTER TABLE [dbo].[items] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ItemBarcodes') AND name = N'CreatedBy') ALTER TABLE [dbo].[ItemBarcodes] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.ItemBarcodes') AND name = N'UpdatedBy') ALTER TABLE [dbo].[ItemBarcodes] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.item_daily_sales') AND name = N'CreatedBy') ALTER TABLE [dbo].[item_daily_sales] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.item_daily_sales') AND name = N'UpdatedBy') ALTER TABLE [dbo].[item_daily_sales] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.document_counters') AND name = N'CreatedBy') ALTER TABLE [dbo].[document_counters] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.document_counters') AND name = N'UpdatedBy') ALTER TABLE [dbo].[document_counters] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_settings') AND name = N'CreatedBy') ALTER TABLE [dbo].[delivery_settings] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_settings') AND name = N'UpdatedBy') ALTER TABLE [dbo].[delivery_settings] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_orders') AND name = N'CreatedBy') ALTER TABLE [dbo].[delivery_orders] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_orders') AND name = N'UpdatedBy') ALTER TABLE [dbo].[delivery_orders] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_order_lines') AND name = N'CreatedBy') ALTER TABLE [dbo].[delivery_order_lines] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.delivery_order_lines') AND name = N'UpdatedBy') ALTER TABLE [dbo].[delivery_order_lines] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CustVendor') AND name = N'CreatedBy') ALTER TABLE [dbo].[CustVendor] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CustVendor') AND name = N'UpdatedBy') ALTER TABLE [dbo].[CustVendor] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.couriers') AND name = N'CreatedBy') ALTER TABLE [dbo].[couriers] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.couriers') AND name = N'UpdatedBy') ALTER TABLE [dbo].[couriers] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.commission_item') AND name = N'CreatedBy') ALTER TABLE [dbo].[commission_item] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.commission_item') AND name = N'UpdatedBy') ALTER TABLE [dbo].[commission_item] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Categories') AND name = N'CreatedBy') ALTER TABLE [dbo].[Categories] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Categories') AND name = N'UpdatedBy') ALTER TABLE [dbo].[Categories] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CatalogueVersion') AND name = N'CreatedBy') ALTER TABLE [dbo].[CatalogueVersion] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CatalogueVersion') AND name = N'UpdatedBy') ALTER TABLE [dbo].[CatalogueVersion] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cashier') AND name = N'CreatedBy') ALTER TABLE [dbo].[cashier] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cashier') AND name = N'UpdatedBy') ALTER TABLE [dbo].[cashier] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.BrandMaster') AND name = N'CreatedBy') ALTER TABLE [dbo].[BrandMaster] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.BrandMaster') AND name = N'UpdatedBy') ALTER TABLE [dbo].[BrandMaster] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.branches') AND name = N'CreatedBy') ALTER TABLE [dbo].[branches] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.branches') AND name = N'UpdatedBy') ALTER TABLE [dbo].[branches] DROP COLUMN [UpdatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.batches') AND name = N'CreatedBy') ALTER TABLE [dbo].[batches] DROP COLUMN [CreatedBy];
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.batches') AND name = N'UpdatedBy') ALTER TABLE [dbo].[batches] DROP COLUMN [UpdatedBy];
