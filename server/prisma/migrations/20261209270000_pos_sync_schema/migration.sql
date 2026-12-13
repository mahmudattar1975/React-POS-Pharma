-- POS Sync Phase 2: synchronization schema (additive only — no existing table is renamed,
-- dropped, or altered beyond three nullable provenance columns).
--
-- Approved analysis: .mdfile/pos-sync-phase1-analysis.md (§3). Same Express codebase runs the
-- branch deployment (SyncOutbox/SyncPullCursor/SyncLog/SyncErrors side) and the HQ deployment
-- (SyncInbox/SyncReceipts/MasterDataChangeLog side); creating all tables in both is harmless
-- and keeps one migration for the fleet.
--
-- APPLY: sqlcmd ... -i migration.sql, then
--   npx prisma migrate resolve --applied 20261209270000_pos_sync_schema
-- ROLLBACK: drop the six new tables and the three provenance columns (all unused until Phase 3).

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID(N'dbo.SyncOutbox') IS NULL
BEGIN
    CREATE TABLE [dbo].[SyncOutbox] (
        [messageId] UNIQUEIDENTIFIER NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [entityType] NVARCHAR(50) NOT NULL,
        [entityId] NVARCHAR(100) NOT NULL,
        [sequenceNo] INT NOT NULL IDENTITY(1,1),
        [payloadJson] NVARCHAR(MAX) NOT NULL,
        [payloadHash] NVARCHAR(64) NOT NULL,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_SyncOutbox_status] DEFAULT N'pending',
        [attempts] INT NOT NULL CONSTRAINT [DF_SyncOutbox_attempts] DEFAULT 0,
        [nextRetryAt] DATETIME2 NULL,
        [lastError] NVARCHAR(1000) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_SyncOutbox_createdAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [PK_SyncOutbox] PRIMARY KEY CLUSTERED ([messageId]),
        CONSTRAINT [UQ_SyncOutbox_Branch_Entity] UNIQUE NONCLUSTERED ([branchId], [entityType], [entityId]),
        CONSTRAINT [UQ_SyncOutbox_Branch_Seq] UNIQUE NONCLUSTERED ([branchId], [sequenceNo])
    );
    CREATE NONCLUSTERED INDEX [IX_SyncOutbox_Pending]
        ON [dbo].[SyncOutbox] ([branchId], [status], [nextRetryAt], [sequenceNo]);
END;

IF OBJECT_ID(N'dbo.SyncPullCursor') IS NULL
BEGIN
    CREATE TABLE [dbo].[SyncPullCursor] (
        [branchId] NVARCHAR(100) NOT NULL,
        [consumer] NVARCHAR(50) NOT NULL,
        [cursorSeq] BIGINT NOT NULL CONSTRAINT [DF_SyncPullCursor_cursorSeq] DEFAULT 0,
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_SyncPullCursor_updatedAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [PK_SyncPullCursor] PRIMARY KEY CLUSTERED ([branchId], [consumer])
    );
END;

IF OBJECT_ID(N'dbo.SyncLog') IS NULL
BEGIN
    CREATE TABLE [dbo].[SyncLog] (
        [id] BIGINT NOT NULL IDENTITY(1,1),
        [branchId] NVARCHAR(100) NOT NULL,
        [direction] NVARCHAR(10) NOT NULL,
        [messageCount] INT NOT NULL,
        [result] NVARCHAR(500) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_SyncLog_createdAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [PK_SyncLog] PRIMARY KEY CLUSTERED ([id])
    );
    CREATE NONCLUSTERED INDEX [IX_SyncLog_Branch_Time] ON [dbo].[SyncLog] ([branchId], [createdAt]);
END;

IF OBJECT_ID(N'dbo.SyncErrors') IS NULL
BEGIN
    CREATE TABLE [dbo].[SyncErrors] (
        [id] BIGINT NOT NULL IDENTITY(1,1),
        [messageId] UNIQUEIDENTIFIER NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [error] NVARCHAR(2000) NOT NULL,
        [payloadJson] NVARCHAR(MAX) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_SyncErrors_createdAt] DEFAULT SYSDATETIME(),
        [resolvedAt] DATETIME2 NULL,
        CONSTRAINT [PK_SyncErrors] PRIMARY KEY CLUSTERED ([id])
    );
    CREATE NONCLUSTERED INDEX [IX_SyncErrors_Branch_Resolved] ON [dbo].[SyncErrors] ([branchId], [resolvedAt]);
END;

IF OBJECT_ID(N'dbo.SyncInbox') IS NULL
BEGIN
    CREATE TABLE [dbo].[SyncInbox] (
        [branchId] NVARCHAR(100) NOT NULL,
        [messageId] UNIQUEIDENTIFIER NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [entityType] NVARCHAR(50) NOT NULL,
        [entityId] NVARCHAR(100) NOT NULL,
        [sequenceNo] INT NOT NULL,
        [payloadHash] NVARCHAR(64) NOT NULL,
        [receivedAt] DATETIME2 NOT NULL CONSTRAINT [DF_SyncInbox_receivedAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [PK_SyncInbox] PRIMARY KEY CLUSTERED ([branchId], [messageId]),
        CONSTRAINT [UQ_SyncInbox_Entity] UNIQUE NONCLUSTERED ([branchId], [entityType], [entityId])
    );
    CREATE NONCLUSTERED INDEX [IX_SyncInbox_Branch_Seq] ON [dbo].[SyncInbox] ([branchId], [sequenceNo]);
END;

IF OBJECT_ID(N'dbo.SyncReceipts') IS NULL
BEGIN
    CREATE TABLE [dbo].[SyncReceipts] (
        [branchId] NVARCHAR(100) NOT NULL,
        [messageId] UNIQUEIDENTIFIER NOT NULL,
        [ackAt] DATETIME2 NOT NULL CONSTRAINT [DF_SyncReceipts_ackAt] DEFAULT SYSDATETIME(),
        [result] NVARCHAR(100) NOT NULL,
        CONSTRAINT [PK_SyncReceipts] PRIMARY KEY CLUSTERED ([branchId], [messageId])
    );
END;

IF OBJECT_ID(N'dbo.MasterDataChangeLog') IS NULL
BEGIN
    CREATE TABLE [dbo].[MasterDataChangeLog] (
        [seq] INT NOT NULL IDENTITY(1,1),
        [companyId] NVARCHAR(100) NOT NULL,
        [entityType] NVARCHAR(50) NOT NULL,
        [entityId] NVARCHAR(100) NOT NULL,
        [operation] NVARCHAR(10) NOT NULL,
        [payloadJson] NVARCHAR(MAX) NOT NULL,
        [changedBy] NVARCHAR(100) NOT NULL,
        [changedAt] DATETIME2 NOT NULL CONSTRAINT [DF_Mdcl_changedAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [PK_Mdcl] PRIMARY KEY CLUSTERED ([seq])
    );
    CREATE NONCLUSTERED INDEX [IX_Mdcl_Entity] ON [dbo].[MasterDataChangeLog] ([companyId], [entityType], [entityId]);
END;

-- Consolidated-copy provenance on the existing mirror tables (nullable, additive).
IF COL_LENGTH('dbo.sales', 'originBranchId') IS NULL
    ALTER TABLE [dbo].[sales] ADD [originBranchId] NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.sales', 'sourceMessageId') IS NULL
    ALTER TABLE [dbo].[sales] ADD [sourceMessageId] UNIQUEIDENTIFIER NULL;
IF COL_LENGTH('dbo.sales', 'syncedAt') IS NULL
    ALTER TABLE [dbo].[sales] ADD [syncedAt] DATETIME2 NULL;

IF COL_LENGTH('dbo.payments', 'originBranchId') IS NULL
    ALTER TABLE [dbo].[payments] ADD [originBranchId] NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.payments', 'sourceMessageId') IS NULL
    ALTER TABLE [dbo].[payments] ADD [sourceMessageId] UNIQUEIDENTIFIER NULL;
IF COL_LENGTH('dbo.payments', 'syncedAt') IS NULL
    ALTER TABLE [dbo].[payments] ADD [syncedAt] DATETIME2 NULL;

IF COL_LENGTH('dbo.return_records', 'originBranchId') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [originBranchId] NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.return_records', 'sourceMessageId') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [sourceMessageId] UNIQUEIDENTIFIER NULL;
IF COL_LENGTH('dbo.return_records', 'syncedAt') IS NULL
    ALTER TABLE [dbo].[return_records] ADD [syncedAt] DATETIME2 NULL;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
