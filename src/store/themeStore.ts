import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AccentId, ThemeMode } from '../theme';

// Device-local light/dark preference (not tenant data): persisted on this machine only and
// seeded from the OS preference on first run. The MUI theme and the [data-theme] CSS
// variables both follow this store (see I18nProvider).
function initialMode(): ThemeMode {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

interface ThemeState {
  mode: ThemeMode;
  accent: AccentId;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      mode: initialMode(),
      accent: 'ocean',
      setMode: (mode) => set({ mode }),
      setAccent: (accent) => set({ accent }),
      toggle: () => set((s) => ({ mode: s.mode === 'dark' ? 'light' : 'dark' })),
    }),
    { name: 'pharmacy-theme-mode' },
  ),
);
