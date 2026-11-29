-- External dotnet_pos database: the two text columns whose names end with Code / No are explicitly
-- NVARCHAR(50), matching dotnet-pos-schema.prisma. DESIGN / STAGED ONLY - this file has NOT been
-- applied to any database. Guards fail before the ALTER if a stored value exceeds 50 characters,
-- so no barcode or invoice number is silently truncated.
SET NOCOUNT ON;
GO

IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.[COLUMNS]
    WHERE [TABLE_SCHEMA] = N'dbo' AND [TABLE_NAME] = N'item' AND [COLUMN_NAME] = N'Code'
      AND ([CHARACTER_MAXIMUM_LENGTH] > 50 OR [CHARACTER_MAXIMUM_LENGTH] = -1)
)
BEGIN
    IF EXISTS (SELECT 1 FROM [dbo].[item] WHERE DATALENGTH([Code]) > 100 OR [Code] IS NULL)
        THROW 50011, N'Cannot shrink dbo.item.Code to NVARCHAR(50): a barcode exceeds 50 characters or is NULL.', 1;

    EXEC sp_executesql N'ALTER TABLE [dbo].[item] ALTER COLUMN [Code] NVARCHAR(50) NOT NULL;';
END
GO

IF EXISTS (
    SELECT 1 FROM INFORMATION_SCHEMA.[COLUMNS]
    WHERE [TABLE_SCHEMA] = N'dbo' AND [TABLE_NAME] = N'pos' AND [COLUMN_NAME] = N'InvoiceNo'
      AND ([CHARACTER_MAXIMUM_LENGTH] > 50 OR [CHARACTER_MAXIMUM_LENGTH] = -1)
)
BEGIN
    IF EXISTS (SELECT 1 FROM [dbo].[pos] WHERE DATALENGTH([InvoiceNo]) > 100 OR [InvoiceNo] IS NULL)
        THROW 50012, N'Cannot shrink dbo.pos.InvoiceNo to NVARCHAR(50): an invoice number exceeds 50 characters or is NULL.', 1;

    IF EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'IX_pos_company_branch_invoice' AND [object_id] = OBJECT_ID(N'dbo.pos'))
        DROP INDEX [IX_pos_company_branch_invoice] ON [dbo].[pos];

    EXEC sp_executesql N'ALTER TABLE [dbo].[pos] ALTER COLUMN [InvoiceNo] NVARCHAR(50) NOT NULL;';

    IF NOT EXISTS (SELECT 1 FROM [sys].[indexes] WHERE [name] = N'IX_pos_company_branch_invoice' AND [object_id] = OBJECT_ID(N'dbo.pos'))
        CREATE INDEX [IX_pos_company_branch_invoice] ON [dbo].[pos]([CompanyId], [BranchId], [InvoiceNo]);
END
GO
