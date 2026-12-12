-- Scientific Materials master + Item<->Material many-to-many (additive only; dbo.items untouched).
-- Follows the BrandMaster conventions: PascalCase master table, server-generated SCI-#### code,
-- bilingual names, IsActive BIT, CreatedBy/UpdatedBy audit columns (auto-stamped by the Prisma
-- extension), NO ACTION foreign keys (deactivate instead of deleting linked rows).

CREATE TABLE [dbo].[ScientificMaterials] (
    [MaterialID] INT IDENTITY(1,1) NOT NULL,
    [MaterialCode] NVARCHAR(50) NOT NULL,
    [ScientificNameEn] NVARCHAR(150) NOT NULL,
    [ScientificNameAr] NVARCHAR(150) NOT NULL,
    [Description] NVARCHAR(500) NULL,
    [IsActive] BIT NOT NULL CONSTRAINT [DF_ScientificMaterials_IsActive] DEFAULT (1),
    [CreatedAt] DATETIME2(0) NOT NULL CONSTRAINT [DF_ScientificMaterials_CreatedAt] DEFAULT (SYSDATETIME()),
    [UpdatedAt] DATETIME2(0) NULL,
    [CreatedBy] NVARCHAR(30) NULL,
    [UpdatedBy] NVARCHAR(30) NULL,
    [CreatedById] INT NULL,
    [UpdatedById] INT NULL,
    CONSTRAINT [PK_ScientificMaterials] PRIMARY KEY CLUSTERED ([MaterialID] ASC),
    CONSTRAINT [UQ_ScientificMaterials_Code] UNIQUE ([MaterialCode]),
    CONSTRAINT [UQ_ScientificMaterials_NameEn] UNIQUE ([ScientificNameEn])
);

CREATE INDEX [IX_ScientificMaterials_NameAr] ON [dbo].[ScientificMaterials] ([ScientificNameAr]);
CREATE INDEX [IX_ScientificMaterials_IsActive] ON [dbo].[ScientificMaterials] ([IsActive]);

-- ItemId is dbo.items.id (Decimal(8,0) row number, the real items PK).
CREATE TABLE [dbo].[ItemScientificMaterials] (
    [ItemId] DECIMAL(8,0) NOT NULL,
    [MaterialID] INT NOT NULL,
    [StrengthValue] DECIMAL(18,3) NULL,
    [StrengthUnit] NVARCHAR(20) NULL,
    [Sequence] INT NOT NULL CONSTRAINT [DF_ItemScientificMaterials_Sequence] DEFAULT (0),
    [CreatedAt] DATETIME2(0) NOT NULL CONSTRAINT [DF_ItemScientificMaterials_CreatedAt] DEFAULT (SYSDATETIME()),
    [UpdatedAt] DATETIME2(0) NULL,
    [CreatedBy] NVARCHAR(30) NULL,
    [UpdatedBy] NVARCHAR(30) NULL,
    [CreatedById] INT NULL,
    [UpdatedById] INT NULL,
    CONSTRAINT [PK_ItemScientificMaterials] PRIMARY KEY CLUSTERED ([ItemId] ASC, [MaterialID] ASC),
    CONSTRAINT [FK_ISM_Item] FOREIGN KEY ([ItemId]) REFERENCES [dbo].[items] ([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT [FK_ISM_Material] FOREIGN KEY ([MaterialID]) REFERENCES [dbo].[ScientificMaterials] ([MaterialID]) ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- Reverse lookup (material -> its items) without scanning the item-major PK.
CREATE INDEX [IX_ISM_Material_Item] ON [dbo].[ItemScientificMaterials] ([MaterialID], [ItemId])
    INCLUDE ([StrengthValue], [StrengthUnit], [Sequence]);

-- Permission seed (same idempotent pattern as 20261210170000_rbac_users_permissions).
INSERT INTO [dbo].[permissions] ([Code], [Module], [NameEn], [NameAr])
SELECT v.[Code], v.[Module], v.[NameEn], v.[NameAr] FROM (VALUES
  (N'masters.scientificMaterials.edit', N'masters', N'Edit scientific materials', N'تحرير المواد العلمية')
) AS v([Code], [Module], [NameEn], [NameAr])
WHERE NOT EXISTS (SELECT 1 FROM [dbo].[permissions] p WHERE p.[Code] = v.[Code]);

-- ADMIN holds every permission (same transitional-superuser grant as the RBAC seed).
INSERT INTO [dbo].[role_permissions] ([RoleId], [PermissionCode])
SELECT r.[Id], p.[Code] FROM [dbo].[roles] r JOIN [dbo].[permissions] p ON 1=1
WHERE r.[CompanyId] = N'cc-co-001' AND r.[Code] = N'ADMIN' AND p.[Code] = N'masters.scientificMaterials.edit'
  AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] rp WHERE rp.[RoleId] = r.[Id] AND rp.[PermissionCode] = p.[Code]);

-- INVENTORY_MANAGER owns the masters alongside brands/units/categories.
INSERT INTO [dbo].[role_permissions] ([RoleId], [PermissionCode])
SELECT r.[Id], p.[Code] FROM [dbo].[roles] r JOIN [dbo].[permissions] p ON p.[Code] = N'masters.scientificMaterials.edit'
WHERE r.[CompanyId] = N'cc-co-001' AND r.[Code] = N'INVENTORY_MANAGER'
  AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] rp WHERE rp.[RoleId] = r.[Id] AND rp.[PermissionCode] = p.[Code]);
