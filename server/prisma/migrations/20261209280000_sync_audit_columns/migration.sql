-- POS Sync Phase 3 follow-up: audit shadow columns on the sync tables.
-- The Prisma client extension (db/prisma.ts) stamps CreatedBy/CreatedById on every create and
-- UpdatedBy/UpdatedById on every update for EVERY model; the Phase 2 sync tables lacked them,
-- so the first outbox insert failed validation. Additive nullable columns, same shape as the
-- rest of the schema (see migration 20261210130000 for the originals).

BEGIN TRY
BEGIN TRAN;

DECLARE @tables TABLE (name NVARCHAR(100));
INSERT INTO @tables VALUES (N'SyncOutbox'), (N'SyncPullCursor'), (N'SyncLog'), (N'SyncErrors'),
                             (N'SyncInbox'), (N'SyncReceipts'), (N'MasterDataChangeLog');

DECLARE @t NVARCHAR(100);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT name FROM @tables;
OPEN cur;
FETCH NEXT FROM cur INTO @t;
WHILE @@FETCH_STATUS = 0
BEGIN
    IF COL_LENGTH('dbo.' + @t, 'CreatedBy') IS NULL
        EXEC(N'ALTER TABLE [dbo].[' + @t + N'] ADD [CreatedBy] NVARCHAR(30) NULL');
    IF COL_LENGTH('dbo.' + @t, 'UpdatedBy') IS NULL
        EXEC(N'ALTER TABLE [dbo].[' + @t + N'] ADD [UpdatedBy] NVARCHAR(30) NULL');
    IF COL_LENGTH('dbo.' + @t, 'CreatedById') IS NULL
        EXEC(N'ALTER TABLE [dbo].[' + @t + N'] ADD [CreatedById] INT NULL');
    IF COL_LENGTH('dbo.' + @t, 'UpdatedById') IS NULL
        EXEC(N'ALTER TABLE [dbo].[' + @t + N'] ADD [UpdatedById] INT NULL');
    FETCH NEXT FROM cur INTO @t;
END;
CLOSE cur;
DEALLOCATE cur;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
