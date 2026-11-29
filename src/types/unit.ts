// Unit-of-measure master ("وحدات القياس"), mirrored from dbo.Units. UnitCode follows the same
// sequential rule as CategoryCode; legacy POS/ERP codes stay valid through UnitLegacyCodes so an
// item whose free-text unit is BUTTL still resolves to the same row. The Item Master stores UnitNameEn
// in Item.unit so existing POS/receipt labels keep working; UnitID is the SQL FK for reporting.
export interface Unit {
  unitId: number;
  unitCode: string;
  nameAr: string;
  nameEn: string;
  // Old UnitCode values from dbo.UnitLegacyCodes; optional so older persisted copies still load.
  legacyCodes?: string[];
  // undefined = active, like Item.isActive, so older persisted copies keep every row selectable.
  isActive?: boolean;
}
