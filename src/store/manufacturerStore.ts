// Manufacturer / company master store ("بيانات الشركات الصانعة"). It owns only the company rows
// and the running MN code; the link to stock is one-way (Item.manufacturerNo stores the code as text),
// so renaming or re-describing a company never rewrites the item master.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Manufacturer } from '../types/manufacturer';
import { seedManufacturers } from '../utils/seedData';
import { formatManufacturerCode, nextManufacturerCode } from '../utils/manufacturers';

export interface ManufacturerInput {
  // Optional: the form prefills nextManufacturerCode(), but callers may supply a canonical code.
  manufacturerCode?: string;
  nameAr: string;
  nameEn: string;
  details?: string;
  isActive?: boolean;
}

interface ManufacturerState {
  manufacturers: Manufacturer[];
  // Preview of the code the next company will get ("اخر رقم" + 1). addManufacturer assigns it.
  nextManufacturerCode: () => string;
  addManufacturer: (input: ManufacturerInput) => Manufacturer;
  updateManufacturer: (id: string, input: Partial<Omit<ManufacturerInput, 'manufacturerCode'>>) => void;
  removeManufacturer: (id: string) => void;
}

// Persisted rows from before the rename still carry a numeric companyNo. Convert it to an MN code
// and keep the number as a legacy alias so old item keys keep resolving offline.
type StoredManufacturer = Partial<Manufacturer> & { companyNo?: number };

function normaliseManufacturer(row: StoredManufacturer, fallbackCode: string): Manufacturer {
  const legacyNumber = Number(row.companyNo);
  const hasLegacyNumber = Number.isInteger(legacyNumber) && legacyNumber > 0;
  const source = row.manufacturerCode ?? (hasLegacyNumber ? String(legacyNumber) : fallbackCode);
  const legacyCodes = [...(row.legacyCodes ?? [])];
  if (hasLegacyNumber) {
    const oldKey = String(legacyNumber);
    if (!legacyCodes.some((code) => code.trim() === oldKey)) legacyCodes.push(oldKey);
  }
  const { companyNo: _ignored, ...rest } = row;
  return {
    ...rest,
    nameAr: row.nameAr ?? '',
    nameEn: row.nameEn ?? '',
    manufacturerCode: formatManufacturerCode(source),
    legacyCodes,
  } as Manufacturer;
}

export const useManufacturerStore = create<ManufacturerState>()(
  persist(
    (set, get) => ({
      manufacturers: seedManufacturers,

      nextManufacturerCode: () => nextManufacturerCode(get().manufacturers),

      addManufacturer: (input) => {
        const company: Manufacturer = {
          ...input,
          id: `mfr-${Date.now()}`,
          manufacturerCode: formatManufacturerCode(
            input.manufacturerCode ?? nextManufacturerCode(get().manufacturers)
          ),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({ manufacturers: [...s.manufacturers, company] }));
        return company;
      },

      updateManufacturer: (id, input) => {
        set((s) => ({
          // manufacturerCode is deliberately not patchable: it is the key item rows store.
          manufacturers: s.manufacturers.map((m) =>
            m.id === id
              ? { ...m, ...input, manufacturerCode: m.manufacturerCode, updatedAt: new Date().toISOString() }
              : m
          ),
        }));
      },

      removeManufacturer: (id) => {
        set((s) => ({ manufacturers: s.manufacturers.filter((m) => m.id !== id) }));
      },
    }),
    {
      name: 'pharmacy-manufacturers',
      // Same merge philosophy as the unit store: keep the persisted master, append NEW seed rows,
      // and upgrade a numeric companyNo saved before the code migration into a code + alias.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ManufacturerState>;
        const stored = (Array.isArray(p.manufacturers) ? p.manufacturers : current.manufacturers) as StoredManufacturer[];
        const normalised: Manufacturer[] = [];
        const usedCodes = new Set<string>();

        stored.forEach((row, index) => {
          let next = normaliseManufacturer(row, `MN${String(index + 1).padStart(3, '0')}`);
          while (usedCodes.has(next.manufacturerCode.toLowerCase())) {
            next = { ...next, manufacturerCode: nextManufacturerCode(normalised) };
          }
          usedCodes.add(next.manufacturerCode.toLowerCase());
          normalised.push(next);
        });

        const ids = new Set(normalised.map((m) => m.id));
        const codes = new Set(normalised.map((m) => m.manufacturerCode.toLowerCase()));
        return {
          ...current,
          ...p,
          manufacturers: [
            ...normalised,
            ...current.manufacturers.filter(
              (m) => !ids.has(m.id) && !codes.has(m.manufacturerCode.toLowerCase())
            ),
          ],
        };
      },
    }
  )
);
