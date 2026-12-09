-- Phase 1 replenishment: branch request document (header + lines).
--
-- Hand-written like the Phase 0 migration (this repo's historical migrations contain GO batch
-- separators Prisma's shadow DB cannot replay, P3006). Idempotent so sqlcmd can be re-run safely.
-- APPLY: sqlcmd ... -i migration.sql  then  npx prisma migrate resolve --applied 20261209190000_replenishment_requests
-- ROLLBACK: DROP TABLE dbo.replenishment_request_lines; DROP TABLE dbo.replenishment_requests;
--           DROP SEQUENCE dbo.replenishment_request_no_seq;

BEGIN TRY
BEGIN TRAN;

IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE [name] = N'replenishment_request_no_seq' AND [schema_id] = SCHEMA_ID(N'dbo'))
BEGIN
    CREATE SEQUENCE [dbo].[replenishment_request_no_seq] AS INT START WITH 1 INCREMENT BY 1;
END;

IF OBJECT_ID(N'dbo.replenishment_requests') IS NULL
BEGIN
    CREATE TABLE [dbo].[replenishment_requests] (
        [id] NVARCHAR(100) NOT NULL,
        [requestNo] NVARCHAR(50) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [status] NVARCHAR(30) NOT NULL CONSTRAINT [DF_rr_status] DEFAULT N'submitted',
        [priority] NVARCHAR(20) NOT NULL CONSTRAINT [DF_rr_priority] DEFAULT N'normal',
        [neededBy] DATE NULL,
        [notes] NVARCHAR(1000) NULL,
        [requestedBy] NVARCHAR(100) NOT NULL,
        [submittedAt] DATETIME2 NOT NULL CONSTRAINT [DF_rr_submittedAt] DEFAULT SYSDATETIME(),
        [reviewedBy] NVARCHAR(100) NULL,
        [reviewedAt] DATETIME2 NULL,
        [reviewNote] NVARCHAR(1000) NULL,
        [idempotencyKey] NVARCHAR(100) NULL,
        [rowVersion] INT NOT NULL CONSTRAINT [DF_rr_rowVersion] DEFAULT 1,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_rr_createdAt] DEFAULT SYSDATETIME(),
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_rr_updatedAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [replenishment_requests_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_rr_no] UNIQUE NONCLUSTERED ([companyId], [requestNo]),
        CONSTRAINT [UQ_rr_idem] UNIQUE NONCLUSTERED ([companyId], [idempotencyKey]),
        CONSTRAINT [FK_rr_branch_company] FOREIGN KEY ([companyId], [branchId])
            REFERENCES [dbo].[branches]([companyId], [id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );
    CREATE NONCLUSTERED INDEX [IX_rr_branch_status]
        ON [dbo].[replenishment_requests]([companyId], [branchId], [status], [submittedAt]);
    CREATE NONCLUSTERED INDEX [IX_rr_company_status]
        ON [dbo].[replenishment_requests]([companyId], [status], [submittedAt]);
END;

IF OBJECT_ID(N'dbo.replenishment_request_lines') IS NULL
BEGIN
    CREATE TABLE [dbo].[replenishment_request_lines] (
        [id] NVARCHAR(100) NOT NULL,
        [requestId] NVARCHAR(100) NOT NULL,
        [lineNo] INT NOT NULL,
        [itemId] DECIMAL(8,0) NOT NULL,
        [browserItemId] NVARCHAR(100) NOT NULL,
        [itemNameEn] NVARCHAR(100) NOT NULL,
        [itemNameAr] NVARCHAR(100) NOT NULL,
        [orderUnit] NVARCHAR(100) NOT NULL,
        [packFactor] INT NOT NULL,
        [requestedQty] INT NOT NULL,
        [baseQty] INT NOT NULL,
        [approvedQty] INT NULL,
        [allocatedQty] INT NULL,
        [fulfilledQty] INT NULL,
        [stockSnapshot] INT NOT NULL,
        [sellableSnapshot] INT NOT NULL,
        [avgDailySales] DECIMAL(12,4) NOT NULL,
        [coverDays] DECIMAL(8,2) NOT NULL,
        [targetQty] DECIMAL(12,3) NOT NULL,
        [suggestedQty] INT NOT NULL,
        [inboundSnapshot] INT NOT NULL CONSTRAINT [DF_rrl_inbound] DEFAULT 0,
        [reorderLevel] INT NULL,
        [maxLevel] INT NULL,
        [reasonCode] NVARCHAR(30) NOT NULL,
        [overrideReason] NVARCHAR(300) NULL,
        [lineStatus] NVARCHAR(20) NOT NULL CONSTRAINT [DF_rrl_lineStatus] DEFAULT N'pending',
        CONSTRAINT [replenishment_request_lines_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_rrl_line] UNIQUE NONCLUSTERED ([requestId], [lineNo]),
        CONSTRAINT [FK_rrl_request] FOREIGN KEY ([requestId])
            REFERENCES [dbo].[replenishment_requests]([id]) ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT [FK_rrl_item] FOREIGN KEY ([itemId])
            REFERENCES [dbo].[items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [CK_rrl_qty] CHECK ([requestedQty] > 0 AND [baseQty] = [requestedQty] * [packFactor] AND [packFactor] >= 1)
    );
    -- Open-item lookup for duplicate prevention + shortage inbound aggregation.
    CREATE NONCLUSTERED INDEX [IX_rrl_item_status]
        ON [dbo].[replenishment_request_lines]([itemId], [lineStatus])
        INCLUDE ([baseQty], [approvedQty], [allocatedQty], [requestId]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
