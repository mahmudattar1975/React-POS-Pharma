import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import './index.css';
import './styles/theme.css';
import './styles/buttons.css';
import './styles/forms.css';
import './styles/layout.css';
import App from './App.tsx';
import { I18nProvider } from './i18n';

// Paint the persisted colour scheme before first render so a dark-mode reload never flashes
// the light background (the zustand-persisted mode lives under this key). I18nProvider keeps
// data-theme in sync afterwards.
try {
  const persisted = JSON.parse(localStorage.getItem('pharmacy-theme-mode') ?? 'null') as
    | { state?: { mode?: string; accent?: string } }
    | null;
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme =
    persisted?.state?.mode === 'dark' || (persisted?.state?.mode === 'auto' && systemDark)
      ? 'dark'
      : 'light';
  const accent = persisted?.state?.accent;
  document.documentElement.dataset.accent =
    accent === 'rateel' || accent === 'ocean' || accent === 'emerald' || accent === 'royal' || accent === 'sunset' || accent === 'ruby' || accent === 'custom'
      ? accent
      : 'rateel';
} catch {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.dataset.accent = 'rateel';
}

// Language, direction and the derived MUI theme all come from one provider, so a locale switch
// updates portals (dialogs/tooltips) as well as the normal tree.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>
);
