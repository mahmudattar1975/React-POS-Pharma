-- Phase 5.4 (Governance §14): inter-branch stock transfer ledger.
--
-- A transfer request is opened by the source branch and decided by an administrator. Approval is
-- applied by the server as an atomic movement: decrement the source batch, then increment (or
-- create) the destination batch. The browser's localStorage stock is deliberately NOT written here.
--
-- APPLY (same manual sqlcmd flow as earlier migrations on the shared dotnet_pos database):
--   1. Full backup of dotnet_pos first.
--   2. sqlcmd -S <server> -d dotnet_pos -f 65001 -i migration.sql
--   3. npx prisma migrate resolve --applied 20261209160000_stock_transfers
--   4. Restart the server so Prisma can pick up the schema (generate happens on the next deploy).
--
-- ROLLBACK:
--   DROP TABLE dbo.stock_transfer_lines;
--   DROP TABLE dbo.stock_transfers;
--   DROP SEQUENCE dbo.stock_transfer_no_seq;

BEGIN TRY
BEGIN TRAN;

IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE [name] = N'stock_transfer_no_seq' AND [schema_id] = SCHEMA_ID(N'dbo'))
BEGIN
    CREATE SEQUENCE [dbo].[stock_transfer_no_seq] AS INT START WITH 1 INCREMENT BY 1;
END;

IF OBJECT_ID(N'dbo.stock_transfers') IS NULL
BEGIN
    CREATE TABLE [dbo].[stock_transfers] (
        [id] NVARCHAR(100) NOT NULL,
        [transferNo] NVARCHAR(50) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL CONSTRAINT [DF_stock_transfers_companyId] DEFAULT N'cc-co-001',
        [fromBranchId] NVARCHAR(100) NOT NULL,
        [toBranchId] NVARCHAR(100) NOT NULL,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_stock_transfers_status] DEFAULT N'pending',
        [notes] NVARCHAR(1000) NULL,
        [requestedBy] NVARCHAR(100) NULL,
        [requestedAt] DATETIME2 NOT NULL CONSTRAINT [DF_stock_transfers_requestedAt] DEFAULT SYSDATETIME(),
        [decidedBy] NVARCHAR(100) NULL,
        [decidedAt] DATETIME2 NULL,
        [decisionNote] NVARCHAR(1000) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_stock_transfers_createdAt] DEFAULT SYSDATETIME(),
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_stock_transfers_updatedAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [stock_transfers_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [stock_transfers_transferNo_key] UNIQUE NONCLUSTERED ([transferNo]),
        CONSTRAINT [FK_stock_transfers_from_branch_company]
            FOREIGN KEY ([companyId], [fromBranchId]) REFERENCES [dbo].[branches]([companyId], [id])
            ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [FK_stock_transfers_to_branch_company]
            FOREIGN KEY ([companyId], [toBranchId]) REFERENCES [dbo].[branches]([companyId], [id])
            ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [stock_transfers_companyId_status_requestedAt_idx]
        ON [dbo].[stock_transfers]([companyId], [status], [requestedAt]);
    CREATE NONCLUSTERED INDEX [stock_transfers_companyId_fromBranchId_status_idx]
        ON [dbo].[stock_transfers]([companyId], [fromBranchId], [status]);
    CREATE NONCLUSTERED INDEX [stock_transfers_companyId_toBranchId_status_idx]
        ON [dbo].[stock_transfers]([companyId], [toBranchId], [status]);
END;

IF OBJECT_ID(N'dbo.stock_transfer_lines') IS NULL
BEGIN
    CREATE TABLE [dbo].[stock_transfer_lines] (
        [id] NVARCHAR(100) NOT NULL,
        [transferId] NVARCHAR(100) NOT NULL,
        [lineNo] INT NOT NULL,
        [itemId] NVARCHAR(100) NOT NULL,
        [itemRowId] DECIMAL(8, 0) NOT NULL,
        [itemNameEn] NVARCHAR(100) NOT NULL,
        [itemNameAr] NVARCHAR(200) NOT NULL,
        [batchNo] NVARCHAR(50) NOT NULL,
        [qty] INT NOT NULL,
        [unitCost] DECIMAL(12, 3) NULL,
        CONSTRAINT [stock_transfer_lines_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [stock_transfer_lines_transferId_lineNo_key] UNIQUE NONCLUSTERED ([transferId], [lineNo]),
        CONSTRAINT [FK_stock_transfer_lines_transfer]
            FOREIGN KEY ([transferId]) REFERENCES [dbo].[stock_transfers]([id])
            ON DELETE CASCADE ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [stock_transfer_lines_transferId_idx]
        ON [dbo].[stock_transfer_lines]([transferId]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
