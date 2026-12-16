import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UserIcon,
  DevicePhoneMobileIcon,
  EnvelopeIcon,
  LockClosedIcon,
  ArrowRightIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import WomenSafetyPublicShell from './WomenSafetyPublicShell';
import useAuth from '../../hooks/useAuth';
import ProgressSteps from '../../components/safety/SafetyProgressSteps';

/**
 * Step 1 of 4 — Account.
 *
 * Creates the account through the EXISTING authentication architecture
 * (POST /auth/women-safety/register, which delegates to the same
 * authService.register used by /auth/register). That path already refuses every
 * role except the existing WOMEN_USER, assigns ROLE_PERMISSIONS.WOMEN_USER and
 * bootstraps the private SafetyProfile. This page therefore cannot create any
 * other kind of account, and it never sends a role of its own.
 *
 * FIELDS ARE DELIBERATELY MINIMAL — only what the safety service needs:
 *   required  full name, mobile number, email, password
 *   deferred  home address (step 2), emergency contact (step 3)
 *   omitted   any identity document, date of birth, government id, photo ID
 *
 * Email note: DETECTRA's existing auth identifies and signs in accounts by
 * email (User.email is unique and POST /auth/login is email + password), so
 * email is required here for that architectural reason. The mobile number is
 * stored privately for emergency contact and is the number that verification
 * applies to.
 *
 * This page requests no OTP. Mobile verification is presented in step 2 of the
 * setup screen, where it reports honestly whether a provider is configured.
 */
const inputClass =
  'detectra-input mt-1.5 w-full rounded-xl px-4 py-3 text-base text-slate-100 placeholder:text-slate-600';

function Field({ id, label, hint, icon: Icon, error, children, required }) {
  return (
    <div>
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium text-slate-200">
        {Icon && <Icon className="h-4 w-4 text-slate-500" aria-hidden="true" />}
        {label}
        {required && (
          <span className="text-xs font-normal text-slate-500">(required)</span>
        )}
      </label>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      {children}
      {error && (
        <p className="mt-1.5 text-xs text-red-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export default function WomenSafetyRegisterPage() {
  const navigate = useNavigate();
  const { registerWomenSafety } = useAuth();

  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState(null);

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((prev) => ({ ...prev, [key]: undefined, _form: undefined }));
  };

  const validate = () => {
    const next = {};
    if (!form.name.trim()) next.name = 'Please enter your full name.';
    if (!form.phone.trim()) next.phone = 'Please enter your mobile number.';
    else if (!/^[0-9+\s()\-.]+$/.test(form.phone.trim())) {
      next.phone = 'Use digits, spaces and + ( ) - . only.';
    } else if (form.phone.replace(/[\s()\-.]+/g, '').length < 7) {
      next.phone = 'That mobile number looks too short.';
    }
    if (!form.email.trim()) next.email = 'Please enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Please enter a valid email address.';
    }
    if (!form.password) next.password = 'Please choose a password.';
    else if (form.password.length < 8) next.password = 'Use at least 8 characters.';
    else if (!/\d/.test(form.password)) next.password = 'Include at least one number.';
    else if (!/[a-zA-Z]/.test(form.password)) next.password = 'Include at least one letter.';
    if (form.confirmPassword !== form.password) {
      next.confirmPassword = 'Passwords do not match.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Guard the double-click: the button is disabled while submitting, but a
    // fast double submit (or Enter twice) can still fire twice before React
    // re-renders. Creating a second Firebase account is never acceptable.
    if (submitting) return;

    setFailure(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      // registerWomenSafety mirrors the existing provider switch: it creates
      // the account through the same backend authService.register used by
      // /auth/register (or the Firebase path when Firebase is configured), then
      // applies the returned session through the normal AuthContext action. No
      // role is ever sent, so this can only ever create a WOMEN_USER.
      await registerWomenSafety({
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        password: form.password,
      });
      navigate('/women-safety/setup', { replace: true });
    } catch (err) {
      // authService throws a normalised error whose `message` is already safe
      // to show: known Firebase codes are mapped to real guidance, a duplicate
      // address is recoverable, and anything unrecognised falls back to a
      // generic line. No key, token, payload or stack can reach this branch.
      const status = err?.status ?? err?.response?.status;
      if (status === 429) {
        setFailure('Too many attempts. Please wait a few minutes and try again.');
      } else {
        setFailure(
          err?.message ||
            err?.response?.data?.message ||
            'We could not create your account. Please try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WomenSafetyPublicShell
      title="Create your Women Safety account"
      subtitle="Four short steps. You can stop and come back at any time — your progress is saved."
      footer={
        <p className="text-xs text-slate-500">
          Already registered?{' '}
          <Link
            to="/women-safety/login"
            className="font-medium text-cyan-300 hover:text-cyan-200"
          >
            Women Safety Login
          </Link>
        </p>
      }
    >
      <ProgressSteps
        className="mb-7"
        steps={[
          { step: 'ACCOUNT', label: 'Account', state: 'CURRENT' },
          { step: 'SAFETY_PROFILE', label: 'Safety Profile', state: 'UPCOMING' },
          { step: 'EMERGENCY_CONTACT', label: 'Emergency Contact', state: 'UPCOMING' },
          { step: 'READY', label: 'Ready', state: 'UPCOMING' },
        ]}
      />

      <form onSubmit={handleSubmit} noValidate className="detectra-glass-card rounded-2xl p-6 sm:p-7">
        <h2 className="text-base font-semibold text-white">Step 1 — Your account</h2>
        <p className="mt-1 text-xs text-slate-400">
          We only ask for what the safety service needs. No identity documents are requested.
        </p>

        {failure && (
          <p
            role="alert"
            className="mt-4 flex gap-2.5 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
          >
            <ExclamationTriangleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {failure}
          </p>
        )}

        <div className="mt-6 space-y-5">
          <Field id="ws-name" label="Full name" icon={UserIcon} error={errors.name} required>
            <input
              id="ws-name"
              type="text"
              autoComplete="name"
              value={form.name}
              onChange={set('name')}
              placeholder="Your full name"
              className={inputClass}
            />
          </Field>

          <Field
            id="ws-phone"
            label="Mobile number"
            icon={DevicePhoneMobileIcon}
            error={errors.phone}
            hint="Used to reach you and your emergency contact during a journey. Kept private."
            required
          >
            <input
              id="ws-phone"
              type="tel"
              autoComplete="tel"
              value={form.phone}
              onChange={set('phone')}
              placeholder="+91 98765 43210"
              className={inputClass}
            />
          </Field>

          <Field
            id="ws-email"
            label="Email address"
            icon={EnvelopeIcon}
            error={errors.email}
            hint="Required to sign in. DETECTRA accounts are identified by email."
            required
          >
            <input
              id="ws-email"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={set('email')}
              placeholder="you@example.com"
              className={inputClass}
            />
          </Field>

          <Field id="ws-password" label="Password" icon={LockClosedIcon} error={errors.password} required>
            <input
              id="ws-password"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={set('password')}
              placeholder="At least 8 characters, with a number"
              className={inputClass}
            />
          </Field>

          <Field id="ws-confirm" label="Confirm password" error={errors.confirmPassword} required>
            <input
              id="ws-confirm"
              type="password"
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={set('confirmPassword')}
              placeholder="Type your password again"
              className={inputClass}
            />
          </Field>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="detectra-btn-primary mt-7 inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold text-white disabled:opacity-50"
        >
          {submitting ? 'Creating your secure account…' : 'Continue'}
          {!submitting && <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />}
        </button>

        <p className="mt-3 text-center text-xs text-slate-500">
          Step 1 of 4 · next: your safety profile
        </p>
      </form>
    </WomenSafetyPublicShell>
  );
}
