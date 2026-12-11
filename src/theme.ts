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

const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
const BORDER = '#dfe4ec';
const TEXT_SECONDARY = '#5a6472';

// Accent themes: the enterprise blue (Ocean) plus four alternatives. Only the primary
// colour and the page-background tint change per accent; every other semantic role
// (success/warning/error/info/secondary, text, divider) is shared, so switching accent
// cannot break the contrast-tested semantics. Each accent's light main keeps white text
// >= 5:1 and >= 4.6:1 on its light background; dark mains are the light main mixed toward
// white and clear >= 5.8:1 on the dark background (verified numerically, then in-browser).
export type AccentId = 'ocean' | 'emerald' | 'royal' | 'sunset' | 'ruby';

interface AccentDef {
  label: string;
  swatch: string;
  lightBg: string;
  darkBg: string;
  primary: { main: string; light: string; dark: string; contrastText: string };
  darkPrimary: { main: string; light: string; dark: string; contrastText: string };
}

export const ACCENTS: Record<AccentId, AccentDef> = {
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

export const ACCENT_IDS = Object.keys(ACCENTS) as AccentId[];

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

function buildTheme(mode: ThemeMode, accentId: AccentId = 'ocean') {
  const accent = ACCENTS[accentId] ?? ACCENTS.ocean;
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
          secondary: { main: '#d99757', light: '#e8b98a', dark: '#8a4f13' },
          info: { main: '#4db8dd', dark: '#026994' },
          background: { default: accent.darkBg, paper: '#171e27' },
          error: { main: '#e5534b', dark: '#b3261e' },
          warning: { main: '#d99757', dark: '#7d5714' },
          success: { main: '#3fa97c', dark: '#1f5e40' },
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
            color: theme.palette.text.secondary,
            backgroundColor: theme.palette.background.default,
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

export const theme = buildTheme('light', 'ocean');

export type ThemeDirection = 'ltr' | 'rtl';

// The base design tokens above are direction-neutral. Only a handful of rules are physical, so the
// RTL theme is built by layering those few overrides on top instead of duplicating the whole theme.
// MUI reads `direction` to mirror component internals (menus, dialog actions, steppers, spacing).
export function createAppTheme(direction: ThemeDirection = 'ltr', mode: ThemeMode = 'light', accent: AccentId = 'ocean') {
  return createTheme(buildTheme(mode, accent), {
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
