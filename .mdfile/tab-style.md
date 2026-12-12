# Tab Style System — Al-Shifa Pharmacy ERP

**Canonical source:** `src/components/common/tabStyles.ts` (single source of truth — never copy these values into components).
**Applies to:** every MUI `Tabs` group in the app (workspace hubs, Item Master levels, Settings sub-tabs, HQ console).

## The style: segmented pills on a shared baseline

Tabs are filled pills sitting on a `#CBD5E1` baseline. No underline indicator — the filled active pill **is** the indicator.

### Uniform blue (default)

| State | Background | Text | Border | Weight |
|---|---|---|---|---|
| Inactive | `#F1F5F9` | `#334155` | `1px solid #CBD5E1` | 500 |
| Hover | `#DBEAFE` | `#334155` | `#CBD5E1` | 500 |
| Active | `#2563EB` + soft blue shadow | `#FFFFFF` | `#2563EB` | 600 |
| Active hover | `#1D4ED8` | `#FFFFFF` | `#1D4ED8` | 600 |

Constants: `masterTabsSx` (container), `masterTabSx` (per-tab) in `tabStyles.ts`.

### Per-kind intelligent colors

Where each tab already owns a semantic color, derive its pill from that color (shared factory `masterTabSxFor(color)` via `useMasterTabStyles()` / `usePillTabStyles()`):

- **Inactive:** 8% tint of the color (light mode) / 16% tint of the white-lightened color (dark mode), text and border in the same hue at 45% alpha.
- **Hover:** tint deepens (16% / 24%).
- **Active:** full color fill, white 600 text, colored soft shadow; hover at 88% alpha.
- **Focus:** 3px outline of the color at 45% alpha, 2px offset.

Known assignments:

| Group | Colors |
|---|---|
| Item Masters kinds | Categories `#2563EB` · Units `#0F766E` · Brands `#7C3AED` · Locations `#B45309` · Scientific Materials `#0891B2` |
| Hubs (Inventory / Sales / Purchasing / Cost Centers / Insights) | each entry's existing `color` field, unchanged |
| Settings ZATCA tabs | `#00695C` |
| Item Master top level, Users/Roles, HQ console | uniform blue (`masterTabSx`) |

## Geometry & motion

- Height 42px tabs / 46px container, `10px` radius, `0.75rem` gap between pills, baseline `#CBD5E1`.
- Text 14px, sentence case scaling (`textTransform: 'none'`), icons inherit the tab color (`iconPosition="start"` recommended).
- Transitions: `background-color, color, border-color, box-shadow` over `0.18s ease`.
- Always pair with `variant="scrollable" allowScrollButtonsMobile` so narrow screens scroll instead of squeezing.
- RTL/LTR: layout follows document direction automatically (flex order follows `dir`); spacing uses logical alignment — never hard-code left/right margins on tabs.

## Dark mode rule

Filled active colors stay at their full hex in both modes (white-text contrast lives in the fill). Only the inactive **tints** lighten toward white (45%) in dark mode so hue text stays ≥4.5:1 on the dark page — the same rule the hub colored tabs used (`lightenTowardWhite` in `tabStyles.ts`).

## Usage

```tsx
import { masterTabsSx, masterTabSx } from '../common/tabStyles';

<Tabs value={tab} onChange={...} variant="scrollable" allowScrollButtonsMobile sx={masterTabsSx}>
  <Tab label={tr('Items')} sx={masterTabSx} />
</Tabs>
```

```tsx
import { masterTabsSx, usePillTabStyles } from '../common/tabStyles';

const { masterTabSxFor } = usePillTabStyles();
<Tabs sx={[masterTabsSx, { mt: 1.5, mb: 2.5 }]} ...>
  {entries.map((e) => <Tab key={e.path} sx={masterTabSxFor(e.color)} ... />)}
</Tabs>
```

Local container spacing (top margin, padding, `flex: 'none'` in full-height hubs) merges **after** `masterTabsSx` via the sx array form: `sx={[masterTabsSx, { ...local }]}` — later entries win.

## Rules

1. **One system:** never re-declare tab colors/sizes inline in a component. Need a tweak? Change `tabStyles.ts` once.
2. **Color earns its place:** give a tab its own hue only when the tab already has a semantic color (hub entries, master kinds). Otherwise uniform blue.
3. **Legacy:** `useColoredTabStyles` (underline style) is retained for compatibility but **do not use it for new tabs** — all existing groups migrated to pills.
4. ToggleButton groups are segmented controls, not tabs — but since the pill unification they
   deliberately share this system (`useToolbarToggleStyles` in `tabStyles.ts`: pale pill
   inactive, filled `#2563EB` selected). Use that hook for any new segmented toggle; tone
   pickers with their own semantic colors (hardware tones) are the one exception.
5. New tab groups start from this document; if a case doesn't fit, extend `tabStyles.ts` and update this file in the same commit.
