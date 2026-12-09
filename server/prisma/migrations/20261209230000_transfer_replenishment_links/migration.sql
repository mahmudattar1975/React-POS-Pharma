-- Phase 3: link stock transfers to the replenishment requests they fulfil.
-- Allocation-generated transfers carry sourceRequestId on the header and sourceRequestLineId on
-- every line, so fulfilment/backorder math joins transfers instead of guessing. Manual transfers
-- keep NULL. Idempotent.

BEGIN TRY
BEGIN TRAN;

IF COL_LENGTH('dbo.stock_transfers', 'sourceRequestId') IS NULL
BEGIN
    ALTER TABLE [dbo].[stock_transfers] ADD [sourceRequestId] NVARCHAR(100) NULL;
    ALTER TABLE [dbo].[stock_transfers]
      ADD CONSTRAINT [FK_st_source_request] FOREIGN KEY ([sourceRequestId])
        REFERENCES [dbo].[replenishment_requests]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    CREATE NONCLUSTERED INDEX [IX_st_request] ON [dbo].[stock_transfers]([sourceRequestId]);
END;

IF COL_LENGTH('dbo.stock_transfer_lines', 'sourceRequestLineId') IS NULL
BEGIN
    ALTER TABLE [dbo].[stock_transfer_lines] ADD [sourceRequestLineId] NVARCHAR(100) NULL;
    ALTER TABLE [dbo].[stock_transfer_lines]
      ADD CONSTRAINT [FK_stl_source_request_line] FOREIGN KEY ([sourceRequestLineId])
        REFERENCES [dbo].[replenishment_request_lines]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
    CREATE NONCLUSTERED INDEX [IX_stl_request_line] ON [dbo].[stock_transfer_lines]([sourceRequestLineId]);
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
