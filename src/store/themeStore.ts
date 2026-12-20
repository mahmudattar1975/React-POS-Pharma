import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AccentId, ThemePreference } from '../theme';

// Device-local light/dark preference (not tenant data): persisted on this machine only and
// seeded from the OS preference on first run. The MUI theme and the [data-theme] CSS
// variables both follow this store (see I18nProvider).
function initialMode(): ThemePreference {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

interface ThemeState {
  mode: ThemePreference;
  accent: AccentId;
  customColor: string;
  setMode: (mode: ThemePreference) => void;
  setAccent: (accent: AccentId) => void;
  setCustomColor: (hex: string) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      mode: initialMode(),
      accent: 'rateel',
      customColor: '#7c3aed',
      setMode: (mode) => set({ mode }),
      setAccent: (accent) => set({ accent }),
      setCustomColor: (customColor) => set({ customColor }),
      toggle: () => set((s) => ({ mode: s.mode === 'dark' ? 'light' : 'dark' })),
    }),
    { name: 'pharmacy-theme-mode' },
  ),
);
