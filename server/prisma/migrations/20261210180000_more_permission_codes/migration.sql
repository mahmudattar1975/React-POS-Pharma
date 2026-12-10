-- RBAC Phase 4: three more permission codes used by the replenishment/incentive
-- surfaces that were previously gated by the blanket admin check. Seeded to the
-- ADMIN role only (behavior preserved); other roles can be granted them later from
-- Settings > Users & Roles without another migration.
--
-- APPLY (same manual sqlcmd flow as earlier migrations):
--   1. Full backup of dotnet_pos first.
--   2. sqlcmd -S <server> -d dotnet_pos -f 65001 -i migration.sql
--   3. npx prisma migrate resolve --applied 20261210180000_more_permission_codes

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET ARITHABORT ON;

BEGIN TRY
BEGIN TRAN;

INSERT INTO [dbo].[permissions] ([Code], [Module], [NameEn], [NameAr])
SELECT v.[Code], v.[Module], v.[NameEn], v.[NameAr] FROM (VALUES
  (N'incentives.items.manage', N'incentives', N'Manage incentive items', N'إدارة عناصر الحوافز'),
  (N'incentives.records.create', N'incentives', N'Create incentive records', N'إنشاء سجلات حوافز'),
  (N'notifications.manage', N'notifications', N'Manage notification settings and dispatch', N'إدارة إعدادات الإشعارات والإرسال')
) AS v([Code], [Module], [NameEn], [NameAr])
WHERE NOT EXISTS (SELECT 1 FROM [dbo].[permissions] p WHERE p.[Code] = v.[Code]);

INSERT INTO [dbo].[role_permissions] ([RoleId], [PermissionCode])
SELECT r.[Id], p.[Code] FROM [dbo].[roles] r JOIN [dbo].[permissions] p ON p.[Code] IN (
  N'incentives.items.manage', N'incentives.records.create', N'notifications.manage')
WHERE r.[Code] = N'ADMIN'
  AND NOT EXISTS (SELECT 1 FROM [dbo].[role_permissions] rp WHERE rp.[RoleId] = r.[Id] AND rp.[PermissionCode] = p.[Code]);

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;

-- ROLLBACK (manual; uncomment to run):
-- DELETE FROM [dbo].[role_permissions] WHERE [PermissionCode] IN (N'incentives.items.manage', N'incentives.records.create', N'notifications.manage');
-- DELETE FROM [dbo].[permissions] WHERE [Code] IN (N'incentives.items.manage', N'incentives.records.create', N'notifications.manage');
