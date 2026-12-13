-- POS Sync Phase 6: append-only inventory movement ledger.
-- Local authoritative movements (sale/return against this deployment's batches) carry the
-- post-move balance; central mirror movements (sync_sale/sync_return consolidated from a
-- branch) carry balanceAfter=NULL because HQ does not hold the branch's physical stock.
-- Reconciliation compares, per batch, the latest ledger balance against batches.qtyOnHand.

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID(N'dbo.InventoryMovements') IS NULL
BEGIN
    CREATE TABLE [dbo].[InventoryMovements] (
        [seq] INT IDENTITY(1,1) NOT NULL,
        [companyId] NVARCHAR(100) NOT NULL,
        [branchId] NVARCHAR(100) NOT NULL,
        [itemId] DECIMAL(8,0) NOT NULL,
        [batchId] NVARCHAR(100) NULL,
        [batchNo] NVARCHAR(50) NOT NULL,
        [movementType] NVARCHAR(30) NOT NULL,
        [qty] INT NOT NULL,
        [balanceAfter] INT NULL,
        [referenceType] NVARCHAR(30) NOT NULL,
        [referenceId] NVARCHAR(100) NOT NULL,
        [sourceMessageId] NVARCHAR(100) NULL,
        [occurredAt] DATETIME2 NOT NULL CONSTRAINT [DF_InventoryMovements_occurredAt] DEFAULT SYSDATETIME(),
        [CreatedBy] NVARCHAR(30) NULL,
        [UpdatedBy] NVARCHAR(30) NULL,
        [CreatedById] INT NULL,
        [UpdatedById] INT NULL,
        CONSTRAINT [PK_InventoryMovements] PRIMARY KEY CLUSTERED ([seq])
    );
    CREATE NONCLUSTERED INDEX [IX_InvMov_Batch] ON [dbo].[InventoryMovements] ([companyId], [branchId], [itemId], [batchNo]);
    CREATE NONCLUSTERED INDEX [IX_InvMov_Reference] ON [dbo].[InventoryMovements] ([branchId], [referenceType], [referenceId]);
    CREATE NONCLUSTERED INDEX [IX_InvMov_BranchTime] ON [dbo].[InventoryMovements] ([companyId], [branchId], [occurredAt]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
