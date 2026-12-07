import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_HARDWARE_SETTINGS, type HardwareSettings } from '../types/hardware';

interface HardwareState {
  hardware: HardwareSettings;
  update: (patch: Partial<HardwareSettings>) => void;
  reset: () => void;
}

// Terminal-scoped configuration (payment terminal + cash drawer). Stored beside the other
// per-device settings so an offline till keeps its hardware choices; the local dotnet-pos service
// reads them when it drives the devices.
export const useHardwareStore = create<HardwareState>()(
  persist(
    (set) => ({
      hardware: DEFAULT_HARDWARE_SETTINGS,
      update: (patch) => set((s) => ({ hardware: { ...s.hardware, ...patch } })),
      reset: () => set({ hardware: DEFAULT_HARDWARE_SETTINGS }),
    }),
    {
      name: 'pharmacy-hardware',
      // A session persisted before a field existed keeps its whole old object on read; spread the
      // persisted values over the current defaults so new fields backfill instead of staying
      // undefined forever (same pattern as settingsStore).
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as { hardware?: Partial<HardwareSettings> };
        return { ...current, hardware: { ...current.hardware, ...(p.hardware ?? {}) } };
      },
    },
  ),
);
