import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SupplierContract, SupplierContractLine } from '../types/contracts';
import type { Item, PackLevel } from '../types/catalog';
import { tabletsPerUnit } from '../utils/packUnits';
import { round2 } from '../utils/vat';

interface ContractState {
  contracts: SupplierContract[];
  upsertContract: (contract: SupplierContract) => void;
  removeContract: (id: string) => void;
}

export const useContractStore = create<ContractState>()(
  persist(
    (set) => ({
      contracts: [],
      upsertContract: (contract) =>
        set((s) => {
          const idx = s.contracts.findIndex((c) => c.id === contract.id);
          if (idx < 0) return { contracts: [contract, ...s.contracts] };
          const next = s.contracts.slice();
          next[idx] = contract;
          return { contracts: next };
        }),
      removeContract: (id) => set((s) => ({ contracts: s.contracts.filter((c) => c.id !== id) })),
    }),
    { name: 'supplier-contracts' },
  ),
);

export function isContractActive(contract: SupplierContract, onDate = new Date().toISOString().slice(0, 10)): boolean {
  if (contract.status === 'cancelled' || contract.status === 'draft') return false;
  return contract.startDate <= onDate && onDate <= contract.endDate;
}

export function isContractExpiringSoon(contract: SupplierContract, withinDays = 30, onDate = new Date()): boolean {
  const end = new Date(contract.endDate + 'T00:00:00Z');
  const diff = (end.getTime() - onDate.getTime()) / (24 * 60 * 60 * 1000);
  return diff >= 0 && diff <= withinDays;
}

/** Find the active contract line for a supplier+item (latest-updated active contract wins). */
export function findContractPrice(args: {
  contracts: SupplierContract[];
  supplierId: string;
  itemId: string;
  onDate?: string;
}): { contract: SupplierContract; line: SupplierContractLine } | null {
  const onDate = args.onDate ?? new Date().toISOString().slice(0, 10);
  const candidates = args.contracts
    .filter((c) => c.supplierId === args.supplierId && isContractActive(c, onDate))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const contract of candidates) {
    const line = contract.lines.find((l) => l.itemId === args.itemId && l.agreedUnitPrice > 0);
    if (line) return { contract, line };
  }
  return null;
}

/** Convert an agreed price into the purchase line's requested pack level (same rule as lastPurchaseUnitPrice). */
export function contractPriceForLevel(item: Item, line: SupplierContractLine, targetLevel?: PackLevel): number {
  if (!item.pack) return line.agreedUnitPrice;
  const target = targetLevel ?? 'box';
  const source = line.packLevel ?? 'box';
  if (source === target) return line.agreedUnitPrice;
  return round2((line.agreedUnitPrice * tabletsPerUnit(item.pack, target)) / tabletsPerUnit(item.pack, source));
}
