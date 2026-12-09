-- Phase 2 replenishment (HQ): purchase orders drafted from the consolidation plan.
-- Hand-written + idempotent (see Phase 0/1 migrations for why). APPLY with sqlcmd, then
--   npx prisma migrate resolve --applied 20261209200000_hq_purchase_orders
-- ROLLBACK: DROP TABLE dbo.purchase_order_sources; DROP TABLE dbo.purchase_order_lines;
--           DROP TABLE dbo.purchase_orders; DROP SEQUENCE dbo.purchase_order_no_seq;

BEGIN TRY
BEGIN TRAN;

IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE [name] = N'purchase_order_no_seq' AND [schema_id] = SCHEMA_ID(N'dbo'))
BEGIN
    CREATE SEQUENCE [dbo].[purchase_order_no_seq] AS INT START WITH 1 INCREMENT BY 1;
END;

IF OBJECT_ID(N'dbo.purchase_orders') IS NULL
BEGIN
    CREATE TABLE [dbo].[purchase_orders] (
        [id] NVARCHAR(100) NOT NULL,
        [poNo] NVARCHAR(50) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [vendorId] NVARCHAR(100) NOT NULL,
        [vendorNo] NVARCHAR(50) NULL,
        [vendorNameEn] NVARCHAR(150) NOT NULL,
        [vendorNameAr] NVARCHAR(150) NOT NULL,
        [status] NVARCHAR(30) NOT NULL CONSTRAINT [DF_po_status] DEFAULT N'draft',
        [orderDate] DATE NOT NULL,
        [expectedDate] DATE NULL,
        [currency] NVARCHAR(3) NOT NULL CONSTRAINT [DF_po_currency] DEFAULT N'SAR',
        [subtotal] DECIMAL(12,3) NOT NULL CONSTRAINT [DF_po_subtotal] DEFAULT 0,
        [vat] DECIMAL(12,3) NOT NULL CONSTRAINT [DF_po_vat] DEFAULT 0,
        [total] DECIMAL(12,3) NOT NULL CONSTRAINT [DF_po_total] DEFAULT 0,
        [notes] NVARCHAR(1000) NULL,
        [createdBy] NVARCHAR(100) NOT NULL,
        [approvedBy] NVARCHAR(100) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_po_createdAt] DEFAULT SYSDATETIME(),
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_po_updatedAt] DEFAULT SYSDATETIME(),
        [rowVersion] INT NOT NULL CONSTRAINT [DF_po_rowVersion] DEFAULT 1,
        CONSTRAINT [purchase_orders_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_po_no] UNIQUE NONCLUSTERED ([companyId], [poNo]),
        CONSTRAINT [FK_po_branch_company] FOREIGN KEY ([companyId], [branchId])
            REFERENCES [dbo].[branches]([companyId], [id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [IX_po_vendor_status]
        ON [dbo].[purchase_orders]([companyId], [vendorId], [status], [orderDate]);
    CREATE NONCLUSTERED INDEX [IX_po_status_eta]
        ON [dbo].[purchase_orders]([companyId], [status], [expectedDate]);
END;

IF OBJECT_ID(N'dbo.purchase_order_lines') IS NULL
BEGIN
    CREATE TABLE [dbo].[purchase_order_lines] (
        [id] NVARCHAR(100) NOT NULL,
        [poId] NVARCHAR(100) NOT NULL,
        [lineNo] INT NOT NULL,
        [itemId] DECIMAL(8,0) NOT NULL,
        [browserItemId] NVARCHAR(100) NOT NULL,
        [itemNameEn] NVARCHAR(100) NOT NULL,
        [itemNameAr] NVARCHAR(100) NOT NULL,
        [orderUnit] NVARCHAR(100) NOT NULL,
        [packFactor] INT NOT NULL,
        [orderedQty] INT NOT NULL,
        [baseQty] INT NOT NULL,
        [unitCost] DECIMAL(12,3) NOT NULL,
        [discount1Percent] DECIMAL(6,4) NOT NULL CONSTRAINT [DF_pol_d1] DEFAULT 0,
        [discount2Percent] DECIMAL(6,4) NOT NULL CONSTRAINT [DF_pol_d2] DEFAULT 0,
        [discount3Percent] DECIMAL(6,4) NOT NULL CONSTRAINT [DF_pol_d3] DEFAULT 0,
        [bonusQty] INT NOT NULL CONSTRAINT [DF_pol_bonus] DEFAULT 0,
        [receivedQty] INT NOT NULL CONSTRAINT [DF_pol_received] DEFAULT 0,
        [vatRate] DECIMAL(6,4) NOT NULL CONSTRAINT [DF_pol_vatRate] DEFAULT 0,
        [lineTotal] DECIMAL(12,3) NOT NULL,
        CONSTRAINT [purchase_order_lines_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_pol_line] UNIQUE NONCLUSTERED ([poId], [lineNo]),
        CONSTRAINT [FK_pol_po] FOREIGN KEY ([poId]) REFERENCES [dbo].[purchase_orders]([id])
            ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT [FK_pol_item] FOREIGN KEY ([itemId]) REFERENCES [dbo].[items]([id])
            ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [CK_pol_qty] CHECK ([orderedQty] > 0 AND [baseQty] = [orderedQty] * [packFactor] AND [packFactor] >= 1)
    );
    CREATE NONCLUSTERED INDEX [IX_pol_po] ON [dbo].[purchase_order_lines]([poId]);
    CREATE NONCLUSTERED INDEX [IX_pol_item] ON [dbo].[purchase_order_lines]([itemId])
        INCLUDE ([baseQty], [receivedQty], [orderedQty]);
END;

IF OBJECT_ID(N'dbo.purchase_order_sources') IS NULL
BEGIN
    CREATE TABLE [dbo].[purchase_order_sources] (
        [poLineId] NVARCHAR(100) NOT NULL,
        [requestLineId] NVARCHAR(100) NOT NULL,
        [qtyBase] INT NOT NULL,
        CONSTRAINT [PK_purchase_order_sources] PRIMARY KEY CLUSTERED ([poLineId], [requestLineId]),
        CONSTRAINT [FK_pos_po_line] FOREIGN KEY ([poLineId]) REFERENCES [dbo].[purchase_order_lines]([id])
            ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT [FK_pos_request_line] FOREIGN KEY ([requestLineId]) REFERENCES [dbo].[replenishment_request_lines]([id])
            ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [CK_pos_qty] CHECK ([qtyBase] > 0)
    );
    CREATE NONCLUSTERED INDEX [IX_pos_request_line] ON [dbo].[purchase_order_sources]([requestLineId])
        INCLUDE ([qtyBase]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
