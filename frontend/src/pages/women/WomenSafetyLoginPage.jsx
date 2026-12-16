import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  DevicePhoneMobileIcon,
  EnvelopeIcon,
  LockClosedIcon,
  EyeIcon,
  EyeSlashIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import WomenSafetyPublicShell from './WomenSafetyPublicShell';
import useAuth from '../../hooks/useAuth';

/**
 * Women Safety sign-in — the second authentication entry point.
 *
 * The reason this page exists, in one sentence: DETECTRA has exactly one
 * sign-in screen for officers, and it begins with "Sign in as [role]" listing
 * Investigation Officer, Forensic Officer, Court User and the rest. A woman
 * arriving from the Women Safety entry point was being sent straight into that
 * list, so the first thing the product asked a person in a stressful situation
 * to do was choose an internal job title she has never heard of.
 *
 * What is deliberately absent here:
 *   - any role selector, and therefore all 11 internal role names;
 *   - MFA / authenticator-app copy, which is an internal control;
 *   - any mention of cases, cases, workflow, evidence, audit or DETECTRA staff;
 *   - any redirect to /admin, /internal, /cases or an officer dashboard.
 *
 * It reuses the existing authentication architecture untouched
 * (authService.login -> the same POST /auth/login, or the Firebase path), and
 * WOMEN_USER remains the authorization identity on the server. Only the
 * experience is separate. Nothing here can create or elevate a role: a login
 * can only resolve to an account that already exists.
 *
 * Routing after success is deliberately hard-coded to /women-safety/home rather
 * than delegating to a role map. If an internal account's credentials are typed
 * here, she is sent to her safety home, which will refuse the data load with a
 * clear message, rather than into an officer console.
 */

const inputClass =
  'detectra-input mt-1.5 w-full rounded-xl px-4 py-3 text-base text-slate-100 placeholder:text-slate-600';

export default function WomenSafetyLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { loginWomenSafety, isAuthenticated, isWomenUser } = useAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Already signed in? A woman on this page is either on her way back to the
  // page she was trying to open, or a WOMEN_USER who followed a bookmark. Either
  // way she belongs in her own home, never in an internal dashboard.
  React.useEffect(() => {
    if (isAuthenticated && isWomenUser()) {
      const from = location.state?.from?.pathname;
      navigate(from && from.startsWith('/women-safety') ? from : '/women-safety/home', {
        replace: true,
      });
    }
  }, [isAuthenticated, isWomenUser, navigate, location.state]);

  const set = (key) => (e) => {
    const value = e.target.value;
    setIdentifier(value);
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validate = () => {
    const next = {};
    const value = identifier.trim();
    if (!value) next.identifier = 'Please enter your mobile number or email address.';
    else if (!value.includes('@') && value.replace(/[^\d]/g, '').length < 7) {
      next.identifier = 'Enter a valid email address or mobile number.';
    }
    if (!password) next.password = 'Please enter your password.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    setFailure(null);
    if (!validate()) return;

    const value = identifier.trim();

    setSubmitting(true);
    try {
      const result = await loginWomenSafety(value, password);

      const landedRole = result?.user?.role;
      if (landedRole && landedRole !== 'WOMEN_USER') {
        // The server already refuses this, so reaching here means the backend
        // and this page disagree. Say nothing internal; send her back out.
        setFailure(
          'That account is not a Women Safety account. If you work with DETECTRA, please use the staff sign-in page.'
        );
        return;
      }

      navigate('/women-safety/home', { replace: true });
    } catch (err) {
      const status = err?.status ?? err?.response?.status;
      if (status === 429) {
        setFailure('Too many sign-in attempts. Please wait a few minutes and try again.');
      } else if (status === 401 || status === 403) {
        setFailure('That mobile number or email, and password, did not match an account.');
      } else if (status === 404) {
        setFailure('That mobile number or email, and password, did not match an account.');
      } else {
        setFailure(
          err?.message ||
            err?.response?.data?.message ||
            'We could not sign you in just now. Please try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WomenSafetyPublicShell
      title="Welcome back"
      subtitle="Your safety matters."
      footer={
        <p className="text-xs text-slate-500">
          New here?{' '}
          <Link
            to="/women-safety/register"
            className="font-medium text-cyan-300 hover:text-cyan-200"
          >
            Create Safety Account
          </Link>
        </p>
      }
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="detectra-glass-card rounded-2xl p-6 sm:p-7"
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheckIcon className="h-5 w-5 text-cyan-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">Sign in to Women Safety</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Use the mobile number or email you registered with.
        </p>

        {failure && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
          >
            {failure}
          </p>
        )}

        <div className="mt-6 space-y-5">
          <div>
            <label
              htmlFor="ws-login-identifier"
              className="flex items-center gap-2 text-sm font-medium text-slate-200"
            >
              {identifier.includes('@') ? (
                <EnvelopeIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
              ) : (
                <DevicePhoneMobileIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
              )}
              Mobile number or email
            </label>
            <input
              id="ws-login-identifier"
              type="text"
              inputMode="email"
              autoComplete="username"
              value={identifier}
              onChange={set('identifier')}
              placeholder="+91 98765 43210"
              aria-invalid={Boolean(errors.identifier)}
              className={inputClass}
            />
            {errors.identifier && (
              <p className="mt-1.5 text-xs text-red-300" role="alert">
                {errors.identifier}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="ws-login-password"
              className="flex items-center gap-2 text-sm font-medium text-slate-200"
            >
              <LockClosedIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Password
            </label>
            <div className="relative">
              <input
                id="ws-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrors((prev) => ({ ...prev, password: undefined }));
                }}
                placeholder="Enter your password"
                aria-invalid={Boolean(errors.password)}
                className={`${inputClass} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition-colors hover:text-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
              >
                {showPassword ? (
                  <EyeSlashIcon className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <EyeIcon className="h-4 w-4" aria-hidden="true" />
                )}
                <span className="sr-only">{showPassword ? 'Hide password' : 'Show password'}</span>
              </button>
            </div>
            {errors.password && (
              <p className="mt-1.5 text-xs text-red-300" role="alert">
                {errors.password}
              </p>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="detectra-btn-primary mt-7 inline-flex min-h-[56px] w-full items-center justify-center rounded-xl px-6 text-base font-semibold text-white disabled:opacity-50"
        >
          {submitting ? 'Signing in…' : 'Login'}
        </button>

        {/* Password reset is not implemented by the existing auth service, so
            it is stated rather than linked to a page that would fail. A dead
            "Forgot password?" link is worse than an honest note. */}
        <p className="mt-4 text-center text-xs text-slate-500">
          Forgotten your password? Contact DETECTRA support to have it reset.
        </p>
      </form>

      <div className="mt-6 space-y-3 text-center">
        <p className="text-xs text-slate-500">
          DETECTRA staff member?{' '}
          <Link to="/internal-login" className="font-medium text-slate-400 hover:text-slate-300">
            Use the staff sign-in page
          </Link>
        </p>
        <Link
          to="/women-safety"
          className="inline-block text-xs text-slate-500 underline-offset-4 hover:text-slate-400 hover:underline"
        >
          Back to Women Safety
        </Link>
      </div>
    </WomenSafetyPublicShell>
  );
}