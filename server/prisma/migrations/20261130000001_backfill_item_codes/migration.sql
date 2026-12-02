-- Backfill dbo.items.itemCode from the numeric suffix of the legacy string id:
--   itm-1    -> ITM-001
--   erp-101682 -> ITM-101682
-- Ids without a numeric suffix get the next free number. A guard refuses a duplicate instead of
-- silently overwriting an identity. The unique index is the final guard for concurrent imports.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

IF EXISTS (SELECT 1 FROM [dbo].[items] WHERE [itemCode] IS NOT NULL AND LEN([itemCode]) > 50)
BEGIN
    THROW 50021, N'Cannot add item codes: an existing itemCode is longer than 50 characters.', 1;
END;

;WITH [parsed] AS (
    SELECT [id],
        CASE
            WHEN [id] LIKE N'itm-[0-9]%' AND [id] NOT LIKE N'itm-%[^0-9]%'
                THEN TRY_CAST(RIGHT([id], LEN([id]) - 4) AS BIGINT)
            WHEN [id] LIKE N'erp-[0-9]%' AND [id] NOT LIKE N'erp-%[^0-9]%'
                THEN TRY_CAST(RIGHT([id], LEN([id]) - 4) AS BIGINT)
            ELSE NULL
        END AS [suffix]
    FROM [dbo].[items]
),
[base] AS (
    SELECT ISNULL(MAX([suffix]), 0) AS [maxSuffix] FROM [parsed]
),
[codes] AS (
    SELECT [id],
        N'ITM-' + CASE
            WHEN ISNULL([parsed].[suffix], [base].[maxSuffix] + ROW_NUMBER() OVER (ORDER BY [parsed].[id])) <= 999
                THEN RIGHT(N'000' + CONVERT(NVARCHAR(20),
                    ISNULL([parsed].[suffix], [base].[maxSuffix] + ROW_NUMBER() OVER (ORDER BY [parsed].[id]))), 3)
            ELSE CONVERT(NVARCHAR(20),
                ISNULL([parsed].[suffix], [base].[maxSuffix] + ROW_NUMBER() OVER (ORDER BY [parsed].[id])))
        END AS [itemCode]
    FROM [parsed] CROSS JOIN [base]
)
UPDATE [i]
SET [i].[itemCode] = [c].[itemCode]
FROM [dbo].[items] AS [i]
JOIN [codes] AS [c] ON [c].[id] = [i].[id]
WHERE [i].[itemCode] IS NULL;

IF EXISTS (
    SELECT 1 FROM [dbo].[items]
    WHERE [itemCode] IS NOT NULL
    GROUP BY [itemCode] HAVING COUNT(*) > 1
)
BEGIN
    THROW 50022, N'Cannot add item codes: two items resolved to the same code. Free one id suffix and rerun.', 1;
END;

IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'items_itemCode_key' AND [object_id] = OBJECT_ID(N'[dbo].[items]')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX [items_itemCode_key] ON [dbo].[items]([itemCode]);
END;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
