// Offline copy of dbo.ScientificMaterials. SQL is authoritative and App.tsx replaces the list
// after a successful boot sync. There is no seed fallback: an empty SQL master is truthful,
// and a failed sync simply keeps the last persisted list.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ScientificMaterial } from '../types/scientificMaterial';

interface ScientificMaterialState {
  materials: ScientificMaterial[];
  replaceMaterials: (materials: ScientificMaterial[]) => void;
  upsertMaterial: (material: ScientificMaterial) => void;
}

export const useScientificMaterialStore = create<ScientificMaterialState>()(
  persist(
    (set) => ({
      materials: [],
      replaceMaterials: (materials) =>
        set({ materials: [...materials].sort((a, b) => a.materialId - b.materialId) }),
      upsertMaterial: (material) => set((s) => ({
        materials: [
          ...s.materials.filter((entry) => entry.materialId !== material.materialId),
          material,
        ].sort((a, b) => a.materialId - b.materialId),
      })),
    }),
    { name: 'pharmacy-scientific-materials' },
  ),
);
