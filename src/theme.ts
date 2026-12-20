import { createTheme, alpha } from '@mui/material/styles';

// A designed system, not MUI's bare defaults: a cool neutral background instead of pure white/gray,
// soft shadows instead of flat borders on cards, a tighter type scale for headings, and consistent
// motion on every interactive element (buttons, nav links, table rows, stat cards) so the app feels
// responsive to the cursor rather than static.
//
// Light and dark share the same structure and semantic colour roles (the ERP design-token
// contract in src/styles/theme.css). Light values are the original designed palette, kept
// verbatim; dark values are tuned so text and contained buttons keep >= 4.5:1 contrast.

export type ThemeMode = 'light' | 'dark';

/** User preference: an explicit mode, or 'auto' following the OS colour scheme live. */
export type ThemePreference = ThemeMode | 'auto';

const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
const BORDER = '#dfe4ec';
const TEXT_SECONDARY = '#5a6472';

// Accent themes: the enterprise blue (Ocean) plus four alternatives. Only the primary
// colour and the page-background tint change per accent; every other semantic role
// (success/warning/error/info/secondary, text, divider) is shared, so switching accent
// cannot break the contrast-tested semantics. Each accent's light main keeps white text
// >= 5:1 and >= 4.6:1 on its light background; dark mains are the light main mixed toward
// white and clear >= 5.8:1 on the dark background (verified numerically, then in-browser).
export type PresetAccentId = 'rateel' | 'ocean' | 'emerald' | 'royal' | 'sunset' | 'ruby';

/** Presets plus the user-derived custom accent (see deriveAccent). */
export type AccentId = PresetAccentId | 'custom';

export interface AccentDef {
  label: string;
  swatch: string;
  lightBg: string;
  darkBg: string;
  primary: { main: string; light: string; dark: string; contrastText: string };
  darkPrimary: { main: string; light: string; dark: string; contrastText: string };
}

export const ACCENTS: Record<PresetAccentId, AccentDef> = {
  // Rateel Al Dawa brand blue #07518A (brand green #83C341 is decorative only - at ~2:1 on white
  // it cannot carry text or controls, so it lives in the branding surfaces, not the palette).
  rateel: {
    label: 'Rateel Blue', swatch: '#07518A', lightBg: '#eef4f9', darkBg: '#0b1620',
    primary: { main: '#07518A', light: '#5e8eb3', dark: '#053961', contrastText: '#ffffff' },
    darkPrimary: { main: '#83a8c4', light: '#b5cbdc', dark: '#07518A', contrastText: '#ffffff' },
  },
  ocean: {
    label: 'Ocean Blue', swatch: '#1565c0', lightBg: '#f2f5fa', darkBg: '#0f141b',
    primary: { main: '#1565c0', light: '#3d84d6', dark: '#0d3f7a', contrastText: '#ffffff' },
    darkPrimary: { main: '#4a90d9', light: '#8abcec', dark: '#1565c0', contrastText: '#ffffff' },
  },
  emerald: {
    label: 'Emerald', swatch: '#0f766e', lightBg: '#f0f7f3', darkBg: '#0d1512',
    primary: { main: '#0f766e', light: '#3a8f88', dark: '#115e59', contrastText: '#ffffff' },
    darkPrimary: { main: '#6aaaa5', light: '#93c1be', dark: '#0f766e', contrastText: '#ffffff' },
  },
  royal: {
    label: 'Royal Violet', swatch: '#6d28d9', lightBg: '#f4f3fa', darkBg: '#12101c',
    primary: { main: '#6d28d9', light: '#874fe0', dark: '#5b21b6', contrastText: '#ffffff' },
    darkPrimary: { main: '#a47ae7', light: '#bd9eee', dark: '#6d28d9', contrastText: '#ffffff' },
  },
  sunset: {
    label: 'Sunset Amber', swatch: '#b45309', lightBg: '#fbf5ee', darkBg: '#171310',
    primary: { main: '#b45309', light: '#c27235', dark: '#92400e', contrastText: '#ffffff' },
    darkPrimary: { main: '#d19466', light: '#ddb290', dark: '#b45309', contrastText: '#ffffff' },
  },
  ruby: {
    label: 'Ruby Rose', swatch: '#be185d', lightBg: '#faf2f6', darkBg: '#170f14',
    primary: { main: '#be185d', light: '#ca417a', dark: '#9d174d', contrastText: '#ffffff' },
    darkPrimary: { main: '#d7709b', light: '#e297b6', dark: '#be185d', contrastText: '#ffffff' },
  },
};

export const ACCENT_IDS = Object.keys(ACCENTS) as PresetAccentId[];

// --- Intelligent accents: derive a full, contrast-checked palette from one seed colour.
// Inspired by Material 3 dynamic colour (a seed generates tonal roles), simplified to HSL
// tonal steps with a hard accessibility guarantee: whatever seed the user picks — even
// pure yellow or near-white — the derived light main is darkened until white text on it
// and it on the light background both clear 4.6:1, and the dark main is lightened until
// it clears 4.8:1 on the dark background. Covered by src/theme.test.ts.

function parseHex(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** WCAG relative luminance of a #rrggbb colour. */
export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl({ r, g, b }: { r: number; g: number; b: number }): { h: number; s: number; l: number } {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360 / 360;
  const f = (n: number) => {
    const k = (n + hn * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return toHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

function mixTowardWhite(hex: string, amount: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const m = (c: number) => c + (255 - c) * amount;
  return toHex(m(rgb.r), m(rgb.g), m(rgb.b));
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Build a complete AccentDef from any seed colour, contrast-checked in both modes. */
export function deriveAccent(seedHex: string): AccentDef {
  const rgb = parseHex(seedHex) ?? parseHex('#1565c0')!;
  const parsed = rgbToHsl(rgb);
  const h = parsed.h;
  // Near-grey seeds carry no hue identity; give them the seed's hue at a usable saturation.
  const s = parsed.s < 0.15 ? 0.4 : parsed.s;
  const lightBg = hslToHex(h, clamp(s * 0.35, 0.12, 0.35), 0.96);
  const darkBg = hslToHex(h, clamp(s * 0.3, 0.1, 0.3), 0.07);

  let l = parsed.l;
  let main = hslToHex(h, s, l);
  while (l > 0.1 && (contrastRatio('#ffffff', main) < 4.6 || contrastRatio(main, lightBg) < 4.6)) {
    l -= 0.02;
    main = hslToHex(h, s, l);
  }

  let dl = l;
  let darkMain = hslToHex(h, s, dl);
  while (dl < 0.8 && contrastRatio(darkMain, darkBg) < 4.8) {
    dl += 0.02;
    darkMain = hslToHex(h, s, dl);
  }

  return {
    label: 'Custom colour',
    swatch: main,
    lightBg,
    darkBg,
    primary: {
      main,
      light: hslToHex(h, s, clamp(l + 0.14, 0, 0.68)),
      dark: hslToHex(h, s, clamp(l - 0.11, 0.08, 1)),
      contrastText: '#ffffff',
    },
    darkPrimary: {
      main: darkMain,
      light: mixTowardWhite(main, 0.55),
      dark: main,
      contrastText: '#ffffff',
    },
  };
}

/** Resolve the active accent id (+ custom seed) to a concrete definition. */
export function resolveAccent(id: AccentId, customSeed?: string): AccentDef {
  if (id === 'custom') return deriveAccent(customSeed ?? '#7c3aed');
  return ACCENTS[id] ?? ACCENTS.rateel;
}

// Contained-button backgrounds per non-primary semantic colour in dark mode (the
// light-palette mains, darkened on hover). The primary entry is accent-dependent and is
// built inside buildTheme. White text on these keeps >= 4.5:1.
const DARK_CONTAINED_STATIC: Record<string, { bg: string; hover: string }> = {
  secondary: { bg: '#8a4f13', hover: '#6b3b0e' },
  success: { bg: '#1f5e40', hover: '#174a32' },
  warning: { bg: '#7d5714', hover: '#6b3b0e' },
  error: { bg: '#b3261e', hover: '#8f1d18' },
  info: { bg: '#026994', hover: '#01526f' },
};

function buildTheme(mode: ThemeMode, accentDef: AccentDef = ACCENTS.rateel) {
  const accent = accentDef;
  const darkContainedMap: Record<string, { bg: string; hover: string }> = {
    ...DARK_CONTAINED_STATIC,
    primary: { bg: accent.primary.main, hover: accent.primary.dark },
  };
  // Dark semantic mains are lightened for text-on-dark contrast; contained buttons in dark
  // mode use the light mains as backgrounds instead (see MuiButton overrides below) so white
  // button text keeps its contrast too.
  const palette =
    mode === 'dark'
      ? {
          primary: accent.darkPrimary,
          // contrastText must be declared here: MUI derives it from the (lightened) dark
          // main and would pick black text, but the contained override below paints the
          // dark light-palette main as the background — white text is correct on that.
          secondary: { main: '#d99757', light: '#e8b98a', dark: '#8a4f13', contrastText: '#ffffff' },
          info: { main: '#4db8dd', dark: '#026994', contrastText: '#ffffff' },
          background: { default: accent.darkBg, paper: '#171e27' },
          error: { main: '#e5534b', dark: '#b3261e', contrastText: '#ffffff' },
          warning: { main: '#d99757', dark: '#7d5714', contrastText: '#ffffff' },
          success: { main: '#3fa97c', dark: '#1f5e40', contrastText: '#ffffff' },
          divider: '#2b3644',
          text: { primary: '#e8edf4', secondary: '#a7b6c8' },
        }
      : {
          primary: accent.primary,
          secondary: { main: '#8a4f13', light: '#d99757', dark: '#6b3b0e' },
          info: { main: '#026994' },
          background: { default: accent.lightBg, paper: '#ffffff' },
          error: { main: '#b3261e' },
          // Darkened from the earlier tints so tab labels keep >= 4.5:1 contrast on both the page
          // background and the selected-tab tint (verified with the axe audit on every hub).
          warning: { main: '#7d5714' },
          success: { main: '#1f5e40' },
          divider: BORDER,
          text: { primary: '#1c2430', secondary: TEXT_SECONDARY },
        };

  return createTheme({
    palette: {
      mode,
      ...palette,
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily: '"Roboto", "Segoe UI", sans-serif',
      h4: { fontWeight: 700, letterSpacing: -0.5 },
      h5: { fontWeight: 700, letterSpacing: -0.3 },
      h6: { fontWeight: 700 },
      subtitle1: { fontWeight: 600 },
      subtitle2: { fontWeight: 600 },
      button: { fontWeight: 600, textTransform: 'none' },
    },
    transitions: {
      duration: { shortest: 120, shorter: 160, short: 200, standard: 240 },
    },
    components: {
      MuiTypography: {
        defaultProps: {
          // Keep the designed type scale while making the document outline meaningful:
          // page titles are h2, section titles h3, and subtitles are plain paragraphs.
          variantMapping: {
            h1: 'h1',
            h2: 'h2',
            h3: 'h3',
            h4: 'h2',
            h5: 'h2',
            h6: 'h3',
            subtitle1: 'p',
            subtitle2: 'p',
            body1: 'p',
            body2: 'p',
            inherit: 'p',
          },
        },
      },
      MuiCssBaseline: {
        // CssBaseline's styleOverrides callback receives the theme object directly.
        styleOverrides: (theme) => ({ body: { backgroundColor: theme.palette.background.default } }),
      },
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: 'none' },
          outlined: ({ theme }) => ({ borderColor: theme.palette.divider, boxShadow: '0 1px 2px rgba(20, 18, 10, 0.04)' }),
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          // MUI v9 has no per-colour contained slots; the dark contained backgrounds are
          // applied from ownerState (variant+colour) instead. Light mode returns {} extra.
          root: ({ theme, ownerState }) => {
            const darkContained =
              theme.palette.mode === 'dark' && ownerState.variant === 'contained'
                ? darkContainedMap[String(ownerState.color ?? 'primary')]
                : undefined;
            return {
              borderRadius: 10,
              paddingInline: 16,
              transition: `transform ${EASE} 150ms, box-shadow ${EASE} 150ms, background-color ${EASE} 150ms`,
              ...(darkContained ? { backgroundColor: darkContained.bg } : {}),
              '&:hover': {
                transform: 'translateY(-1px)',
                ...(darkContained ? { backgroundColor: darkContained.hover } : {}),
              },
              '&:active': { transform: 'translateY(0)' },
            };
          },
          contained: {
            boxShadow: '0 1px 2px rgba(0,0,0,0.10)',
            '&:hover': { boxShadow: '0 4px 10px rgba(0,0,0,0.14)' },
          },
          outlined: {
            '&:hover': { boxShadow: '0 2px 6px rgba(0,0,0,0.08)' },
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            transition: `transform ${EASE} 150ms, background-color ${EASE} 150ms`,
            '&:hover': { transform: 'scale(1.08)' },
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: ({ theme }) => ({
            borderRadius: 10,
            backgroundColor: theme.palette.background.paper,
            transition: `box-shadow ${EASE} 150ms`,
          }),
        },
      },
      MuiFormHelperText: {
        styleOverrides: {
          // Disabled fields still carry useful business hints (chargeable units, free goods).
          // MUI's default disabled grey fails 4.5:1, so keep those hints readable.
          root: ({ theme }) => ({ '&.Mui-disabled': { color: theme.palette.text.secondary } }),
        },
      },
      MuiTableCell: {
        styleOverrides: {
          head: ({ theme }) => ({
            fontWeight: 700,
            fontSize: 12,
            textTransform: 'uppercase',
            letterSpacing: '0.4px',
            // Solid primary header (same treatment as the POS sale table) so data-table
            // headers stay clearly visible on every page; primary carries the active
            // accent + mode, and contrastText is its paired readable text colour.
            color: theme.palette.primary.contrastText,
            backgroundColor: theme.palette.primary.main,
          }),
          root: ({ theme }) => ({ borderBottom: `1px solid ${theme.palette.divider}` }),
        },
      },
      MuiTableRow: {
        styleOverrides: {
          root: {
            transition: `background-color ${EASE} 120ms`,
            '&:last-child td': { borderBottom: 0 },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 600, borderRadius: 8 },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: { borderRadius: 12 },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: { borderRadius: 8 },
        },
      },
      MuiAlert: {
        styleOverrides: {
          root: { borderRadius: 10 },
        },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: ({ theme }) => ({
            transition: `background-color ${EASE} 150ms, color ${EASE} 150ms, padding-inline-start ${EASE} 150ms`,
            '&:hover': { paddingInlineStart: 14, backgroundColor: alpha(theme.palette.primary.main, 0.06) },
            '&.Mui-selected': {
              backgroundColor: alpha(theme.palette.primary.main, 0.1),
              // primary.main (#4a90d9) on the dark selected tint lands just under 4.5:1;
              // primary.light clears it comfortably while keeping the same hue.
              color: theme.palette.mode === 'dark' ? theme.palette.primary.light : theme.palette.primary.main,
              fontWeight: 600,
              '&:hover': { backgroundColor: alpha(theme.palette.primary.main, 0.14) },
            },
          }),
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: 16 },
        },
      },
      MuiLink: {
        styleOverrides: {
          root: {
            transition: `color ${EASE} 150ms`,
          },
        },
      },
    },
  });
}

export const theme = buildTheme('light', ACCENTS.rateel);

export type ThemeDirection = 'ltr' | 'rtl';

// The base design tokens above are direction-neutral. Only a handful of rules are physical, so the
// RTL theme is built by layering those few overrides on top instead of duplicating the whole theme.
// MUI reads `direction` to mirror component internals (menus, dialog actions, steppers, spacing).
export function createAppTheme(direction: ThemeDirection = 'ltr', mode: ThemeMode = 'light', accentDef: AccentDef = ACCENTS.rateel) {
  return createTheme(buildTheme(mode, accentDef), {
    direction,
    typography: {
      // Roboto has no Arabic glyphs; Windows/macOS/Linux fallbacks cover Arabic without shipping
      // another font file, and the Latin text keeps the designed Roboto face.
      fontFamily: direction === 'rtl'
        ? '"Roboto", "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif'
        : '"Roboto", "Segoe UI", sans-serif',
    },
  });
}
