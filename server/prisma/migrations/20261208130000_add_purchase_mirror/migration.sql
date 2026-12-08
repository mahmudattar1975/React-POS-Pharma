-- Phase 3: purchase-invoice SQL mirror (central document/payables copy per branch).
-- Stock quantities are NOT moved by these tables — receiving backups already mirror batches;
-- this migration only stores the purchase documents posted on each terminal.
--
-- APPLY (same manual sqlcmd flow as earlier migrations on the shared dotnet_pos database):
--   1. Full backup of dotnet_pos first.
--   2. sqlcmd -S <server> -U <admin> -d dotnet_pos -f 65001 -i migration.sql
--   3. npx prisma migrate resolve --applied 20261208130000_add_purchase_mirror
--   4. Deploy server (prisma generate + restart), then frontend.
-- Prerequisites: 20261208120000 (branches company key UX_branches_companyId_id exists).
--
-- ROLLBACK:
--   DROP TABLE dbo.purchase_lines;
--   DROP TABLE dbo.purchase_invoices;
--   -- and delete the seeded purchase/purchase_return counter rows if they were created empty:
--   DELETE FROM dbo.document_counters WHERE docKind IN (N'purchase', N'purchase_return');

BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'dbo.purchase_invoices') IS NULL
BEGIN
    CREATE TABLE [dbo].[purchase_invoices] (
        [id] NVARCHAR(100) NOT NULL,
        [invoiceNo] NVARCHAR(50) NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL CONSTRAINT [DF_purchase_invoices_companyId] DEFAULT N'cc-co-001',
        [vendorId] NVARCHAR(100) NULL,
        [vendorNo] NVARCHAR(50) NULL,
        [vendorNameEn] NVARCHAR(100) NOT NULL,
        [vendorNameAr] NVARCHAR(200) NOT NULL,
        [vendorInvoiceNo] NVARCHAR(100) NOT NULL,
        [partyType] INT NULL,
        [isReturn] BIT NOT NULL CONSTRAINT [DF_purchase_invoices_isReturn] DEFAULT 0,
        [originalInvoiceNo] NVARCHAR(100) NULL,
        [date] DATETIME2 NOT NULL,
        [receivedAt] DATETIME2 NULL,
        [receivedBy] NVARCHAR(100) NULL,
        [costCenterId] NVARCHAR(100) NULL,
        [notes] NVARCHAR(1000) NULL,
        [subtotalExclVat] DECIMAL(12,3) NOT NULL,
        [totalDiscount] DECIMAL(12,3) NOT NULL,
        [totalBonusValue] DECIMAL(12,3) NOT NULL,
        [netExclVat] DECIMAL(12,3) NOT NULL,
        [totalVatAmount] DECIMAL(12,3) NOT NULL,
        [totalInclVat] DECIMAL(12,3) NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_purchase_invoices_createdAt] DEFAULT SYSDATETIME(),
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_purchase_invoices_updatedAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [purchase_invoices_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [purchase_invoices_invoiceNo_key] UNIQUE NONCLUSTERED ([invoiceNo]),
        CONSTRAINT [FK_purchase_invoices_branch_company]
            FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
            ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [purchase_invoices_companyId_idx] ON [dbo].[purchase_invoices]([companyId]);
    CREATE NONCLUSTERED INDEX [purchase_invoices_companyId_branchId_idx] ON [dbo].[purchase_invoices]([companyId], [branchId]);
    CREATE NONCLUSTERED INDEX [purchase_invoices_vendorInvoiceNo_idx] ON [dbo].[purchase_invoices]([vendorInvoiceNo]);
END;

IF OBJECT_ID(N'dbo.purchase_lines') IS NULL
BEGIN
    CREATE TABLE [dbo].[purchase_lines] (
        [id] NVARCHAR(100) NOT NULL CONSTRAINT [DF_purchase_lines_id] DEFAULT NEWID(),
        [lineIdText] NVARCHAR(100) NOT NULL,
        [purchaseInvoiceId] NVARCHAR(100) NOT NULL,
        [itemId] DECIMAL(8,0) NOT NULL,
        [itemIdText] NVARCHAR(100) NOT NULL,
        [itemNameEn] NVARCHAR(100) NOT NULL,
        [itemNameAr] NVARCHAR(200) NOT NULL,
        [batchNo] NVARCHAR(50) NULL,
        [expiryDate] DATETIME2 NULL,
        [qty] INT NOT NULL,
        [bonusQty] INT NOT NULL CONSTRAINT [DF_purchase_lines_bonusQty] DEFAULT 0,
        [totalQty] INT NOT NULL,
        [unitPurchasePrice] DECIMAL(12,3) NOT NULL,
        [purchaseDiscountPercent] DECIMAL(6,4) NOT NULL,
        [unitCostPrice] DECIMAL(12,3) NOT NULL,
        [netExclVat] DECIMAL(12,3) NOT NULL,
        [vatAmount] DECIMAL(12,3) NOT NULL,
        [totalInclVat] DECIMAL(12,3) NOT NULL,
        CONSTRAINT [purchase_lines_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FK_purchase_lines_invoice]
            FOREIGN KEY ([purchaseInvoiceId]) REFERENCES [dbo].[purchase_invoices]([id])
            ON DELETE CASCADE
    );
    CREATE NONCLUSTERED INDEX [purchase_lines_purchaseInvoiceId_idx] ON [dbo].[purchase_lines]([purchaseInvoiceId]);
    CREATE NONCLUSTERED INDEX [purchase_lines_itemId_idx] ON [dbo].[purchase_lines]([itemId]);
END;

-- Seed the purchase counters from the largest mirrored suffix (empty mirror = no rows; the
-- allocator creates a counter at 1 on first use, and terminals skip past locally printed
-- numbers via the reserve guard — see docs/branch-numbering-design.md D3/D5).
IF OBJECT_ID(N'dbo.document_counters') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.document_counters WHERE docKind = N'purchase')
BEGIN
    INSERT INTO [dbo].[document_counters] ([companyId], [branchId], [docKind], [nextValue], [updatedAt])
    SELECT  p.[companyId],
            p.[branchId],
            CASE WHEN p.[isReturn] = 1 THEN N'purchase_return' ELSE N'purchase' END,
            MAX(TRY_CAST(RIGHT(p.[invoiceNo], 6) AS INT)) + 1,
            SYSDATETIME()
    FROM    [dbo].[purchase_invoices] p
    GROUP BY p.[companyId], p.[branchId],
             CASE WHEN p.[isReturn] = 1 THEN N'purchase_return' ELSE N'purchase' END
    HAVING  MAX(TRY_CAST(RIGHT(p.[invoiceNo], 6) AS INT)) IS NOT NULL;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
