SET NOCOUNT ON;
SELECT i.name AS index_name, i.type_desc AS index_type
FROM sys.indexes AS i
WHERE i.object_id = OBJECT_ID(N'dbo.receiving_backup_events');
GO
SET SHOWPLAN_ALL ON;
GO
SELECT id, kind, branchId FROM dbo.receiving_backup_events WHERE id = N'rcv-probe';
GO
SELECT id FROM dbo.receiving_backup_events WHERE branchId = N't1' AND itemId = N'itm-1' AND batchNo = N'B1';
GO
SET SHOWPLAN_ALL OFF;
GO
