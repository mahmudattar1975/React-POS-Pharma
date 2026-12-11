import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { createAppTheme, resolveAccent } from '../theme';
import { useLocaleStore } from './localeStore';
import { useThemeStore } from '../store/themeStore';
import { arTranslations } from './translations';
import { decodeEntities, I18nContext, type Direction, type I18nContextValue } from './context';

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const toggle = useLocaleStore((s) => s.toggle);
  const mode = useThemeStore((s) => s.mode);
  const accent = useThemeStore((s) => s.accent);
  const customColor = useThemeStore((s) => s.customColor);
  const direction: Direction = locale === 'ar' ? 'rtl' : 'ltr';

  // 'auto' follows the OS colour scheme live (prefers-color-scheme): flip the OS theme
  // while the till runs and the ERP follows without a reload.
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const resolvedMode = mode === 'auto' ? (systemDark ? 'dark' : 'light') : mode;
  const accentDef = useMemo(() => resolveAccent(accent, customColor), [accent, customColor]);

  // The document element (not just the React tree) must carry dir/lang: tooltips, portals,
  // print styles and the browser's own text direction all read it from <html>.
  // data-theme drives the CSS-variable tokens in src/styles/theme.css (native elements,
  // scrollbars) in lockstep with the MUI palette mode below. Custom accents have no static
  // CSS block, so their tokens are injected inline here (and cleared for presets).
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = direction;
    document.documentElement.dataset.theme = resolvedMode;
    document.documentElement.dataset.accent = accent;
    const style = document.documentElement.style;
    if (accent === 'custom') {
      const dark = resolvedMode === 'dark';
      style.setProperty('--erp-primary', dark ? accentDef.darkPrimary.main : accentDef.primary.main);
      style.setProperty('--erp-primary-dark', dark ? accentDef.primary.main : accentDef.primary.dark);
      style.setProperty('--erp-bg', dark ? accentDef.darkBg : accentDef.lightBg);
    } else {
      style.removeProperty('--erp-primary');
      style.removeProperty('--erp-primary-dark');
      style.removeProperty('--erp-bg');
    }
  }, [locale, direction, resolvedMode, accent, accentDef]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      direction,
      setLocale,
      toggleLocale: toggle,
      t: (source) => {
        const raw = decodeEntities(source);
        const key = raw.trim();
        // Keep the source's edge spacing: codemod-generated translations split English sentences into
        // `${tr('part')}${value}` fragments, and the spaces around those fragments are meaningful.
        const leading = raw.slice(0, raw.length - raw.trimStart().length);
        const trailing = raw.slice(raw.trimEnd().length);
        const translated = locale === 'ar' ? (arTranslations[key] ?? key) : key;
        return leading + translated + trailing;
      },
    }),
    [locale, direction, setLocale, toggle]
  );

  // One theme instance per direction+mode+accent: MUI flips spacing, alignment and directional
  // icons from `direction`, the palette mode from `resolvedMode`, and primary hues from the accent.
  const theme = useMemo(
    () => createAppTheme(direction, resolvedMode, accentDef),
    [direction, resolvedMode, accentDef],
  );

  return (
    <I18nContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </I18nContext.Provider>
  );
}

/** Translation component for static JSX text children. */
export function T({ children }: { children: string }) {
  const t = useContext(I18nContext).t;
  return <>{t(String(children))}</>;
}
