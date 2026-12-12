// Offline copy of dbo.ScientificMaterials (same pattern as brands/manufacturers): SQL is
// authoritative and App.tsx replaces the list after a successful boot sync, but the seeded
// copy keeps the Masters tab and the item form's material picker usable before that sync
// lands or while the server is unreachable - never an empty list just because sync failed.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ScientificMaterial } from '../types/scientificMaterial';
import { seedScientificMaterials } from '../utils/scientificMaterialSeeds';

interface ScientificMaterialState {
  materials: ScientificMaterial[];
  replaceMaterials: (materials: ScientificMaterial[]) => void;
  upsertMaterial: (material: ScientificMaterial) => void;
}

export const useScientificMaterialStore = create<ScientificMaterialState>()(
  persist(
    (set) => ({
      materials: seedScientificMaterials,
      replaceMaterials: (materials) => {
        // An empty SQL master must not wipe the offline fallback.
        if (materials.length === 0) return;
        set({ materials: [...materials].sort((a, b) => a.materialId - b.materialId) });
      },
      upsertMaterial: (material) => set((s) => ({
        materials: [
          ...s.materials.filter((entry) => entry.materialId !== material.materialId),
          material,
        ].sort((a, b) => a.materialId - b.materialId),
      })),
    }),
    {
      name: 'pharmacy-scientific-materials',
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ScientificMaterialState>;
        const stored = Array.isArray(p.materials) ? p.materials : current.materials;
        const ids = new Set(stored.map((m) => m.materialId));
        const codes = new Set(stored.map((m) => m.materialCode.toLowerCase()));
        return {
          ...current,
          ...p,
          materials: [
            ...stored,
            ...current.materials.filter(
              (m) => !ids.has(m.materialId) && !codes.has(m.materialCode.toLowerCase()),
            ),
          ].sort((a, b) => a.materialId - b.materialId),
        };
      },
    },
  ),
);
