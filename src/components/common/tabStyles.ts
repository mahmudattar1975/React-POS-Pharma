import { alpha } from '@mui/material/styles';
import { useTheme } from '@mui/material';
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

// Item Master tabs (ItemMasterPage level + ItemMastersPage kinds): one professional blue
// healthcare treatment shared by every tab in the workspace, per the fixed palette below.
// Pill-segmented tabs sit on a shared baseline; the active pill IS the indicator (filled blue,
// white 600 text, subtle shadow), inactive pills are pale slate, hover is the soft blue tint.
// Fixed hexes are deliberate (not theme-derived) so the workspace reads identically in every
// accent theme; contrast passes on both light and dark page backgrounds.
export const masterTabsSx = {
  borderBottom: '1px solid #CBD5E1',
  mb: 2,
  minHeight: 46,
  '& .MuiTabs-indicator': { display: 'none' },
  '& .MuiTabs-flexContainer': { gap: 0.75 },
} as const;

export const masterTabSx = {
  minHeight: 42,
  px: 2,
  borderRadius: '10px',
  border: '1px solid #CBD5E1',
  backgroundColor: '#F1F5F9',
  color: '#334155',
  fontWeight: 500,
  fontSize: 14,
  textTransform: 'none' as const,
  transition: 'background-color 0.18s ease, color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease',
  '& .MuiTab-iconWrapper': { color: 'inherit' },
  '&:hover': { backgroundColor: '#DBEAFE' },
  '&.Mui-selected': {
    backgroundColor: '#2563EB',
    color: '#FFFFFF',
    fontWeight: 600,
    borderColor: '#2563EB',
    boxShadow: '0 4px 12px rgba(37, 99, 235, 0.28)',
  },
  '&.Mui-selected:hover': { backgroundColor: '#1D4ED8' },
  '&:focus-visible': {
    outline: '3px solid rgba(37, 99, 235, 0.45)',
    outlineOffset: 2,
  },
} as const;

/**
 * Per-kind coloured pills for the Item Masters inner tabs: each master kind carries its own
 * semantic colour (categories blue, units emerald, brands violet, locations amber, materials
 * cyan). Inactive tabs are a light tint of that colour (text/border in the same hue); the
 * active tab fills with the full colour at white 600 — filled in both modes so white text keeps
 * its contrast, while the tint lightens toward white in dark mode (same rule as hub tabs).
 */
export function useMasterTabStyles() {
  const mode = useThemeStore((s) => s.mode);
  const dark = mode === 'dark';
  return {
    masterTabSxFor: (color: string) => {
      const tintBase = dark ? lightenTowardWhite(color, 0.45) : color;
      return {
        minHeight: 42,
        px: 2,
        borderRadius: '10px',
        border: `1px solid ${alpha(tintBase, 0.45)}`,
        backgroundColor: alpha(tintBase, dark ? 0.16 : 0.08),
        color: tintBase,
        fontWeight: 500,
        fontSize: 14,
        textTransform: 'none' as const,
        transition:
          'background-color 0.18s ease, color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease',
        '& .MuiTab-iconWrapper': { color: 'inherit' },
        '&:hover': { backgroundColor: alpha(tintBase, dark ? 0.24 : 0.16) },
        '&.Mui-selected': {
          backgroundColor: color,
          color: '#FFFFFF',
          fontWeight: 600,
          borderColor: color,
          boxShadow: `0 4px 12px ${alpha(color, 0.35)}`,
        },
        '&.Mui-selected:hover': { backgroundColor: alpha(color, 0.88) },
        '&:focus-visible': {
          outline: `3px solid ${alpha(color, 0.45)}`,
          outlineOffset: 2,
        },
      };
    },
  };
}

/**
 * Unified pill tabs for EVERY workspace (hubs, settings sub-tabs, HQ console): the same
 * masterTabSxFor colour logic as the Item Masters, under the generic name hubs should use.
 * See .mdfile/tab-style.md for the full style contract.
 */
export function usePillTabStyles() {
  return useMasterTabStyles();
}

// Toolbar toggle groups (Settings language, hardware policy switches...): a defined
// paper surface with a divider border instead of borderless transparent buttons, so the
// control reads as one toolbar on any background. The selected option carries the active
// accent tint with accent text (primary.light in dark mode, where primary.main on the
// tint lands just under 4.5:1 — same fix as the selected sidebar row). Unselected options
// keep secondary text on paper, which passes in both modes.
export function useToolbarToggleStyles() {
  const theme = useTheme();
  const dark = theme.palette.mode === 'dark';
  const selectedBg = alpha(theme.palette.primary.main, dark ? 0.18 : 0.12);
  return {
    groupSx: {
      bgcolor: theme.palette.background.paper,
      border: `1px solid ${theme.palette.divider}`,
      borderRadius: 1.5,
      overflow: 'hidden',
      '& .MuiToggleButton-root': { border: 'none', borderRadius: 0 },
      '& .MuiToggleButton-root + .MuiToggleButton-root': {
        borderInlineStart: `1px solid ${theme.palette.divider}`,
      },
    },
    buttonSx: {
      textTransform: 'none' as const,
      fontWeight: 500,
      color: theme.palette.text.secondary,
      px: 1.5,
      '&:hover': { bgcolor: theme.palette.action.hover, color: theme.palette.text.primary },
      '&.Mui-selected': {
        fontWeight: 700,
        color: dark ? theme.palette.primary.light : theme.palette.primary.main,
        bgcolor: selectedBg,
        '&:hover': { bgcolor: alpha(theme.palette.primary.main, dark ? 0.24 : 0.18) },
      },
    },
  };
}
