-- Phase 2 (docs/branch-numbering-design.md): server document-number counters + branch FKs.
--
-- ROLLOUT (manual, same sqlcmd flow as earlier migrations on the shared dotnet_pos database):
--   1. Take a full backup of dotnet_pos first.
--   2. Orphan pre-check — must return NO rows before applying (the script also THROWs):
--        SELECT s.companyId, s.branchId, COUNT(*) FROM dbo.sales s
--          LEFT JOIN dbo.branches b ON b.companyId=s.companyId AND b.id=s.branchId WHERE b.id IS NULL
--          GROUP BY s.companyId, s.branchId;
--        -- repeat for return_records, batches, receiving_backup_events
--   3. sqlcmd -S <server> -U <admin> -d dotnet_pos -f 65001 -i migration.sql
--   4. npx prisma migrate resolve --applied 20261208120000_document_counters_branch_fks
--   5. Deploy the server (prisma generate), then the frontend.
--
-- Counter seeding reads the last 6 digits of already-issued numbers (TRY_CAST to INT), which is
-- exact while every sequence is below one million — true for all current registers.
--
-- ROLLBACK:
--   ALTER TABLE dbo.receiving_backup_events DROP CONSTRAINT FK_receiving_backup_events_branch_company;
--   ALTER TABLE dbo.batches DROP CONSTRAINT FK_batches_branch_company;
--   ALTER TABLE dbo.return_records DROP CONSTRAINT FK_return_records_branch_company;
--   ALTER TABLE dbo.sales DROP CONSTRAINT FK_sales_branch_company;
--   DROP INDEX UX_branches_companyId_id ON dbo.branches;
--   DROP TABLE dbo.document_counters;

BEGIN TRY

BEGIN TRAN;

-- Server document-number counters: one row per (company, branch, kind), nextValue = next to issue.
IF OBJECT_ID(N'dbo.document_counters') IS NULL
BEGIN
    CREATE TABLE [dbo].[document_counters] (
        [companyId] NVARCHAR(100) NOT NULL,
        [branchId]  NVARCHAR(100) NOT NULL,
        [docKind]   NVARCHAR(50)  NOT NULL,
        [nextValue] INT NOT NULL,
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_document_counters_updatedAt] DEFAULT SYSDATETIME(),
        CONSTRAINT [document_counters_pkey] PRIMARY KEY CLUSTERED ([companyId], [branchId], [docKind])
    );
END;

-- Seed from the largest already-issued suffix so the server never reissues a number a terminal
-- printed offline before Phase 2.
INSERT INTO [dbo].[document_counters] ([companyId], [branchId], [docKind], [nextValue], [updatedAt])
SELECT  s.[companyId],
        s.[branchId],
        CASE WHEN s.[invoiceType] = N'standard' THEN N'sale_standard' ELSE N'sale_simplified' END,
        MAX(TRY_CAST(RIGHT(s.[invoiceNo], 6) AS INT)) + 1,
        SYSDATETIME()
FROM    [dbo].[sales] s
GROUP BY s.[companyId], s.[branchId],
         CASE WHEN s.[invoiceType] = N'standard' THEN N'sale_standard' ELSE N'sale_simplified' END
HAVING  MAX(TRY_CAST(RIGHT(s.[invoiceNo], 6) AS INT)) IS NOT NULL;

INSERT INTO [dbo].[document_counters] ([companyId], [branchId], [docKind], [nextValue], [updatedAt])
SELECT  r.[companyId],
        r.[branchId],
        N'sale_return',
        MAX(TRY_CAST(RIGHT(r.[returnNo], 6) AS INT)) + 1,
        SYSDATETIME()
FROM    [dbo].[return_records] r
GROUP BY r.[companyId], r.[branchId]
HAVING  MAX(TRY_CAST(RIGHT(r.[returnNo], 6) AS INT)) IS NOT NULL;

-- Unique key the composite FKs reference (a branch belongs to exactly one company).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.branches') AND name = N'UX_branches_companyId_id')
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [UX_branches_companyId_id] ON [dbo].[branches]([companyId], [id]);
END;

-- Orphan guard: refuse to add FKs over rows whose branch master row does not exist.
IF EXISTS (SELECT 1 FROM [dbo].[sales] s LEFT JOIN [dbo].[branches] b ON b.[companyId] = s.[companyId] AND b.[id] = s.[branchId] WHERE b.[id] IS NULL)
    THROW 51001, N'sales contains (companyId, branchId) rows with no branch master row. Reconcile orphans first (see header).', 1;
IF EXISTS (SELECT 1 FROM [dbo].[return_records] r LEFT JOIN [dbo].[branches] b ON b.[companyId] = r.[companyId] AND b.[id] = r.[branchId] WHERE b.[id] IS NULL)
    THROW 51002, N'return_records contains (companyId, branchId) rows with no branch master row. Reconcile orphans first (see header).', 1;
IF EXISTS (SELECT 1 FROM [dbo].[batches] bt LEFT JOIN [dbo].[branches] b ON b.[companyId] = bt.[companyId] AND b.[id] = bt.[branchId] WHERE b.[id] IS NULL)
    THROW 51003, N'batches contains (companyId, branchId) rows with no branch master row. Reconcile orphans first (see header).', 1;
IF EXISTS (SELECT 1 FROM [dbo].[receiving_backup_events] e LEFT JOIN [dbo].[branches] b ON b.[companyId] = e.[companyId] AND b.[id] = e.[branchId] WHERE b.[id] IS NULL)
    THROW 51004, N'receiving_backup_events contains (companyId, branchId) rows with no branch master row. Reconcile orphans first (see header).', 1;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_sales_branch_company')
BEGIN
    ALTER TABLE [dbo].[sales] ADD CONSTRAINT [FK_sales_branch_company]
        FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
        ON DELETE NO ACTION ON UPDATE NO ACTION;
END;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_return_records_branch_company')
BEGIN
    ALTER TABLE [dbo].[return_records] ADD CONSTRAINT [FK_return_records_branch_company]
        FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
        ON DELETE NO ACTION ON UPDATE NO ACTION;
END;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_batches_branch_company')
BEGIN
    ALTER TABLE [dbo].[batches] ADD CONSTRAINT [FK_batches_branch_company]
        FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
        ON DELETE NO ACTION ON UPDATE NO ACTION;
END;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_receiving_backup_events_branch_company')
BEGIN
    ALTER TABLE [dbo].[receiving_backup_events] ADD CONSTRAINT [FK_receiving_backup_events_branch_company]
        FOREIGN KEY ([companyId], [branchId]) REFERENCES [dbo].[branches]([companyId], [id])
        ON DELETE NO ACTION ON UPDATE NO ACTION;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
