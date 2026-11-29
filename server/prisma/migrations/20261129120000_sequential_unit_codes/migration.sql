-- Units.UnitCode now follows the same deterministic rule as Categories.CategoryCode: the 14 seeded
-- rows use UNT-001..UNT-014 and new rows continue at UNT-015. The old ERP/mnemonic codes stay valid
-- through dbo.UnitLegacyCodes so items whose free-text unit is BUTTL (or BOX, STRIP, ...) still
-- resolve to the same UnitID after the code rename.
-- Apply with: cd server; npx prisma migrate deploy

BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'[dbo].[UnitLegacyCodes]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[UnitLegacyCodes] (
        [UnitLegacyCodeID] INT IDENTITY(1, 1) NOT NULL
            CONSTRAINT [UnitLegacyCodes_pkey] PRIMARY KEY CLUSTERED,
        [UnitID] INT NOT NULL,
        [LegacyCode] NVARCHAR(50) NOT NULL
            CONSTRAINT [UnitLegacyCodes_LegacyCode_key] UNIQUE NONCLUSTERED,
        CONSTRAINT [UnitLegacyCodes_UnitID_fkey]
            FOREIGN KEY ([UnitID]) REFERENCES [dbo].[Units]([UnitID])
            ON DELETE CASCADE ON UPDATE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT 1 FROM [sys].[indexes]
    WHERE [name] = N'UnitLegacyCodes_UnitID_idx' AND [object_id] = OBJECT_ID(N'[dbo].[UnitLegacyCodes]')
)
BEGIN
    CREATE INDEX [UnitLegacyCodes_UnitID_idx] ON [dbo].[UnitLegacyCodes]([UnitID]);
END;

;WITH [legacy] ([UnitID], [LegacyCode]) AS (
    SELECT * FROM (VALUES
        (1,  N'BOX'),
        (2,  N'STRIP'),
        (3,  N'BOTTLE'),
        (4,  N'VIAL'),
        (5,  N'TIN'),
        (6,  N'CARTON'),
        (7,  N'TABLET'),
        (8,  N'CAPSULE'),
        (9,  N'PACK'),
        (10, N'PIECE'),
        (11, N'SACHET'),
        (12, N'BUTTL'),
        (13, N'UNIT'),
        (14, N'ML')
    ) AS [v] ([UnitID], [LegacyCode])
)
INSERT INTO [dbo].[UnitLegacyCodes] ([UnitID], [LegacyCode])
SELECT [l].[UnitID], [l].[LegacyCode]
FROM [legacy] AS [l]
WHERE EXISTS (SELECT 1 FROM [dbo].[Units] AS [u] WHERE [u].[UnitID] = [l].[UnitID])
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[UnitLegacyCodes] AS [a]
      WHERE [a].[UnitID] = [l].[UnitID] AND [a].[LegacyCode] = [l].[LegacyCode]
  )
  AND NOT EXISTS (
      SELECT 1 FROM [dbo].[UnitLegacyCodes] AS [a]
      WHERE [a].[LegacyCode] = [l].[LegacyCode] AND [a].[UnitID] <> [l].[UnitID]
  );

-- A row added before this migration may already own UNT-001..UNT-014. Refuse to overwrite its code;
-- the owner must free the target code so the seeded rows stay deterministic across branch databases.
IF EXISTS (
    SELECT 1
    FROM [dbo].[Units] AS [u]
    JOIN (VALUES
        (1,  N'UNT-001'), (2,  N'UNT-002'), (3,  N'UNT-003'), (4,  N'UNT-004'),
        (5,  N'UNT-005'), (6,  N'UNT-006'), (7,  N'UNT-007'), (8,  N'UNT-008'),
        (9,  N'UNT-009'), (10, N'UNT-010'), (11, N'UNT-011'), (12, N'UNT-012'),
        (13, N'UNT-013'), (14, N'UNT-014')
    ) AS [t] ([UnitID], [UnitCode]) ON [u].[UnitCode] = [t].[UnitCode]
    WHERE [u].[UnitID] <> [t].[UnitID]
)
BEGIN
    THROW 50001,
        N'Cannot apply sequential unit codes: UNT-001..UNT-014 are already used by another unit. Free those codes and rerun the migration.',
        1;
END;

;WITH [target] ([UnitID], [UnitCode]) AS (
    SELECT * FROM (VALUES
        (1,  N'UNT-001'), (2,  N'UNT-002'), (3,  N'UNT-003'), (4,  N'UNT-004'),
        (5,  N'UNT-005'), (6,  N'UNT-006'), (7,  N'UNT-007'), (8,  N'UNT-008'),
        (9,  N'UNT-009'), (10, N'UNT-010'), (11, N'UNT-011'), (12, N'UNT-012'),
        (13, N'UNT-013'), (14, N'UNT-014')
    ) AS [v] ([UnitID], [UnitCode])
)
UPDATE [u]
SET [u].[UnitCode] = [t].[UnitCode]
FROM [dbo].[Units] AS [u]
JOIN [target] AS [t] ON [u].[UnitID] = [t].[UnitID]
WHERE [u].[UnitCode] <> [t].[UnitCode];

-- Re-link any item whose unitId was never backfilled (or points at a removed master). Match the
-- free-text label against the NEW code, either bilingual name, or a preserved legacy alias. A valid
-- existing FK is never overwritten, so a deliberately chosen master stays intact.
EXEC sp_executesql N'
UPDATE [i]
SET [unitId] = (
    SELECT TOP 1 [u].[UnitID]
    FROM [dbo].[Units] AS [u]
    LEFT JOIN [dbo].[UnitLegacyCodes] AS [l] ON [l].[UnitID] = [u].[UnitID]
    WHERE UPPER(LTRIM(RTRIM([i].[unit]))) IN (
        UPPER(LTRIM(RTRIM([u].[UnitCode]))),
        UPPER(LTRIM(RTRIM([u].[UnitNameEn]))),
        UPPER(LTRIM(RTRIM([u].[UnitNameAr]))),
        UPPER(LTRIM(RTRIM([l].[LegacyCode])))
    )
    ORDER BY [u].[UnitID]
)
FROM [dbo].[items] AS [i]
WHERE [i].[unitId] IS NULL
   OR NOT EXISTS (SELECT 1 FROM [dbo].[Units] AS [m] WHERE [m].[UnitID] = [i].[unitId]);
';

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
