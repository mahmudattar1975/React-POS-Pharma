// Scientific Materials master (dbo.ScientificMaterials) and the item link payload
// (dbo.ItemScientificMaterials). The item's own free-text strength/dosageForm fields stay
// untouched: material != strength != dosage form.
export interface ScientificMaterial {
  materialId: number;
  materialCode: string;
  nameEn: string;
  nameAr: string;
  description?: string | null;
  isActive: boolean;
}

// Links as carried on the frontend Item (sent through the item import writer on save).
// The optional name/code fields are denormalized by the catalogue sync so POS search can
// match by material name/code offline; the import writer ignores them.
export interface ItemScientificMaterialLink {
  materialId: number;
  strengthValue?: number | null;
  strengthUnit?: string | null;
  sequence: number;
  materialCode?: string;
  nameEn?: string;
  nameAr?: string;
}

// Link row as returned by GET /api/items/:id/scientific-materials (material names resolved).
export interface ScientificMaterialLinkDetail extends ItemScientificMaterialLink {
  materialCode: string;
  nameEn: string;
  nameAr: string;
}

// One row of GET /api/scientific-materials/:id/items (alternatives lookup).
export interface ScientificMaterialItem {
  itemId: number;
  legacyId: string | null;
  itemCode: string | null;
  barcode: string;
  nameEn: string;
  nameAr: string;
  strengthValue: number | null;
  strengthUnit: string | null;
  sequence: number;
}
