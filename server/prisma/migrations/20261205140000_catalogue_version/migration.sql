-- O(1) catalogue version for GET /api/items revalidation.
--
-- Previously every catalogue read ran CHECKSUM_AGG(BINARY_CHECKSUM(*)) over the whole
-- dbo.items heap (~216 ms at 31,839 rows) just to decide whether a terminal's copy was
-- current. This singleton row is maintained by AFTER triggers: any INSERT/UPDATE/DELETE
-- against dbo.items or dbo.ItemBarcodes bumps Version by 1 (per statement) and adjusts
-- the row counters by the inserted/deleted delta. The endpoint reads this one row; if
-- the table is absent it falls back to the checksum scan.
CREATE TABLE [dbo].[CatalogueVersion] (
    [Id]           TINYINT   NOT NULL,
    [Version]      BIGINT    NOT NULL,
    [ItemsCount]   BIGINT    NOT NULL,
    [AliasesCount] BIGINT    NOT NULL,
    [UpdatedAt]    DATETIME2 NOT NULL,
    CONSTRAINT [PK_CatalogueVersion] PRIMARY KEY CLUSTERED ([Id] ASC)
);
GO
INSERT INTO [dbo].[CatalogueVersion] ([Id], [Version], [ItemsCount], [AliasesCount], [UpdatedAt])
SELECT 1, 1,
       (SELECT COUNT_BIG(*) FROM [dbo].[items]),
       (SELECT COUNT_BIG(*) FROM [dbo].[ItemBarcodes]),
       SYSDATETIME();
GO
CREATE TRIGGER [dbo].[items_catalogue_version_bump]
ON [dbo].[items]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @delta BIGINT = (SELECT COUNT_BIG(*) FROM inserted) - (SELECT COUNT_BIG(*) FROM deleted);
    UPDATE [dbo].[CatalogueVersion]
    SET [Version] = [Version] + 1,
        [ItemsCount] = [ItemsCount] + @delta,
        [UpdatedAt] = SYSDATETIME()
    WHERE [Id] = 1;
END
GO
CREATE TRIGGER [dbo].[itembarcodes_catalogue_version_bump]
ON [dbo].[ItemBarcodes]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @delta BIGINT = (SELECT COUNT_BIG(*) FROM inserted) - (SELECT COUNT_BIG(*) FROM deleted);
    UPDATE [dbo].[CatalogueVersion]
    SET [Version] = [Version] + 1,
        [AliasesCount] = [AliasesCount] + @delta,
        [UpdatedAt] = SYSDATETIME()
    WHERE [Id] = 1;
END
GO
