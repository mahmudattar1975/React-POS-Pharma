-- POS Sync Phase 4: per-branch machine credentials for the central sync API.
-- Secrets are stored ONLY as SHA-256 hashes (provisioned by `npm run sync:client:create`);
-- the plaintext secret is shown once at provisioning and never stored or logged server-side.

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID(N'dbo.SyncClients') IS NULL
BEGIN
    CREATE TABLE [dbo].[SyncClients] (
        [clientId] NVARCHAR(100) NOT NULL,
        [secretHash] NVARCHAR(64) NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [isActive] BIT NOT NULL CONSTRAINT [DF_SyncClients_isActive] DEFAULT 1,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_SyncClients_createdAt] DEFAULT SYSDATETIME(),
        [lastUsedAt] DATETIME2 NULL,
        [CreatedBy] NVARCHAR(30) NULL,
        [UpdatedBy] NVARCHAR(30) NULL,
        [CreatedById] INT NULL,
        [UpdatedById] INT NULL,
        CONSTRAINT [PK_SyncClients] PRIMARY KEY CLUSTERED ([clientId])
    );
    CREATE NONCLUSTERED INDEX [IX_SyncClients_Branch] ON [dbo].[SyncClients] ([branchId], [isActive]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
