-- Sale-line purchase-cost snapshot.
--
-- Rule (owner): cost always comes from purchasing — a purchase invoice writes the batch's
-- costPrice at receiving, and a sale line freezes that batch cost at sale time
-- (unitCostPrice per base unit, totalCost for the line) so margin history never changes when a
-- later delivery reprices the batch. Idempotent; historical lines keep 0 (unknown, not wrong).

BEGIN TRY
BEGIN TRAN;

IF COL_LENGTH('dbo.sale_lines', 'unitCostPrice') IS NULL
BEGIN
    ALTER TABLE [dbo].[sale_lines]
      ADD [unitCostPrice] DECIMAL(12,3) NOT NULL
        CONSTRAINT [DF_sale_lines_unitCostPrice] DEFAULT 0;
END;

IF COL_LENGTH('dbo.sale_lines', 'totalCost') IS NULL
BEGIN
    ALTER TABLE [dbo].[sale_lines]
      ADD [totalCost] DECIMAL(12,3) NOT NULL
        CONSTRAINT [DF_sale_lines_totalCost] DEFAULT 0;
END;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
