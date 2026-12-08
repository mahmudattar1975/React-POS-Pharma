// Document-number kinds shared by the allocation API client. Kept dependency-free so the
// sales store (and its tests) can reference the kind union without importing fetch code.
export const DOCUMENT_KINDS = [
  'sale_simplified',
  'sale_standard',
  'sale_return',
  'purchase',
  'purchase_return',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
