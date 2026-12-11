# Pharmacy ERP — Style Suite (Design System Guide)

Canonical visual standard for the Pharmacy-App ERP. Implemented incrementally on top of the
existing MUI v9 theme (`src/theme.ts`) — components were extended, not replaced, and no
business logic, APIs or stores changed.

## 1. Token layers (single source of truth)

| Layer | File | Role |
|---|---|---|
| MUI palette + component overrides | `src/theme.ts` | Light palette is the original designed palette, kept verbatim. Dark palette mirrors the same semantic roles. |
| CSS variables | `src/styles/theme.css` | `--erp-*` tokens for native elements, scrollbars, pre-hydration paint. `[data-theme='dark']` block mirrors the dark palette. |
| Interaction states | `src/styles/buttons.css` | Shared `:focus-visible` ring, disabled cursor. |
| Native forms | `src/styles/forms.css` | Raw `input/select/textarea` follow the same tokens (MUI fields are themed in `theme.ts`). |
| Page layout | `src/styles/layout.css` | Body background token (paints before React mounts), slim scrollbars. |
| Mode store | `src/store/themeStore.ts` | Persisted light/dark (`pharmacy-theme-mode`), seeded from OS preference. Wired in `I18nProvider` (MUI mode + `data-theme`) and painted early in `main.tsx`. |

Semantic colours (light mains, all ≥4.5:1 on page background and selected tints):
primary `#1565c0`, success `#1f5e40`, warning `#7d5714`, error `#b3261e`, info `#026994`,
secondary `#8a4f13`. Dark text mains are lightened (`#4a90d9`, `#3fa97c`, `#d99757`,
`#e5534b`, `#4db8dd`, `#d99757`); dark **contained** buttons keep the light mains as
backgrounds via MUI-v9 `ownerState` overrides in `theme.ts`, so white button text passes too.

### Accent themes (user-selectable)

Five accents × light/dark, chosen from the palette button in the sidebar header
(`ThemePicker`, lazy-loaded). Only `primary` and the page-background tint change per
accent (`ACCENTS` in `theme.ts`, mirrored as `[data-accent]` CSS variables); all other
semantic roles stay shared. Persisted with the mode in `pharmacy-theme-mode`
(`{ state: { mode, accent } }`), painted before first render in `main.tsx`.

| Accent | Light main | Dark main | Light bg | Dark bg |
|---|---|---|---|---|
| Ocean Blue (default) | `#1565c0` | `#4a90d9` | `#f2f5fa` | `#0f141b` |
| Emerald | `#0f766e` | `#6aaaa5` | `#f0f7f3` | `#0d1512` |
| Royal Violet | `#6d28d9` | `#a47ae7` | `#f4f3fa` | `#12101c` |
| Sunset Amber | `#b45309` | `#d19466` | `#fbf5ee` | `#171310` |
| Ruby Rose | `#be185d` | `#d7709b` | `#faf2f6` | `#170f14` |

Every accent was contrast-verified in both modes (white-on-main ≥5.0:1, dark mains
≥5.8:1 on their backgrounds, sampled in-browser on headings/tabs/buttons/body).
To add an accent: extend `AccentId` + `ACCENTS`, mirror the CSS variables, add the
`main.tsx` early-paint allow-list entry and translations, then re-run the contrast check.

## 2. Button semantics (use these, don't invent colours)

| Intent | MUI props | Notes |
|---|---|---|
| Primary / Save | `variant="contained"` (primary) | Default elevation-off, radius 10, hover lift. |
| Success / Add / Confirm | `variant="contained" color="success"` | Create/add actions. |
| Warning / Edit / caution | `variant="contained"/"outlined" color="warning"` | Edit and destructive-adjacent (e.g. write-off) actions. |
| Danger / Delete | `variant="contained"/"outlined" color="error"` | |
| Secondary / Cancel | `variant="outlined" color="secondary"` or inherited `color="inherit"` for quiet exits (sign-out) | |
| Info / Print / Export | `variant="outlined" color="info"` (or plain `outlined` for neutral print/export) | |
| Navigation to a sub-screen | `variant="outlined"` | |

All buttons share: no text transform, weight 600, focus-visible ring, disabled cursor,
hover translateY(-1px) / active settle, contained hover shadow.

## 3. Shared components & patterns

- **`PageHeader`** (`src/components/common/PageHeader.tsx`) — page title block: 36px tinted
  icon tile (`alpha(iconColor, 0.08)`), `h5` title, caption subtitle, trailing actions,
  wraps on narrow screens. Icon colour is authored for light; dark mode lightens it 45%
  toward white automatically.
- **Hub tabs** — `useColoredTabStyles()` (`tabStyles.ts`): one identity colour per tab for
  label, icon, tint and indicator. Dark mode lightens 45% toward white (worst case indigo
  `#283593` still ≥4.5:1). Always use the hook, never the raw hex in `sx`.
- **Sidebar nav** — identity icon colours per module, lightened in dark via the same
  `lightenTowardWhite(0.45)` rule (`AppLayout.tsx`).
- **Tables** — `MuiTableCell` head: 12px uppercase 700 secondary on page background;
  body rows divider-separated with hover transition (`theme.ts`).
- **Cards/Paper** — radius 12 (`shape`), outlined soft shadow; menus 12, menu items 8,
  dialogs 16, alerts/chips tight radii (see overrides in `theme.ts`).
- **Alerts** — severity colours only (`success/info/warning/error`); never custom hex.
- **Forms** — MUI `TextField/Select` inherit radius-10 paper inputs; disabled helper text
  keeps secondary colour for readability (override in `theme.ts`).

## 4. Adoption status

Adopted `PageHeader`: Inventory hub, Purchasing hub, Cost Centers hub, Delivery Orders,
Stock Transfers, Offers & Promotions, Prescriptions, Controlled Drug Register, Reports,
Wasfaty Claims, Incentive Items, Incentive Report.

Documented exceptions (intentional, do not "fix" blindly):
- **POS / Sales hub** — no page title by design (cashier hot path; tabs only).
- **Settings / ZATCA setup** — title-only headers with `mb: 2` spacing into long forms.
- **Dashboard** — header lives beside print-area/print-controls ids and a dynamic
  store/period subtitle; print CSS depends on current structure.
- **Central Branch Report** — section header (`subtitle1`) inside Reports, not a page title.
- **Branch Shortage / HQ Replenishment** — explicit `component="h1"` page titles.

## 5. Accessibility gates

- Every semantic text colour ≥ 4.5:1 on page background **and** on its selected-tab tint,
  in both modes. Verify by sampling computed styles (headings, tabs, contained buttons,
  body text) — the limiting cases found so far: indigo tab `#283593` (dark, fixed by the
  45% lighten) and selected sidebar item (dark `primary.main` was 4.41 → uses
  `primary.light` in dark).
- Icon-only buttons need `aria-label`; table action columns need a visible `Actions` head.
- Heading outline: `variantMapping` in `theme.ts` maps `h4/h5 → h2`, `h6 → h3`,
  subtitles → `p`. One page title per screen.

## 6. Adding a new page (checklist)

1. Wrap in `Box sx={{ p: 3 }}`, start with `PageHeader` (icon + identity colour from the
   sidebar/tab palette, title, subtitle, actions as children).
2. Buttons per §2 semantics; no one-off hex colours — if a colour is needed, add it to the
   palette/tokens first, then check contrast in both modes.
3. Hub tab? Register the colour in the hub's `TABS` and use `useColoredTabStyles()`.
4. Run `npm run build`, `npm run lint`, `npx vitest run src`, and eyeball light + dark
   (sidebar toggle) at `/`, `/inventory`, `/delivery-orders`, `/settings`.

## 7. Intelligent theming (v2)

Two adaptive behaviours on top of the preset accents, both in the sidebar appearance
picker (`ThemePicker`):

- **Auto mode** — preference `'auto'` follows the OS `prefers-color-scheme` live
  (`matchMedia` listener in `I18nProvider`); flipping the Windows theme flips the ERP
  with no reload. Explicit Light/Dark remain available. Persisted mode may be
  `light | dark | auto`; `main.tsx` resolves `auto` before first paint.
- **Custom colour** — one seed colour generates a complete accent (`deriveAccent` in
  `theme.ts`, modelled on Material 3 dynamic colour's seed → tonal-roles idea, simplified
  to HSL tonal steps): hue/saturation drive the background tints, and lightness is
  adjusted until the contrast guarantees hold in **both** modes (light main: white text
  and main-on-background ≥ 4.6:1; dark main ≥ 4.8:1 on the dark background). Extreme
  seeds (pure yellow, near-white, greys) are corrected automatically instead of breaking
  readability — locked in by `src/theme.test.ts`. The picker swatch shows the *effective*
  derived colour, not the raw seed. Custom tokens reach native elements via inline CSS
  variables set by the provider.

Verified by unit tests (9 seeds incl. extremes) and in-browser sampling for custom seeds
and emulated OS light/dark under Auto.

Roadmap (not yet built): time-based schedule (light by day / dark after hours),
branch-default accent from Settings for new tills, and a "harmonise" option that derives
hub identity colours from the active accent instead of the fixed per-module hues.
