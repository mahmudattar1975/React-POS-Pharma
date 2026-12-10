import { alpha } from '@mui/material/styles';
import { useThemeStore } from '../../store/themeStore';

// One tab colour system for every workspace: the label, icon, hover/selected tint and active
// indicator all use the same semantic colour so a cashier or manager can recognise an area at a
// glance. Keep the colours reversible against the light theme background.
//
// The hub colours are authored for the light palette (each already darkened to pass 4.5:1
// there). In dark mode the same hexes would sink into the page background, so they are mixed
// toward white by a fixed amount - enough to clear 4.5:1 on the dark background and the
// selected tint while staying recognisably the same hue (the darkest hub colour, indigo
// #283593, is the limiting case and still passes at this amount).
//
// Use useColoredTabStyles() in hub components: subscribing to the theme-mode store makes the
// hub re-render on a live light/dark toggle. Reading the store imperatively inside these
// helpers would only be correct on first mount - React skips re-rendering the unchanged
// {children} element below I18nProvider when only the MUI theme object changes.

/** Mix a #rrggbb colour toward white by `amount` (0-1); non-hex colours pass through. */
export function lightenTowardWhite(color: string, amount: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color;
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  const r = mix((n >> 16) & 0xff);
  const g = mix((n >> 8) & 0xff);
  const b = mix(n & 0xff);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

const DARK_LIGHTEN_AMOUNT = 0.45;

function tabSxFor(resolved: string) {
  return {
    minHeight: 44,
    color: resolved,
    '& .MuiTab-iconWrapper': { color: resolved },
    '&:hover': { color: resolved, backgroundColor: alpha(resolved, 0.05) },
    '&.Mui-selected': {
      color: resolved,
      fontWeight: 700,
      backgroundColor: alpha(resolved, 0.09),
    },
    '&.Mui-selected:hover': { backgroundColor: alpha(resolved, 0.12) },
  };
}

function indicatorSxFor(resolved: string) {
  return {
    '& .MuiTabs-indicator': { backgroundColor: resolved },
  };
}

export function useColoredTabStyles() {
  const mode = useThemeStore((s) => s.mode);
  const resolve = (color: string) =>
    mode === 'dark' ? lightenTowardWhite(color, DARK_LIGHTEN_AMOUNT) : color;
  return {
    coloredTabSx: (color: string) => tabSxFor(resolve(color)),
    coloredTabsIndicatorSx: (color: string) => indicatorSxFor(resolve(color)),
  };
}
