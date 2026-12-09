-- Delivery Phase 1 infrastructure: per-branch delivery settings, couriers, orders + lines.
--
-- Business-editable choices (courier kind default, fee mode/amounts, payment modes) live in
-- dbo.delivery_settings, edited from the Settings screen - never in code or .env. Statutory
-- rules (controlled-drug channel ban, status machine, delivery-fee VAT) stay in the server
-- validation layer. The fee is computed at order creation and snapshotted on the order.
--
-- APPLY (same manual sqlcmd flow as earlier migrations on the shared dotnet_pos database):
--   1. Full backup of dotnet_pos first.
--   2. sqlcmd -S <server> -d dotnet_pos -f 65001 -i migration.sql
--   3. npx prisma migrate resolve --applied 20261209170000_delivery_orders
--   4. Restart the server so Prisma can pick up the schema (generate happens on the next deploy).
--
-- ROLLBACK:
--   DROP TABLE dbo.delivery_order_lines;
--   DROP TABLE dbo.delivery_orders;
--   DROP TABLE dbo.couriers;
--   DROP TABLE dbo.delivery_settings;
--   DROP SEQUENCE dbo.delivery_order_no_seq;

BEGIN TRY
BEGIN TRAN;

IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE [name] = N'delivery_order_no_seq' AND [schema_id] = SCHEMA_ID(N'dbo'))
BEGIN
    CREATE SEQUENCE [dbo].[delivery_order_no_seq] AS INT START WITH 1 INCREMENT BY 1;
END;

IF OBJECT_ID(N'dbo.delivery_settings') IS NULL
BEGIN
    CREATE TABLE [dbo].[delivery_settings] (
        [companyId] NVARCHAR(100) NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [enabled] BIT NOT NULL CONSTRAINT [DF_delivery_settings_enabled] DEFAULT (0),
        [defaultCourierKind] NVARCHAR(20) NOT NULL CONSTRAINT [DF_delivery_settings_defaultCourierKind] DEFAULT (N'employee'),
        [feeMode] NVARCHAR(20) NOT NULL CONSTRAINT [DF_delivery_settings_feeMode] DEFAULT (N'flat'),
        [baseFee] DECIMAL(12, 3) NOT NULL CONSTRAINT [DF_delivery_settings_baseFee] DEFAULT (0),
        [perKmRate] DECIMAL(12, 3) NOT NULL CONSTRAINT [DF_delivery_settings_perKmRate] DEFAULT (0),
        [maxFee] DECIMAL(12, 3) NULL,
        [freeAboveAmount] DECIMAL(12, 3) NULL,
        [codEnabled] BIT NOT NULL CONSTRAINT [DF_delivery_settings_codEnabled] DEFAULT (1),
        [prepaidEnabled] BIT NOT NULL CONSTRAINT [DF_delivery_settings_prepaidEnabled] DEFAULT (0),
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [delivery_settings_pkey] PRIMARY KEY CLUSTERED ([companyId], [branchId]),
        CONSTRAINT [FK_delivery_settings_branch_company]
            FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
            ON DELETE NO ACTION ON UPDATE NO ACTION
    );
END;

IF OBJECT_ID(N'dbo.couriers') IS NULL
BEGIN
    CREATE TABLE [dbo].[couriers] (
        [id] NVARCHAR(100) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [name] NVARCHAR(100) NOT NULL,
        [phone] NVARCHAR(50) NOT NULL,
        [kind] NVARCHAR(20) NOT NULL,
        [vehicle] NVARCHAR(100) NULL,
        [isActive] BIT NOT NULL CONSTRAINT [DF_couriers_isActive] DEFAULT (1),
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_couriers_createdAt] DEFAULT (sysdatetime()),
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_couriers_updatedAt] DEFAULT (sysdatetime()),
        CONSTRAINT [couriers_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UX_couriers_company_branch_id] UNIQUE NONCLUSTERED ([companyId], [branchId], [id]),
        CONSTRAINT [FK_couriers_branch_company]
            FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
            ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [couriers_companyId_branchId_idx]
        ON [dbo].[couriers]([companyId], [branchId]);
END;

IF OBJECT_ID(N'dbo.delivery_orders') IS NULL
BEGIN
    CREATE TABLE [dbo].[delivery_orders] (
        [id] NVARCHAR(100) NOT NULL,
        [orderNo] NVARCHAR(50) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL CONSTRAINT [DF_delivery_orders_companyId] DEFAULT (N'cc-co-001'),
        [branchId] NVARCHAR(100) NOT NULL,
        [source] NVARCHAR(20) NOT NULL,
        [platformName] NVARCHAR(100) NULL,
        [platformOrderNo] NVARCHAR(100) NULL,
        [platformCommission] DECIMAL(12, 3) NULL,
        [customerName] NVARCHAR(100) NOT NULL,
        [customerPhone] NVARCHAR(50) NOT NULL,
        [customerAddress] NVARCHAR(500) NULL,
        [notes] NVARCHAR(1000) NULL,
        [status] NVARCHAR(30) NOT NULL CONSTRAINT [DF_delivery_orders_status] DEFAULT (N'new'),
        [paymentMode] NVARCHAR(20) NOT NULL CONSTRAINT [DF_delivery_orders_paymentMode] DEFAULT (N'cod'),
        [paymentStatus] NVARCHAR(20) NOT NULL CONSTRAINT [DF_delivery_orders_paymentStatus] DEFAULT (N'unpaid'),
        [distanceKm] DECIMAL(10, 3) NULL,
        [subtotalExclVat] DECIMAL(12, 3) NOT NULL,
        [vatAmount] DECIMAL(12, 3) NOT NULL,
        [deliveryFee] DECIMAL(12, 3) NOT NULL,
        [totalInclVat] DECIMAL(12, 3) NOT NULL,
        [courierId] NVARCHAR(100) NULL,
        [saleId] NVARCHAR(100) NULL,
        [wasfatyRefNo] NVARCHAR(100) NULL,
        [requestedBy] NVARCHAR(100) NULL,
        [requestedAt] DATETIME2 NOT NULL CONSTRAINT [DF_delivery_orders_requestedAt] DEFAULT (sysdatetime()),
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_delivery_orders_createdAt] DEFAULT (sysdatetime()),
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_delivery_orders_updatedAt] DEFAULT (sysdatetime()),
        CONSTRAINT [delivery_orders_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [delivery_orders_orderNo_key] UNIQUE NONCLUSTERED ([orderNo]),
        CONSTRAINT [FK_delivery_orders_branch_company]
            FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
            ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [FK_delivery_orders_courier_company_branch]
            FOREIGN KEY ([companyId], [branchId], [courierId]) REFERENCES [dbo].[couriers]([companyId], [branchId], [id])
            ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [delivery_orders_companyId_branchId_status_idx]
        ON [dbo].[delivery_orders]([companyId], [branchId], [status]);
    CREATE NONCLUSTERED INDEX [delivery_orders_companyId_status_requestedAt_idx]
        ON [dbo].[delivery_orders]([companyId], [status], [requestedAt]);
    CREATE NONCLUSTERED INDEX [delivery_orders_branchId_status_idx]
        ON [dbo].[delivery_orders]([branchId], [status]);
END;

IF OBJECT_ID(N'dbo.delivery_order_lines') IS NULL
BEGIN
    CREATE TABLE [dbo].[delivery_order_lines] (
        [id] NVARCHAR(100) NOT NULL CONSTRAINT [DF_delivery_order_lines_id] DEFAULT (newid()),
        [orderId] NVARCHAR(100) NOT NULL,
        [lineNo] INT NOT NULL,
        [itemId] NVARCHAR(100) NOT NULL,
        [itemRowId] DECIMAL(8, 0) NOT NULL,
        [itemNameEn] NVARCHAR(100) NOT NULL,
        [itemNameAr] NVARCHAR(200) NOT NULL,
        [qty] INT NOT NULL,
        [unitPrice] DECIMAL(12, 3) NOT NULL,
        [vatRate] DECIMAL(6, 4) NOT NULL,
        [batchNo] NVARCHAR(50) NULL,
        CONSTRAINT [delivery_order_lines_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [delivery_order_lines_orderId_lineNo_key] UNIQUE NONCLUSTERED ([orderId], [lineNo]),
        CONSTRAINT [FK_delivery_order_lines_order]
            FOREIGN KEY ([orderId]) REFERENCES [dbo].[delivery_orders]([id])
            ON DELETE CASCADE ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [delivery_order_lines_orderId_idx]
        ON [dbo].[delivery_order_lines]([orderId]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
