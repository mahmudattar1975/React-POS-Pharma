import { useState, type FormEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import * as posApi from '../../api/posApi';
import { useAuthStore } from '../../store/authStore';
import { T, useT } from '../../i18n';

// "Remember me" on this terminal means remembering the USERNAME only (prefilled next visit).
// The password is never persisted anywhere, and the JWT continues to live in sessionStorage
// exactly as before (SEC-11 in store/authStore.ts) — this checkbox changes no session handling.
const REMEMBER_KEY = 'pharmacy-remembered-username';

function readRememberedUsername(): string {
  try {
    return globalThis.localStorage?.getItem(REMEMBER_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * The cashier sign-in form: same authentication call and redirect behavior as the original
 * LoginPage (posApi.login -> authStore.login -> location.state.from ?? '/'), presented as a
 * reusable component so the page shell owns only layout/branding.
 */
export default function LoginForm() {
  const tr = useT();
  const [username, setUsername] = useState(() => readRememberedUsername());
  const [remember, setRemember] = useState(() => Boolean(readRememberedUsername()));
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldError, setFieldError] = useState<{ username?: string; password?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();
  const location = useLocation();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedUsername = username.trim();
    const nextFieldErrors: { username?: string; password?: string } = {};
    if (!trimmedUsername) nextFieldErrors.username = tr('Username is required');
    if (!password) nextFieldErrors.password = tr('Password is required');
    setFieldError(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) return;

    setSubmitting(true);
    setError(null);
    try {
      const session = await posApi.login(trimmedUsername, password);
      try {
        if (remember) globalThis.localStorage?.setItem(REMEMBER_KEY, trimmedUsername);
        else globalThis.localStorage?.removeItem(REMEMBER_KEY);
      } catch {
        // Storage blocked: remembering is a convenience, never a login blocker.
      }
      login(session);
      const redirectTo = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('Login failed.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="login-form" onSubmit={handleSubmit} noValidate>
      {error && (
        <div className="login-alert" role="alert">
          {error}
        </div>
      )}

      <div className="login-field">
        <label htmlFor="login-username">
          <T>Username</T>
        </label>
        <div className="login-input-wrap">
          <span className="login-input-icon" aria-hidden="true">
            <PersonOutlinedIcon fontSize="small" />
          </span>
          <input
            id="login-username"
            name="username"
            type="text"
            autoComplete="username"
            autoFocus
            value={username}
            disabled={submitting}
            onChange={(e) => {
              setUsername(e.target.value);
              if (fieldError.username) setFieldError((prev) => ({ ...prev, username: undefined }));
            }}
            aria-invalid={Boolean(fieldError.username)}
            aria-describedby={fieldError.username ? 'login-username-error' : undefined}
            placeholder={tr('Enter your username')}
          />
        </div>
        {fieldError.username && (
          <p className="login-field-error" id="login-username-error">
            {fieldError.username}
          </p>
        )}
      </div>

      <div className="login-field">
        <label htmlFor="login-password">
          <T>Password</T>
        </label>
        <div className="login-input-wrap">
          <span className="login-input-icon" aria-hidden="true">
            <LockOutlinedIcon fontSize="small" />
          </span>
          <input
            id="login-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            disabled={submitting}
            onChange={(e) => {
              setPassword(e.target.value);
              if (fieldError.password) setFieldError((prev) => ({ ...prev, password: undefined }));
            }}
            aria-invalid={Boolean(fieldError.password)}
            aria-describedby={fieldError.password ? 'login-password-error' : undefined}
            placeholder={tr('Enter your password')}
          />
          <button
            type="button"
            className="login-visibility-toggle"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={tr(showPassword ? 'Hide password' : 'Show password')}
            aria-pressed={showPassword}
            tabIndex={-1}
          >
            {showPassword ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
          </button>
        </div>
        {fieldError.password && (
          <p className="login-field-error" id="login-password-error">
            {fieldError.password}
          </p>
        )}
      </div>

      <label className="login-remember">
        <input
          type="checkbox"
          checked={remember}
          disabled={submitting}
          onChange={(e) => setRemember(e.target.checked)}
        />
        <span>
          <T>Remember me</T>
        </span>
      </label>

      <button type="submit" className="login-submit" disabled={submitting || !username.trim() || !password}>
        {submitting ? (
          <>
            <span className="login-spinner" aria-hidden="true" />
            <T>Signing in...</T>
          </>
        ) : (
          <T>Sign In</T>
        )}
      </button>
    </form>
  );
}
