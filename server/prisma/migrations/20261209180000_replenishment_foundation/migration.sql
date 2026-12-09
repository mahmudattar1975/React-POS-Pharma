-- Phase 0 replenishment foundation.
--
-- Why this migration is hand-written: this repository's historical migrations contain `GO`
-- batch separators that Prisma's shadow database cannot replay (P3006), so `migrate dev` cannot
-- generate a clean diff here. The statements below are limited to the three Phase 0 objects:
--   * branches.isHq
--   * item_daily_sales (daily sales aggregate; the shortage screen must not scan sale_lines)
--   * replenishment_policies (scoped cover/safety policy)
--
-- INCLUDE columns are intentionally added on the covering indexes: the shortage query aggregates
-- qtySold/qtyReturned/netQty per item over the window, and Prisma's schema DSL cannot express
-- INCLUDE. The @@index declarations in schema.prisma keep the key columns honest.

ALTER TABLE [dbo].[branches]
  ADD [isHq] BIT NOT NULL CONSTRAINT [branches_isHq_df] DEFAULT 0;

CREATE INDEX [branches_companyId_isHq_idx]
  ON [dbo].[branches] ([companyId], [isHq]);

CREATE TABLE [dbo].[item_daily_sales] (
  [companyId] NVARCHAR(100) NOT NULL,
  [branchId] NVARCHAR(100) NOT NULL,
  [itemId] DECIMAL(8,0) NOT NULL,
  [salesDate] DATE NOT NULL,
  [qtySold] INT NOT NULL,
  [qtyReturned] INT NOT NULL,
  [netQty] INT NOT NULL,
  [revenue] DECIMAL(12,3) NOT NULL,
  [invoiceCount] INT NOT NULL,
  CONSTRAINT [PK_item_daily_sales] PRIMARY KEY CLUSTERED
    ([companyId], [branchId], [itemId], [salesDate])
);

-- Primary read path: one branch, one date window, all items.
CREATE INDEX [IX_ids_branch_date]
  ON [dbo].[item_daily_sales] ([companyId], [branchId], [salesDate])
  INCLUDE ([itemId], [qtySold], [qtyReturned], [netQty]);

-- Secondary read path: one item across branches/dates (HQ aggregation and trend checks).
CREATE INDEX [IX_ids_item_date]
  ON [dbo].[item_daily_sales] ([companyId], [itemId], [salesDate])
  INCLUDE ([branchId], [netQty]);

ALTER TABLE [dbo].[item_daily_sales]
  ADD CONSTRAINT [item_daily_sales_itemId_fkey]
  FOREIGN KEY ([itemId]) REFERENCES [dbo].[items]([id])
  ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE [dbo].[item_daily_sales]
  ADD CONSTRAINT [item_daily_sales_branchId_fkey]
  FOREIGN KEY ([branchId]) REFERENCES [dbo].[branches]([id])
  ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE [dbo].[replenishment_policies] (
  [id] NVARCHAR(100) NOT NULL,
  [companyId] NVARCHAR(100) NOT NULL,
  [scopeType] NVARCHAR(20) NOT NULL,
  [scopeId] NVARCHAR(100) NULL,
  [coverDays] INT NOT NULL CONSTRAINT [replenishment_policies_coverDays_df] DEFAULT 30,
  [safetyMode] NVARCHAR(20) NOT NULL CONSTRAINT [replenishment_policies_safetyMode_df] DEFAULT 'days',
  [safetyDays] INT NOT NULL CONSTRAINT [replenishment_policies_safetyDays_df] DEFAULT 3,
  [serviceLevel] DECIMAL(6,4) NOT NULL CONSTRAINT [replenishment_policies_serviceLevel_df] DEFAULT 0.95,
  [branchLeadTimeDays] INT NOT NULL CONSTRAINT [replenishment_policies_branchLeadTimeDays_df] DEFAULT 2,
  [salesWindowDays] INT NOT NULL CONSTRAINT [replenishment_policies_salesWindowDays_df] DEFAULT 30,
  [maxCoverDays] INT NOT NULL CONSTRAINT [replenishment_policies_maxCoverDays_df] DEFAULT 45,
  [nearExpiryDays] INT NOT NULL CONSTRAINT [replenishment_policies_nearExpiryDays_df] DEFAULT 90,
  [minOrderQty] INT NOT NULL CONSTRAINT [replenishment_policies_minOrderQty_df] DEFAULT 0,
  [orderMultipleOverride] INT NULL,
  [autoSuggest] BIT NOT NULL CONSTRAINT [replenishment_policies_autoSuggest_df] DEFAULT 1,
  [updatedBy] NVARCHAR(100) NULL,
  [updatedAt] DATETIME2 NOT NULL,
  CONSTRAINT [replenishment_policies_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE INDEX [IX_rp_scope]
  ON [dbo].[replenishment_policies] ([companyId], [scopeType], [scopeId])
  INCLUDE ([coverDays], [safetyDays], [salesWindowDays], [maxCoverDays],
           [nearExpiryDays], [minOrderQty], [orderMultipleOverride], [autoSuggest],
           [branchLeadTimeDays]);
