-- Follow-up to 20261210150000_audit_username_30: the Phase B/C shift-session tables
-- (cash_session, shift_cash_count_detail, shift_cash_movement, shift_closing_payment)
-- were created by parallel EF migrations after that migration was generated, with
-- CreatedBy/UpdatedBy at NVARCHAR(100) NOT NULL. Shrink them to NVARCHAR(30) NOT NULL
-- (nullability preserved) so every audit text column in the database is 30 chars.
--
-- APPLY (same manual sqlcmd flow as earlier migrations):
--   1. Full backup of dotnet_pos first.
--   2. sqlcmd -S <server> -d dotnet_pos -f 65001 -i migration.sql
--   3. npx prisma migrate resolve --applied 20261210160000_audit_username_30_shift_tables

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET ARITHABORT ON;

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cash_session') AND name = N'CreatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[cash_session] ALTER COLUMN [CreatedBy] NVARCHAR(30) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cash_session') AND name = N'UpdatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[cash_session] ALTER COLUMN [UpdatedBy] NVARCHAR(30) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_count_detail') AND name = N'CreatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[shift_cash_count_detail] ALTER COLUMN [CreatedBy] NVARCHAR(30) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_count_detail') AND name = N'UpdatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[shift_cash_count_detail] ALTER COLUMN [UpdatedBy] NVARCHAR(30) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_movement') AND name = N'CreatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[shift_cash_movement] ALTER COLUMN [CreatedBy] NVARCHAR(30) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_movement') AND name = N'UpdatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[shift_cash_movement] ALTER COLUMN [UpdatedBy] NVARCHAR(30) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_closing_payment') AND name = N'CreatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[shift_closing_payment] ALTER COLUMN [CreatedBy] NVARCHAR(30) NOT NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_closing_payment') AND name = N'UpdatedBy' AND max_length = 200)
    ALTER TABLE [dbo].[shift_closing_payment] ALTER COLUMN [UpdatedBy] NVARCHAR(30) NOT NULL;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;

-- ROLLBACK (manual; uncomment to run):
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cash_session') AND name = N'CreatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[cash_session] ALTER COLUMN [CreatedBy] NVARCHAR(100) NOT NULL;
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.cash_session') AND name = N'UpdatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[cash_session] ALTER COLUMN [UpdatedBy] NVARCHAR(100) NOT NULL;
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_count_detail') AND name = N'CreatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[shift_cash_count_detail] ALTER COLUMN [CreatedBy] NVARCHAR(100) NOT NULL;
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_count_detail') AND name = N'UpdatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[shift_cash_count_detail] ALTER COLUMN [UpdatedBy] NVARCHAR(100) NOT NULL;
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_movement') AND name = N'CreatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[shift_cash_movement] ALTER COLUMN [CreatedBy] NVARCHAR(100) NOT NULL;
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_cash_movement') AND name = N'UpdatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[shift_cash_movement] ALTER COLUMN [UpdatedBy] NVARCHAR(100) NOT NULL;
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_closing_payment') AND name = N'CreatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[shift_closing_payment] ALTER COLUMN [CreatedBy] NVARCHAR(100) NOT NULL;
-- IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.shift_closing_payment') AND name = N'UpdatedBy' AND max_length = 60)
--     ALTER TABLE [dbo].[shift_closing_payment] ALTER COLUMN [UpdatedBy] NVARCHAR(100) NOT NULL;
