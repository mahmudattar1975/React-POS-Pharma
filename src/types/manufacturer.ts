// Manufacturer / company master ("بيانات الشركات الصانعة"), mirrored from dbo.Manufacturers.
// ManufacturerCode follows the same sequential rule as Units/Categories: MN001, MN002, … and the
// next row continues from the highest code in use. Old numeric keys are kept as aliases so items and
// imported sheets written before the rename still resolve to the same row.
export interface Manufacturer {
  id: string;
  // Stable MN001-style text key stored in Item.manufacturerNo. Assigned once; never edited.
  manufacturerCode: string;
  // Old numeric CompanyNo values from dbo.ManufacturerLegacyCodes. Optional so persisted copies from
  // before the code migration still load.
  legacyCodes?: string[];
  nameAr: string;
  nameEn: string;
  // "بيانات تفصيلية" - free-text address / contact person / phone / licence notes. Kept as one
  // block because the legacy screen's detail area was free text, not a fixed schema.
  details?: string;
  // undefined = active, the same convention as Item.isActive (every row saved before the switch
  // existed, and every imported row, keeps working).
  isActive?: boolean;
  // Last save timestamp (ISO) - the list's "last updated" column, like FCODCORP.fmodifiedon.
  updatedAt?: string;
}
