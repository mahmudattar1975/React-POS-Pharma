-- Phase 5: external notification delivery ledger (WhatsApp/email/webhook dedupe).
-- Hand-written + idempotent (see Phase 0/1 migrations). APPLY with sqlcmd, then
--   npx prisma migrate resolve --applied 20261209240000_notification_deliveries

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID(N'dbo.notification_deliveries') IS NULL
BEGIN
    CREATE TABLE [dbo].[notification_deliveries] (
        [id] NVARCHAR(100) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [channel] NVARCHAR(20) NOT NULL,
        [dedupeKey] NVARCHAR(300) NOT NULL,
        [recipient] NVARCHAR(200) NOT NULL,
        [notificationType] NVARCHAR(30) NOT NULL,
        [branchId] NVARCHAR(100) NULL,
        [requestNo] NVARCHAR(50) NULL,
        [poNo] NVARCHAR(50) NULL,
        [status] NVARCHAR(20) NOT NULL,
        [error] NVARCHAR(500) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_nd_createdAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [notification_deliveries_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_nd_dedupe] UNIQUE NONCLUSTERED ([companyId], [channel], [dedupeKey], [recipient])
    );
    CREATE NONCLUSTERED INDEX [IX_nd_company_channel_time]
        ON [dbo].[notification_deliveries]([companyId], [channel], [createdAt]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
