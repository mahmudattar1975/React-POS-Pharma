-- Manufacturers.CompanyNo keeps its name but changes from INT to NVARCHAR(50): the five seeded rows
-- become MN001..MN005 and any later row continues at MN006. Old numeric keys stay in
-- dbo.ManufacturerLegacyCodes so existing items and Excel cells such as "3" still resolve to MN003
-- instead of creating a duplicate company. dbo.items.manufacturerNo is rewritten to the new canonical
-- code, and the items_sync_master_keys trigger is recreated against the new type.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'[dbo].[ManufacturerLegacyCodes]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[ManufacturerLegacyCodes] (
        [ManufacturerLegacyCodeID] INT IDENTITY(1, 1) NOT NULL
            CONSTRAINT [ManufacturerLegacyCodes_pkey] PRIMARY KEY CLUSTERED,
        [ManufacturerID] INT NOT NULL,
        [LegacyCode] NVARCHAR(50) NOT NULL
            CONSTRAINT [ManufacturerLegacyCodes_LegacyCode_key] UNIQUE NONCLUSTERED,
        CONSTRAINT [ManufacturerLegacyCodes_ManufacturerID_fkey]
            FOREIGN KEY ([ManufacturerID]) REFERENCES [dbo].[Manufacturers]([ManufacturerID])
            ON DELETE CASCADE ON UPDATE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'ManufacturerLegacyCodes_ManufacturerID_idx' AND [object_id] = OBJECT_ID(N'[dbo].[ManufacturerLegacyCodes]')
)
BEGIN
    CREATE INDEX [ManufacturerLegacyCodes_ManufacturerID_idx] ON [dbo].[ManufacturerLegacyCodes]([ManufacturerID]);
END;

-- Preserve every numeric CompanyNo before the column is converted. The guards keep the alias unique
-- across manufacturers, so a reused old number can never silently point at two rows.
EXEC sp_executesql N'
INSERT INTO [dbo].[ManufacturerLegacyCodes] ([ManufacturerID], [LegacyCode])
SELECT [m].[ManufacturerID], CONVERT(NVARCHAR(50), [m].[CompanyNo])
FROM [dbo].[Manufacturers] AS [m]
WHERE NOT EXISTS (
    SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS [a]
    WHERE [a].[ManufacturerID] = [m].[ManufacturerID]
      AND [a].[LegacyCode] = CONVERT(NVARCHAR(50), [m].[CompanyNo])
)
AND NOT EXISTS (
    SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS [a]
    WHERE [a].[LegacyCode] = CONVERT(NVARCHAR(50), [m].[CompanyNo])
      AND [a].[ManufacturerID] <> [m].[ManufacturerID]
);
';

-- Keep the five seeded aliases even on a branch that already converted the column.
;WITH [seed] ([ManufacturerID], [LegacyCode]) AS (
    SELECT * FROM (VALUES
        (1, N'1'), (2, N'2'), (3, N'3'), (4, N'4'), (5, N'5')
    ) AS [v] ([ManufacturerID], [LegacyCode])
)
INSERT INTO [dbo].[ManufacturerLegacyCodes] ([ManufacturerID], [LegacyCode])
SELECT [s].[ManufacturerID], [s].[LegacyCode]
FROM [seed] AS [s]
WHERE EXISTS (SELECT 1 FROM [dbo].[Manufacturers] AS [m] WHERE [m].[ManufacturerID] = [s].[ManufacturerID])
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS [a]
      WHERE [a].[ManufacturerID] = [s].[ManufacturerID] AND [a].[LegacyCode] = [s].[LegacyCode]
  )
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS [a]
      WHERE [a].[LegacyCode] = [s].[LegacyCode] AND [a].[ManufacturerID] <> [s].[ManufacturerID]
  );

-- The saved trigger body still compares CompanyNo as an INT. Drop it before the type change and
-- recreate it at the end. Vendor logic is unchanged; manufacturer matching accepts the current code
-- or any preserved legacy alias.
IF OBJECT_ID(N'[dbo].[items_sync_master_keys]', N'TR') IS NOT NULL
    DROP TRIGGER [dbo].[items_sync_master_keys];

-- SQL Server will not ALTER a column that a unique constraint is built on, so remove the old
-- INT-based constraint first. The column must already be NVARCHAR before any MN code is written.
IF EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'Manufacturers_CompanyNo_key' AND [object_id] = OBJECT_ID(N'[dbo].[Manufacturers]')
)
    EXEC sp_executesql N'ALTER TABLE [dbo].[Manufacturers] DROP CONSTRAINT [Manufacturers_CompanyNo_key];';

EXEC sp_executesql N'ALTER TABLE [dbo].[Manufacturers] ALTER COLUMN [CompanyNo] NVARCHAR(50) NOT NULL;';

-- One deterministic code per old number: 1..999 are zero-padded to MN001..MN999; larger legacy
-- numbers keep all their digits so no two manufacturers can collapse onto the same code. Values that
-- are already MN codes are left alone, which makes a re-run harmless.
EXEC sp_executesql N'
UPDATE [dbo].[Manufacturers]
   SET [CompanyNo] =
       CASE WHEN LEN(LTRIM(RTRIM([CompanyNo]))) <= 3
            THEN N''MN'' + RIGHT(N''000'' + LTRIM(RTRIM([CompanyNo])), 3)
            ELSE N''MN'' + LTRIM(RTRIM([CompanyNo]))
       END
 WHERE LTRIM(RTRIM([CompanyNo])) NOT LIKE N''%[^0-9]%''
   AND LEN(LTRIM(RTRIM([CompanyNo]))) BETWEEN 1 AND 48;
';

EXEC sp_executesql N'
IF EXISTS (
    SELECT 1 FROM [dbo].[Manufacturers]
    WHERE [CompanyNo] IS NULL
       OR LEFT([CompanyNo], 2) <> N''MN''
       OR LEN([CompanyNo]) < 5
       OR SUBSTRING([CompanyNo], 3, LEN([CompanyNo])) LIKE N''%[^0-9]%''
)
    THROW 50002, N''Cannot apply sequential manufacturer codes: a manufacturer has no MN-style CompanyNo.'', 1;
';

EXEC sp_executesql N'
IF EXISTS (
    SELECT 1 FROM [dbo].[Manufacturers] GROUP BY [CompanyNo] HAVING COUNT(*) > 1
)
    THROW 50003, N''Cannot apply sequential manufacturer codes: duplicate CompanyNo values found.'', 1;
';

IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'Manufacturers_CompanyNo_key' AND [object_id] = OBJECT_ID(N'[dbo].[Manufacturers]')
)
BEGIN
    EXEC sp_executesql N'
    ALTER TABLE [dbo].[Manufacturers] ADD CONSTRAINT [Manufacturers_CompanyNo_key]
        UNIQUE NONCLUSTERED ([CompanyNo]);
    ';
END;

-- Rewrite item text keys to the canonical code. Exact MN codes are handled first; legacy numeric
-- values come second through the alias table. Unmatched legacy text is left untouched and keeps
-- working exactly as before, with a NULL FK.
EXEC sp_executesql N'
UPDATE [i]
   SET [manufacturerNo] = [m].[CompanyNo]
  FROM [dbo].[items] AS [i]
  JOIN [dbo].[Manufacturers] AS [m]
    ON [m].[CompanyNo] = LTRIM(RTRIM([i].[manufacturerNo]));

UPDATE [i]
   SET [manufacturerNo] = [m].[CompanyNo]
  FROM [dbo].[items] AS [i]
  JOIN [dbo].[Manufacturers] AS [m]
    ON EXISTS (
        SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS [l]
        WHERE [l].[ManufacturerID] = [m].[ManufacturerID]
          AND [l].[LegacyCode] = LTRIM(RTRIM([i].[manufacturerNo]))
    )
 WHERE COALESCE(LEN(LTRIM(RTRIM([i].[manufacturerNo]))), 0) > 0
   AND NOT EXISTS (
        SELECT 1 FROM [dbo].[Manufacturers] AS [exact]
        WHERE [exact].[CompanyNo] = LTRIM(RTRIM([i].[manufacturerNo]))
   );

UPDATE [i]
   SET [manufacturerId] = [m].[ManufacturerID]
  FROM [dbo].[items] AS [i]
  JOIN [dbo].[Manufacturers] AS [m]
    ON [m].[CompanyNo] = LTRIM(RTRIM([i].[manufacturerNo]))
 WHERE COALESCE(LEN(LTRIM(RTRIM([i].[manufacturerNo]))), 0) > 0
   AND ([i].[manufacturerId] IS NULL OR [i].[manufacturerId] <> [m].[ManufacturerID]);

UPDATE [i]
   SET [manufacturerId] = NULL
  FROM [dbo].[items] AS [i]
 WHERE COALESCE(LEN(LTRIM(RTRIM([i].[manufacturerNo]))), 0) > 0
   AND [i].[manufacturerId] IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM [dbo].[Manufacturers] AS [m]
         WHERE [m].[ManufacturerID] = [i].[manufacturerId]
           AND (
                [m].[CompanyNo] = LTRIM(RTRIM([i].[manufacturerNo]))
                OR EXISTS (
                    SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS [l]
                    WHERE [l].[ManufacturerID] = [m].[ManufacturerID]
                      AND [l].[LegacyCode] = LTRIM(RTRIM([i].[manufacturerNo]))
                )
           )
   );

UPDATE [i]
   SET [manufacturerNo] = [m].[CompanyNo]
  FROM [dbo].[items] AS [i]
  JOIN [dbo].[Manufacturers] AS [m] ON [m].[ManufacturerID] = [i].[manufacturerId]
 WHERE COALESCE(LEN(LTRIM(RTRIM([i].[manufacturerNo]))), 0) = 0
   AND ([i].[manufacturerNo] IS NULL OR [i].[manufacturerNo] <> [m].[CompanyNo]);

UPDATE [i]
   SET [manufacturerNo] = LTRIM(RTRIM([i].[manufacturerNo]))
  FROM [dbo].[items] AS [i]
 WHERE [i].[manufacturerNo] IS NOT NULL
   AND [i].[manufacturerNo] <> LTRIM(RTRIM([i].[manufacturerNo]));
';

DECLARE @triggerSql NVARCHAR(MAX) = N'
CREATE TRIGGER [dbo].[items_sync_master_keys] ON [dbo].[items]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF TRIGGER_NESTLEVEL() > 1 RETURN;

    UPDATE i
       SET [vendorId] = v.[VendorID]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[CustVendor] AS v ON v.[VendorNo] = LTRIM(RTRIM(ins.[vendorNo]))
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[vendorNo]))), 0) > 0
       AND (i.[vendorId] IS NULL OR i.[vendorId] <> v.[VendorID]);

    UPDATE i
       SET [vendorId] = NULL
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[vendorNo]))), 0) > 0
       AND i.[vendorId] IS NOT NULL
       AND NOT EXISTS (
            SELECT 1 FROM [dbo].[CustVendor] AS v
             WHERE v.[VendorNo] = LTRIM(RTRIM(ins.[vendorNo])) AND v.[VendorID] = i.[vendorId]
       );

    UPDATE i
       SET [vendorNo] = v.[VendorNo]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[CustVendor] AS v ON v.[VendorID] = ins.[vendorId]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[vendorNo]))), 0) = 0
       AND (i.[vendorNo] IS NULL OR i.[vendorNo] <> v.[VendorNo]);

    UPDATE i
       SET [vendorNo] = LTRIM(RTRIM(i.[vendorNo]))
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE i.[vendorNo] IS NOT NULL AND i.[vendorNo] <> LTRIM(RTRIM(i.[vendorNo]));

    UPDATE i
       SET [manufacturerId] = m.[ManufacturerID]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[Manufacturers] AS m
        ON m.[CompanyNo] = LTRIM(RTRIM(ins.[manufacturerNo]))
        OR EXISTS (
            SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS ml
            WHERE ml.[ManufacturerID] = m.[ManufacturerID]
              AND ml.[LegacyCode] = LTRIM(RTRIM(ins.[manufacturerNo]))
        )
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[manufacturerNo]))), 0) > 0
       AND (i.[manufacturerId] IS NULL OR i.[manufacturerId] <> m.[ManufacturerID]);

    UPDATE i
       SET [manufacturerId] = NULL
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[manufacturerNo]))), 0) > 0
       AND i.[manufacturerId] IS NOT NULL
       AND NOT EXISTS (
            SELECT 1 FROM [dbo].[Manufacturers] AS m
             WHERE m.[ManufacturerID] = i.[manufacturerId]
               AND (
                    m.[CompanyNo] = LTRIM(RTRIM(ins.[manufacturerNo]))
                    OR EXISTS (
                        SELECT 1 FROM [dbo].[ManufacturerLegacyCodes] AS ml
                        WHERE ml.[ManufacturerID] = m.[ManufacturerID]
                          AND ml.[LegacyCode] = LTRIM(RTRIM(ins.[manufacturerNo]))
                    )
               )
       );

    UPDATE i
       SET [manufacturerNo] = m.[CompanyNo]
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
      JOIN [dbo].[Manufacturers] AS m ON m.[ManufacturerID] = ins.[manufacturerId]
     WHERE COALESCE(LEN(LTRIM(RTRIM(ins.[manufacturerNo]))), 0) = 0
       AND (i.[manufacturerNo] IS NULL OR i.[manufacturerNo] <> m.[CompanyNo]);

    UPDATE i
       SET [manufacturerNo] = LTRIM(RTRIM(i.[manufacturerNo]))
      FROM [dbo].[items] AS i
      JOIN INSERTED AS ins ON ins.[id] = i.[id]
     WHERE i.[manufacturerNo] IS NOT NULL
       AND i.[manufacturerNo] <> LTRIM(RTRIM(i.[manufacturerNo]));
END;
';
EXEC sp_executesql @triggerSql;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
