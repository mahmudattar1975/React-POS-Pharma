import type { Principal } from './auth/principal.js';

// SEC-06: cross-branch availability is a useful till hint, but exact stock counts are commercial
// data. Admins (verified `isAdmin` from the JWT, including an admin role) keep the exact number;
// everyone else gets only a coarse band. There is deliberately no client-controlled override.
export type StockAvailability = 'in_stock' | 'low_stock';

// Chosen to be a *hint*, not a count: below ten units is "low", ten or more is "in stock". Branches
// with no stock are omitted by the queries, so there is no separate "out" row to expose.
const LOW_STOCK_THRESHOLD = 10;

export function stockAvailability(qtyOnHand: number): StockAvailability {
  return qtyOnHand < LOW_STOCK_THRESHOLD ? 'low_stock' : 'in_stock';
}

function canSeeExactStock(auth: Principal | undefined): boolean {
  // verifyToken folds an `admin` role into isAdmin, so this is the single verified admin signal.
  // A missing principal fails closed to the coarse view.
  return auth?.isAdmin === true;
}

export interface LocalBranchStockRow {
  branchId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  qtyOnHand: number;
}

export interface ErpBranchStockRow {
  storeNo: number;
  storeNameEn: string;
  storeNameAr: string;
  qtyOnHand: number;
}

export type LocalBranchStockDto = Omit<LocalBranchStockRow, 'qtyOnHand'> & {
  availability: StockAvailability;
  qtyOnHand?: number; // admins only
};

export type ErpBranchStockDto = Omit<ErpBranchStockRow, 'qtyOnHand'> & {
  availability: StockAvailability;
  qtyOnHand?: number; // admins only
};

// Explicit DTO construction instead of a generic object spread: the exact field is omitted from the
// object literal itself, and the projection stays cheap on a busy till.
export function projectLocalBranchStock(row: LocalBranchStockRow, auth: Principal | undefined): LocalBranchStockDto {
  const availability = stockAvailability(row.qtyOnHand);
  return canSeeExactStock(auth)
    ? {
      branchId: row.branchId,
      code: row.code,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      availability,
      qtyOnHand: row.qtyOnHand,
    }
    : {
      branchId: row.branchId,
      code: row.code,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      availability,
    };
}

export function projectErpBranchStock(row: ErpBranchStockRow, auth: Principal | undefined): ErpBranchStockDto {
  const availability = stockAvailability(row.qtyOnHand);
  return canSeeExactStock(auth)
    ? {
      storeNo: row.storeNo,
      storeNameEn: row.storeNameEn,
      storeNameAr: row.storeNameAr,
      availability,
      qtyOnHand: row.qtyOnHand,
    }
    : {
      storeNo: row.storeNo,
      storeNameEn: row.storeNameEn,
      storeNameAr: row.storeNameAr,
      availability,
    };
}
