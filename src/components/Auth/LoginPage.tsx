import { useEffect, useState } from 'react';
import LoginForm from './LoginForm';
import CompanyLogo from '../common/CompanyLogo';
import { useSettingsStore } from '../../store/settingsStore';
import { useI18n, T } from '../../i18n';
import './LoginPage.css';

const SERVER_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';
const DEFAULT_HERO_SRC = '/images/login-hero.jpg';

// Split-screen sign-in: a local pharmacy photo hero (public/images/login-hero.jpg — cropped
// from the project's own thank-you artwork, never fetched remotely) beside the login card.
// Authentication itself is unchanged (see LoginForm): posApi.login -> authStore -> redirect.
// An administrator may replace the hero from Settings (upload stored server-side per company);
// when one exists it wins over the bundled default, and any load failure falls back to it.
export default function LoginPage() {
  const { locale, toggleLocale } = useI18n();
  const settings = useSettingsStore((s) => s.settings);
  const [heroSrc, setHeroSrc] = useState(DEFAULT_HERO_SRC);
  useEffect(() => {
    let cancelled = false;
    fetch(`${SERVER_URL}/api/settings/login-hero/meta`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((meta: { exists?: boolean; version?: number | null } | null) => {
        if (!cancelled && meta?.exists && meta.version) {
          setHeroSrc(`${SERVER_URL}/api/settings/login-hero?v=${meta.version}`);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const brandName =
    locale === 'ar' && settings.storeNameAr ? settings.storeNameAr : settings.storeNameEn || 'Al-Shifa Pharmacy';

  return (
    <div className="login-page">
      <section className="login-hero" aria-label={brandName}>
        <img
          className="login-hero-img"
          src={heroSrc}
          alt=""
          fetchPriority="high"
          decoding="async"
          onError={() => {
            if (heroSrc !== DEFAULT_HERO_SRC) setHeroSrc(DEFAULT_HERO_SRC);
          }}
        />
        <div className="login-hero-overlay" aria-hidden="true" />
        <div className="login-hero-brand">
          {/* No logo lockup here: the hero artwork itself is admin-set (Settings > login hero)
              and currently IS the Rateel logo, so a second framed copy would duplicate it.
              The card head below always carries the logo. */}
          <h1>{brandName}</h1>
          <p className="login-hero-tagline">
            <T>Your Health, Our Priority</T>
          </p>
        </div>
      </section>

      <main className="login-main">
        <button type="button" className="login-lang-toggle" onClick={toggleLocale}>
          {locale === 'en' ? 'العربية' : 'English'}
        </button>
        <div className="login-card">
          <div className="login-card-head">
            <CompanyLogo size="medium" sx={{ mb: 1.75 }} />
            <span className="login-brand-name">{brandName}</span>
            <h2>
              <T>Welcome Back</T>
            </h2>
            <p className="login-card-sub">
              <T>Sign in to your pharmacy workspace</T>
            </p>
          </div>

          <LoginForm />

          <p className="login-footnote">
            {settings.branchCode ? `${settings.branchCode} · ` : ''}
            {brandName}
          </p>
        </div>
      </main>
    </div>
  );
}
