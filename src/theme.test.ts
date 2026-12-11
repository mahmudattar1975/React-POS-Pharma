import { describe, expect, it } from 'vitest';
import { ACCENTS, contrastRatio, createAppTheme, deriveAccent, resolveAccent } from './theme';

// Intelligent accents: whatever seed the user picks, the derived palette must keep the
// same contrast guarantees as the hand-tuned presets — white text on the light main,
// the light main on its background, and both dark mains on the dark background.
const SEEDS = ['#ff0000', '#facc15', '#ffffff', '#000000', '#808080', '#7c3aed', '#16a34a', '#ec4899', '#06b6d4'];

describe('deriveAccent contrast guarantees', () => {
  it.each(SEEDS)('seed %s derives a contrast-safe palette', (seed) => {
    const def = deriveAccent(seed);
    expect(contrastRatio('#ffffff', def.primary.main)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(def.primary.main, def.lightBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(def.darkPrimary.main, def.darkBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(def.darkPrimary.light, def.darkBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(def.lightBg, '#1c2430')).toBeGreaterThanOrEqual(4.5);
  });

  it('falls back safely for an invalid seed', () => {
    const def = deriveAccent('not-a-colour');
    expect(contrastRatio('#ffffff', def.primary.main)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(def.darkPrimary.main, def.darkBg)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the seed hue family instead of collapsing to grey', () => {
    const def = deriveAccent('#facc15');
    expect(def.swatch).not.toBe('#facc15'); // darkened until accessible
    const n = parseInt(def.lightBg.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
    expect(r).toBeGreaterThan(g); // warm yellow tint, not neutral grey
    expect(g).toBeGreaterThan(b);
  });
});

describe('dark contained contrastText', () => {
  // Dark contained buttons paint the dark light-palette main as background (theme.ts
  // ownerState override), so every semantic colour must declare white contrastText —
  // otherwise MUI derives black text from the lightened dark main and it fails on dark.
  it('declares white contrastText for every semantic colour in dark mode', () => {
    const palette = createAppTheme('ltr', 'dark', ACCENTS.ocean).palette;
    for (const key of ['primary', 'secondary', 'success', 'warning', 'error', 'info'] as const) {
      expect(palette[key].contrastText, key).toBe('#ffffff');
    }
  });

  it('holds for custom accents too', () => {
    const palette = createAppTheme('ltr', 'dark', resolveAccent('custom', '#facc15')).palette;
    expect(palette.primary.contrastText).toBe('#ffffff');
    expect(palette.success.contrastText).toBe('#ffffff');
  });
});

describe('resolveAccent', () => {
  it('returns the untouched presets', () => {
    expect(resolveAccent('ocean')).toBe(ACCENTS.ocean);
    expect(resolveAccent('ruby').primary.main).toBe('#be185d');
  });

  it('derives custom accents from the stored seed', () => {
    const def = resolveAccent('custom', '#facc15');
    expect(def.primary.main).toBe(deriveAccent('#facc15').primary.main);
  });
});
