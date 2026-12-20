import type { PackLevel } from './catalog';

export type ContractStatus = 'draft' | 'active' | 'expired' | 'cancelled';

export interface SupplierContractLine {
  itemId: string;
  itemNameEn?: string;
  itemNameAr?: string;
  /** Agreed purchase price (SAR, excl. VAT) per the packLevel unit (or base unit when no pack). */
  agreedUnitPrice: number;
  /** The unit the agreed price is expressed in. Omit for non-packed items. */
  packLevel?: PackLevel;
  note?: string;
}

export interface SupplierContract {
  id: string;
  contractNo: string;
  supplierId: string;
  supplierName: string;
  reference?: string;
  startDate: string; // ISO date (YYYY-MM-DD)
  endDate: string;   // ISO date (YYYY-MM-DD)
  status: ContractStatus;
  lines: SupplierContractLine[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}
