// Manufacturer / company master store ("بيانات الشركات الصانعة"). It owns only the company rows
// and the running MN code; the link to stock is one-way (Item.manufacturerNo stores the code as text),
// so renaming or re-describing a company never rewrites the item master.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Manufacturer } from '../types/manufacturer';
import { seedManufacturers } from '../utils/seedData';
import { formatCompanyNo, nextCompanyNo } from '../utils/manufacturers';

export interface ManufacturerInput {
  // Optional: the form prefills nextCompanyNo(), but callers may supply a canonical code.
  companyNo?: string;
  nameAr: string;
  nameEn: string;
  details?: string;
  isActive?: boolean;
}

interface ManufacturerState {
  manufacturers: Manufacturer[];
  // Adopt the SQL master list after a successful boot sync; an empty list keeps the offline fallback.
  replaceManufacturers: (manufacturers: Manufacturer[]) => void;
  // Preview of the code the next company will get ("اخر رقم" + 1). addManufacturer assigns it.
  nextCompanyNo: () => string;
  addManufacturer: (input: ManufacturerInput) => Manufacturer;
  updateManufacturer: (id: string, input: Partial<Omit<ManufacturerInput, 'companyNo'>>) => void;
  removeManufacturer: (id: string) => void;
}

// Persisted rows from before the rename still carry a numeric companyNo. Convert it to an MN code
// and keep the number as a legacy alias so old item keys keep resolving offline.
type StoredManufacturer = Omit<Partial<Manufacturer>, 'companyNo'> & { companyNo?: number | string };

function normaliseManufacturer(row: StoredManufacturer, fallbackCode: string): Manufacturer {
  const legacyNumber = Number(row.companyNo);
  const hasLegacyNumber = typeof row.companyNo === 'number' && Number.isInteger(legacyNumber) && legacyNumber > 0;
  const source =
    typeof row.companyNo === 'string' && row.companyNo.trim() !== ''
      ? row.companyNo
      : hasLegacyNumber
        ? String(legacyNumber)
        : fallbackCode;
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
    companyNo: formatCompanyNo(source),
    legacyCodes,
  } as Manufacturer;
}

export const useManufacturerStore = create<ManufacturerState>()(
  persist(
    (set, get) => ({
      manufacturers: seedManufacturers,

      replaceManufacturers: (manufacturers) => {
        // An empty SQL master must not wipe the offline fallback.
        if (manufacturers.length === 0) return;
        set({ manufacturers });
      },

      nextCompanyNo: () => nextCompanyNo(get().manufacturers),

      addManufacturer: (input) => {
        const company: Manufacturer = {
          ...input,
          id: `mfr-${Date.now()}`,
          companyNo: formatCompanyNo(
            input.companyNo ?? nextCompanyNo(get().manufacturers)
          ),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({ manufacturers: [...s.manufacturers, company] }));
        return company;
      },

      updateManufacturer: (id, input) => {
        set((s) => ({
          // companyNo is deliberately not patchable: it is the key item rows store.
          manufacturers: s.manufacturers.map((m) =>
            m.id === id
              ? { ...m, ...input, companyNo: m.companyNo, updatedAt: new Date().toISOString() }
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
          while (usedCodes.has(next.companyNo.toLowerCase())) {
            next = { ...next, companyNo: nextCompanyNo(normalised) };
          }
          usedCodes.add(next.companyNo.toLowerCase());
          normalised.push(next);
        });

        const ids = new Set(normalised.map((m) => m.id));
        const codes = new Set(normalised.map((m) => m.companyNo.toLowerCase()));
        return {
          ...current,
          ...p,
          manufacturers: [
            ...normalised,
            ...current.manufacturers.filter(
              (m) => !ids.has(m.id) && !codes.has(m.companyNo.toLowerCase())
            ),
          ],
        };
      },
    }
  )
);
