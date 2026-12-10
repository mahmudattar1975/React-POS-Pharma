-- Phase 8 (continued): narrow index for Arabic name contains-searches.
-- The catalogue search falls back to nameAr LIKE '%...%' when a query matches no code prefix;
-- without an index that scans the wide items heap. (nameAr, id) covering makes the contains
-- scan ride narrow index pages; prefix searches on nameAr seek it directly too.

BEGIN TRY
BEGIN TRAN;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_items_nameAr_id' AND object_id = OBJECT_ID(N'dbo.items'))
BEGIN
    CREATE INDEX [IX_items_nameAr_id] ON [dbo].[items] ([nameAr], [id]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
