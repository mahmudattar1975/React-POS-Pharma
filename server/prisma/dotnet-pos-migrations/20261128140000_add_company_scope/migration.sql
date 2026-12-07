-- SEC-07 residual ledger scope for the external dotnet_pos database.
-- DESIGN / STAGED ONLY: this file has NOT been applied to any database.
-- Superseded note (2026-12-07): dbo.item was later removed by
-- 20261207120000_remove_legacy_item_master; the ledger now keys by Barcode.
-- Local preflight found duplicate pos.InvoiceNo groups (3) and duplicate
-- pos_item (PosId, ItemId) groups (2), so UNIQUE indexes are deferred until
-- those rows are mapped to branches and reviewed. No business row is deleted.

IF OBJECT_ID(N'dbo.company', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.company (
        [Id]        NVARCHAR(100) NOT NULL CONSTRAINT [PK_company] PRIMARY KEY CLUSTERED,
        [Name]      NVARCHAR(100) NOT NULL,
        [IsActive]  BIT NOT NULL CONSTRAINT [DF_company_IsActive] DEFAULT 1,
        [CreatedOn] DATETIME2 NOT NULL CONSTRAINT [DF_company_CreatedOn] DEFAULT SYSUTCDATETIME()
    );
END
GO

IF OBJECT_ID(N'dbo.company_branch', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.company_branch (
        [CompanyId] NVARCHAR(100) NOT NULL,
        [BranchId]  NVARCHAR(100) NOT NULL,
        [Name]      NVARCHAR(100) NOT NULL,
        [IsActive]  BIT NOT NULL CONSTRAINT [DF_company_branch_IsActive] DEFAULT 1,
        CONSTRAINT [PK_company_branch] PRIMARY KEY CLUSTERED ([CompanyId], [BranchId]),
        CONSTRAINT [FK_company_branch_company] FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id])
    );
END
GO

-- Seed only after owner confirmation and branch-key verification.
-- INSERT dbo.company ([Id], [Name]) VALUES (N'cc-co-001', N'Default company');
-- INSERT dbo.company_branch ([CompanyId], [BranchId], [Name])
-- VALUES (N'cc-co-001', N'cc-br-001', N'Default branch');
-- GO

IF COL_LENGTH(N'dbo.cashier', N'CompanyId') IS NULL
BEGIN
    ALTER TABLE dbo.cashier
        ADD [CompanyId] NVARCHAR(100) NOT NULL
            CONSTRAINT [DF_cashier_CompanyId] DEFAULT N'cc-co-001';
END
GO

IF COL_LENGTH(N'dbo.cashier', N'BranchId') IS NULL
BEGIN
    ALTER TABLE dbo.cashier
        ADD [BranchId] NVARCHAR(100) NULL;
END
GO

IF COL_LENGTH(N'dbo.commission_item', N'CompanyId') IS NULL
BEGIN
    ALTER TABLE dbo.commission_item
        ADD [CompanyId] NVARCHAR(100) NOT NULL
            CONSTRAINT [DF_commission_item_CompanyId] DEFAULT N'cc-co-001';
END
GO

IF COL_LENGTH(N'dbo.pos', N'CompanyId') IS NULL
BEGIN
    ALTER TABLE dbo.pos
        ADD [CompanyId] NVARCHAR(100) NOT NULL
            CONSTRAINT [DF_pos_CompanyId] DEFAULT N'cc-co-001';
END
GO

IF COL_LENGTH(N'dbo.pos', N'BranchId') IS NULL
BEGIN
    ALTER TABLE dbo.pos
        ADD [BranchId] NVARCHAR(100) NOT NULL
            CONSTRAINT [DF_pos_BranchId] DEFAULT N'cc-br-001';
END
GO

IF COL_LENGTH(N'dbo.pos_item', N'CompanyId') IS NULL
BEGIN
    ALTER TABLE dbo.pos_item
        ADD [CompanyId] NVARCHAR(100) NOT NULL
            CONSTRAINT [DF_pos_item_CompanyId] DEFAULT N'cc-co-001';
END
GO

IF COL_LENGTH(N'dbo.pos_item', N'BranchId') IS NULL
BEGIN
    ALTER TABLE dbo.pos_item
        ADD [BranchId] NVARCHAR(100) NOT NULL
            CONSTRAINT [DF_pos_item_BranchId] DEFAULT N'cc-br-001';
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE [name] = N'FK_cashier_company')
BEGIN
    ALTER TABLE dbo.cashier ADD CONSTRAINT [FK_cashier_company]
        FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE [name] = N'FK_commission_item_company')
BEGIN
    ALTER TABLE dbo.commission_item ADD CONSTRAINT [FK_commission_item_company]
        FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE [name] = N'FK_pos_company')
BEGIN
    ALTER TABLE dbo.pos ADD CONSTRAINT [FK_pos_company]
        FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE [name] = N'FK_pos_item_company')
BEGIN
    ALTER TABLE dbo.pos_item ADD CONSTRAINT [FK_pos_item_company]
        FOREIGN KEY ([CompanyId]) REFERENCES dbo.company([Id]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_cashier_company_username' AND [object_id] = OBJECT_ID(N'dbo.cashier'))
BEGIN
    CREATE INDEX [IX_cashier_company_username]
        ON dbo.cashier([CompanyId], [Username]) WHERE [IsActive] = 1;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_commission_item_company_item' AND [object_id] = OBJECT_ID(N'dbo.commission_item'))
BEGIN
    CREATE INDEX [IX_commission_item_company_item]
        ON dbo.commission_item([CompanyId], [ItemId]) WHERE [IsActive] = 1;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_pos_company_branch_invoice' AND [object_id] = OBJECT_ID(N'dbo.pos'))
BEGIN
    CREATE INDEX [IX_pos_company_branch_invoice]
        ON dbo.pos([CompanyId], [BranchId], [InvoiceNo]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_pos_company_branch_date' AND [object_id] = OBJECT_ID(N'dbo.pos'))
BEGIN
    CREATE INDEX [IX_pos_company_branch_date]
        ON dbo.pos([CompanyId], [BranchId], [SaleDate] DESC, [Id]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_pos_item_company_pos_item' AND [object_id] = OBJECT_ID(N'dbo.pos_item'))
BEGIN
    CREATE INDEX [IX_pos_item_company_pos_item]
        ON dbo.pos_item([CompanyId], [PosId], [ItemId]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_pos_item_company_item' AND [object_id] = OBJECT_ID(N'dbo.pos_item'))
BEGIN
    CREATE INDEX [IX_pos_item_company_item]
        ON dbo.pos_item([CompanyId], [ItemId]);
END
GO

-- DEFERRED until duplicate preflight is clean and legacy branch mapping is approved:
-- ALTER TABLE dbo.pos ADD CONSTRAINT [UQ_pos_tenant] UNIQUE ([CompanyId], [BranchId], [Id]);
-- ALTER TABLE dbo.pos_item ADD CONSTRAINT [FK_pos_item_pos_tenant]
--     FOREIGN KEY ([CompanyId], [BranchId], [PosId])
--     REFERENCES dbo.pos([CompanyId], [BranchId], [Id]);
-- CREATE UNIQUE INDEX [UX_cashier_company_username]
--     ON dbo.cashier([CompanyId], [Username]) WHERE [IsActive] = 1;
-- CREATE UNIQUE INDEX [UX_commission_item_company_item]
--     ON dbo.commission_item([CompanyId], [ItemId]) WHERE [IsActive] = 1;
-- CREATE UNIQUE INDEX [UX_pos_company_branch_invoice]
--     ON dbo.pos([CompanyId], [BranchId], [InvoiceNo]);
