import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HomeIcon,
  UserGroupIcon,
  ShieldCheckIcon,
  ArrowRightIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
  PhoneIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import SafetyProgressSteps from '../../components/safety/SafetyProgressSteps';
import SafetyPrivacyNotice from '../../components/safety/SafetyPrivacyNotice';
import PhoneVerificationPanel from '../../components/safety/PhoneVerificationPanel';
import safetyProfileService from '../../services/safetyProfile.service';
import useAuth from '../../hooks/useAuth';

/**
 * Steps 2, 3 and 4 of the first-time setup (step 1 is the public
 * registration page).
 *
 *   2. Safety Profile    — home address
 *   3. Emergency Contact — primary contact + optional guardian
 *   4. Ready             — confirmation, then Women Safety Home
 *
 * The progress indicator is rendered from the server's own step list, and the
 * server re-derives completion from the data that actually exists, so the UI
 * cannot claim a step is done when it is not — and a user who leaves halfway
 * and comes back resumes at the right place.
 *
 * No identity document is collected at any point. No OTP is requested here; the
 * mobile-verification panel reports honestly whether a provider is configured.
 */

const RELATIONSHIPS = [
  'Mother',
  'Father',
  'Brother',
  'Sister',
  'Guardian',
  'Spouse',
  'Partner',
  'Friend',
  'Colleague',
  'Other',
];

// The step order is NOT hardcoded here. The server owns it and returns
// `steps[]` with each label and state, so the indicator can never drift from
// the backend's idea of what is complete.

// Mirrors HOME_ADDRESS_LINE_MAX in backend/src/utils/constants.js. The server
// still rejects an over-long address, but stopping the paste here lets her fix
// it instead of being told her address is "invalid" when it is only too long.
const HOME_ADDRESS_LINE_MAX = 300;

const inputClass =
  'detectra-input mt-1.5 w-full rounded-xl px-4 py-3 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-600';
const labelClass = 'flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200';

/**
 * The most specific thing the server told us.
 *
 * A validation failure arrives as `{ message: 'Validation failed', errors: [
 * { msg: 'Home address is required', path: 'homeAddress.addressLine' } ] }`.
 * Showing `message` alone shows her the words "Validation failed", which says
 * nothing about what to change. So the first field message wins, and `message`
 * is only used when there is no field detail or a machine-readable `code`.
 */
function serverMessage(err, fallback) {
  const data = err?.response?.data;
  const firstFieldError = Array.isArray(data?.errors) ? data.errors.find((e) => e?.msg) : null;
  return firstFieldError?.msg || data?.message || fallback;
}

function Notice({ tone = 'error', children }) {
  if (!children) return null;
  const styles =
    tone === 'error'
      ? 'border-red-500/40 bg-red-950/40 text-red-200'
      : 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200';
  return (
    <p role="alert" className={`mt-4 flex gap-2.5 rounded-xl border px-4 py-3 text-sm ${styles}`}>
      <ExclamationTriangleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export default function WomenSafetySetupPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [onboarding, setOnboarding] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // step 2
  const [address, setAddress] = useState({
    addressLine: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'India',
  });
  // step 3
  const [primary, setPrimary] = useState({ name: '', relationship: 'Mother', phone: '' });
  const [guardian, setGuardian] = useState({ name: '', relationship: 'Father', phone: '' });
  const [guardianEnabled, setGuardianEnabled] = useState(false);
  const [consent, setConsent] = useState(false);
  const [phoneStatus, setPhoneStatus] = useState(null);

  // The server derives the step from real saved data, so it legitimately stays
  // on ACCOUNT until an address exists. The wizard therefore needs to know
  // separately that the woman has already confirmed her account, otherwise
  // Step 1 can never hand over to Step 2 and she is stuck on the wizard for
  // good. `accountConfirmed` is that local fact: it only ever moves the view
  // forward to the address form, and the server still refuses to record the
  // SAFETY_PROFILE step until a real address is submitted.
  const [accountConfirmed, setAccountConfirmed] = useState(false);
  const serverStep = onboarding?.currentStep || 'ACCOUNT';
  const currentStep =
    accountConfirmed && serverStep === 'ACCOUNT' ? 'SAFETY_PROFILE' : serverStep;

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await safetyProfileService.getOnboarding();
      const data = res.data?.data;
      setOnboarding(data);
      setPhoneStatus(data?.phoneVerification?.status || null);
    } catch (err) {
      setLoadError(serverMessage(err, 'We could not load your setup progress.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Someone who has already finished setup has no reason to sit on this page.
  useEffect(() => {
    if (!loading && onboarding?.completed) {
      navigate('/women-safety/home', { replace: true });
    }
  }, [loading, onboarding, navigate]);

  /* ---------------------------- step handlers --------------------------- */

  // Step 1 only confirms the account. It must NOT submit the SAFETY_PROFILE
  // step: the address fields are not rendered on this step, so the wizard would
  // send an empty address the server correctly rejects with 400, and a brand new
  // woman could never leave Step 1. Confirming the account is its own step.
  const confirmAccount = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await safetyProfileService.completeStep('ACCOUNT');
      setOnboarding(res.data?.data || null);
      setAccountConfirmed(true);
    } catch (err) {
      setError(serverMessage(err, 'We could not continue to your safety profile.'));
    } finally {
      setBusy(false);
    }
  }, []);

  const saveProfile = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await safetyProfileService.completeStep('SAFETY_PROFILE', {
        homeAddress: {
          addressLine: address.addressLine.trim(),
          city: address.city.trim() || undefined,
          state: address.state.trim() || undefined,
          postalCode: address.postalCode.trim() || undefined,
          country: address.country.trim() || 'India',
        },
      });
      setOnboarding(res.data?.data || null);
    } catch (err) {
      setError(serverMessage(err, 'We could not save your address.'));
    } finally {
      setBusy(false);
    }
  }, [address]);

  const saveContacts = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const payload = {
        primary: {
          name: primary.name.trim(),
          relationship: primary.relationship,
          phone: primary.phone.trim(),
        },
        consentToShareInEmergency: consent,
      };
      if (guardianEnabled) {
        payload.guardian = {
          name: guardian.name.trim(),
          relationship: guardian.relationship,
          phone: guardian.phone.trim(),
        };
      }
      const res = await safetyProfileService.completeStep('EMERGENCY_CONTACT', payload);
      setOnboarding(res.data?.data || null);
    } catch (err) {
      setError(serverMessage(err, 'We could not save your emergency contact.'));
    } finally {
      setBusy(false);
    }
  }, [primary, guardian, guardianEnabled, consent]);

  const finish = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await safetyProfileService.completeStep('READY');
      const data = res.data?.data;
      setOnboarding(data || null);
      if (data?.completed) {
        navigate('/women-safety/home', { replace: true });
      }
    } catch (err) {
      setError(serverMessage(err, 'We could not finish setup.'));
    } finally {
      setBusy(false);
    }
  }, [navigate]);

  const addressTooLong = address.addressLine.trim().length > HOME_ADDRESS_LINE_MAX;
  const canSaveProfile = useMemo(
    () => address.addressLine.trim().length > 0 && !addressTooLong,
    [address, addressTooLong]
  );

  const canSaveContacts = useMemo(() => {
    if (!primary.name.trim() || !primary.phone.trim()) return false;
    if (guardianEnabled && (!guardian.name.trim() || !guardian.phone.trim())) return false;
    return true;
  }, [primary, guardian, guardianEnabled]);

  /* -------------------------------- render ------------------------------ */

  if (loading) {
    return (
      <WomenSafetyPageShell
        title="Set up your safety profile"
        description="Almost there — this takes about a minute."
        crumb="Women Safety"
      >
        <div className="flex justify-center py-20" aria-busy="true" aria-live="polite">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-600 border-t-cyan-400" />
        </div>
      </WomenSafetyPageShell>
    );
  }

  if (loadError) {
    return (
      <WomenSafetyPageShell title="Set up your safety profile" crumb="Women Safety">
        <Notice>{loadError}</Notice>
        <button
          type="button"
          onClick={load}
          className="mt-4 min-h-[52px] rounded-xl border border-slate-600 px-5 text-sm font-medium text-slate-800 dark:text-slate-200"
        >
          Try again
        </button>
      </WomenSafetyPageShell>
    );
  }

  return (
    <WomenSafetyPageShell
      title="Set up your safety profile"
      description="Four short steps. You can stop and come back at any time — your progress is saved."
      badge="First-time setup"
      crumb="Women Safety"
    >
      <SafetyProgressSteps steps={onboarding?.steps || []} className="mb-7" />

      {/* ---------------------------------------------------------------- */}
      {/* Step 2 — Safety Profile                                          */}
      {/* ---------------------------------------------------------------- */}
      {currentStep === 'SAFETY_PROFILE' && (
        <section className="detectra-glass-card rounded-2xl p-6 sm:p-7">
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/10"
            >
              <HomeIcon className="h-5 w-5 text-cyan-400" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Step 2 — Your safety profile</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Your home address helps a responder know where you normally are. It stays private to
                your account.
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-5">
            <div>
              <label htmlFor="ws-address" className={labelClass}>
                Home address <span className="text-xs font-normal text-slate-500">(required)</span>
              </label>
              <input
                id="ws-address"
                type="text"
                autoComplete="street-address"
                value={address.addressLine}
                maxLength={HOME_ADDRESS_LINE_MAX}
                onChange={(e) => setAddress((a) => ({ ...a, addressLine: e.target.value }))}
                placeholder="Flat / house number, street, area"
                aria-describedby={addressTooLong ? 'ws-address-hint' : undefined}
                aria-invalid={addressTooLong || undefined}
                className={inputClass}
              />
              {addressTooLong && (
                <p id="ws-address-hint" role="alert" className="mt-2 text-sm text-rose-300">
                  Home address must be {HOME_ADDRESS_LINE_MAX} characters or fewer.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="ws-city" className={labelClass}>
                  City
                </label>
                <input
                  id="ws-city"
                  type="text"
                  autoComplete="address-level2"
                  value={address.city}
                  onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="ws-state" className={labelClass}>
                  State
                </label>
                <input
                  id="ws-state"
                  type="text"
                  autoComplete="address-level1"
                  value={address.state}
                  onChange={(e) => setAddress((a) => ({ ...a, state: e.target.value }))}
                  placeholder="Optional"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="ws-pin" className={labelClass}>
                  PIN / Postal code
                </label>
                <input
                  id="ws-pin"
                  type="text"
                  autoComplete="postal-code"
                  value={address.postalCode}
                  onChange={(e) => setAddress((a) => ({ ...a, postalCode: e.target.value }))}
                  placeholder="Optional"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="ws-country" className={labelClass}>
                  Country
                </label>
                <input
                  id="ws-country"
                  type="text"
                  autoComplete="country-name"
                  value={address.country}
                  onChange={(e) => setAddress((a) => ({ ...a, country: e.target.value }))}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          <Notice>{error}</Notice>

          <button
            type="button"
            onClick={saveProfile}
            disabled={busy || !canSaveProfile}
            className="detectra-btn-primary mt-7 inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Save and continue'}
            {!busy && <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />}
          </button>
        </section>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Step 3 — Emergency Contact                                       */}
      {/* ---------------------------------------------------------------- */}
      {currentStep === 'EMERGENCY_CONTACT' && (
        <section className="detectra-glass-card rounded-2xl p-6 sm:p-7">
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/10"
            >
              <UserGroupIcon className="h-5 w-5 text-cyan-400" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Step 3 — Emergency contact</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                One person we can name if you do not check in. You can add a second person too.
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-6">
            {/* Primary */}
            <fieldset className="rounded-xl border border-slate-300 dark:border-slate-700/60 p-4">
              <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-300/80">
                Primary emergency contact
              </legend>
              <div className="mt-2 space-y-4">
                <div>
                  <label htmlFor="ws-c-name" className={labelClass}>
                    <UserIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
                    Name <span className="text-xs font-normal text-slate-500">(required)</span>
                  </label>
                  <input
                    id="ws-c-name"
                    type="text"
                    value={primary.name}
                    onChange={(e) => setPrimary((c) => ({ ...c, name: e.target.value }))}
                    placeholder="Their full name"
                    className={inputClass}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="ws-c-rel" className={labelClass}>
                      Relationship
                    </label>
                    <select
                      id="ws-c-rel"
                      value={primary.relationship}
                      onChange={(e) => setPrimary((c) => ({ ...c, relationship: e.target.value }))}
                      className={`${inputClass} appearance-none`}
                    >
                      {RELATIONSHIPS.map((r) => (
                        <option key={r} value={r} className="bg-slate-50 dark:bg-slate-900">
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ws-c-phone" className={labelClass}>
                      <PhoneIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      Mobile number <span className="text-xs font-normal text-slate-500">(required)</span>
                    </label>
                    <input
                      id="ws-c-phone"
                      type="tel"
                      autoComplete="tel"
                      value={primary.phone}
                      onChange={(e) => setPrimary((c) => ({ ...c, phone: e.target.value }))}
                      placeholder="+91 98765 43210"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>
            </fieldset>

            {/* Guardian */}
            <div className="rounded-xl border border-slate-300 dark:border-slate-700/60 p-4">
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={guardianEnabled}
                  onChange={(e) => setGuardianEnabled(e.target.checked)}
                  className="h-5 w-5 rounded border-slate-600 bg-slate-100 dark:bg-slate-800 text-cyan-500 focus:ring-cyan-400"
                />
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Add a guardian or family contact
                  <span className="mt-0.5 block text-xs font-normal text-slate-500">
                    Optional — a second person, such as a parent or guardian.
                  </span>
                </span>
              </label>

              {guardianEnabled && (
                <div className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="ws-g-name" className={labelClass}>
                      Name
                    </label>
                    <input
                      id="ws-g-name"
                      type="text"
                      value={guardian.name}
                      onChange={(e) => setGuardian((c) => ({ ...c, name: e.target.value }))}
                      placeholder="Their full name"
                      className={inputClass}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ws-g-rel" className={labelClass}>
                        Relationship
                      </label>
                      <select
                        id="ws-g-rel"
                        value={guardian.relationship}
                        onChange={(e) => setGuardian((c) => ({ ...c, relationship: e.target.value }))}
                        className={`${inputClass} appearance-none`}
                      >
                        {RELATIONSHIPS.map((r) => (
                          <option key={r} value={r} className="bg-slate-50 dark:bg-slate-900">
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ws-g-phone" className={labelClass}>
                        Mobile number
                      </label>
                      <input
                        id="ws-g-phone"
                        type="tel"
                        autoComplete="tel"
                        value={guardian.phone}
                        onChange={(e) => setGuardian((c) => ({ ...c, phone: e.target.value }))}
                        placeholder="+91 98765 43210"
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-300 dark:border-slate-700/60 p-4">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 h-5 w-5 rounded border-slate-600 bg-slate-100 dark:bg-slate-800 text-cyan-500 focus:ring-cyan-400"
              />
              <span className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                I agree that my emergency contact details may be shared with authorized safety
                personnel if they need to reach someone to help me. DETECTRA does not call or
                message these contacts automatically.
              </span>
            </label>
          </div>

          <Notice>{error}</Notice>

          <button
            type="button"
            onClick={saveContacts}
            disabled={busy || !canSaveContacts}
            className="detectra-btn-primary mt-7 inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Save and continue'}
            {!busy && <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />}
          </button>
        </section>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Step 1 recap — shown when the account step is still the current one */}
      {/* ---------------------------------------------------------------- */}
      {currentStep === 'ACCOUNT' && (
        <section className="detectra-glass-card rounded-2xl p-6 sm:p-7">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Step 1 — Your account is ready</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Confirm your number, then continue to your safety profile.
          </p>

          <dl className="mt-5 space-y-3">
            {[
              { label: 'Name', value: user?.name, icon: UserIcon },
              { label: 'Mobile', value: user?.phone, icon: PhoneIcon },
              { label: 'Email', value: user?.email, icon: ShieldCheckIcon },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-4 border-b border-white/5 pb-3">
                <dt className="flex items-center gap-2 text-xs text-slate-500">
                  <row.icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {row.label}
                </dt>
                <dd className="truncate text-sm text-slate-800 dark:text-slate-200">{row.value || '—'}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-6">
            <PhoneVerificationPanel status={phoneStatus} onStatusChange={setPhoneStatus} />
          </div>

          <Notice>{error}</Notice>

          <button
            type="button"
            onClick={confirmAccount}
            disabled={busy}
            className="detectra-btn-primary mt-7 inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Continue to safety profile'}
            {!busy && <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />}
          </button>
        </section>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Step 4 — Ready                                                    */}
      {/* ---------------------------------------------------------------- */}
      {currentStep === 'READY' && (
        <section className="detectra-glass-card rounded-2xl p-6 sm:p-7">
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10"
            >
              <CheckCircleIcon className="h-6 w-6 text-emerald-400" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Step 4 — You&apos;re ready</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Your safety profile and emergency contact are saved. You can change them any time
                from your profile.
              </p>
            </div>
          </div>

          <ul className="mt-6 space-y-2.5">
            {[
              'Account created',
              'Safety profile saved',
              `Emergency contact saved${onboarding?.emergencyContactCount > 1 ? ` (${onboarding.emergencyContactCount} contacts)` : ''}`,
              phoneStatus === 'VERIFIED' ? 'Mobile number verified' : 'Mobile number not verified',
            ].map((line) => (
              <li key={line} className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                <CheckCircleIcon className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>

          <Notice>{error}</Notice>

          <button
            type="button"
            onClick={finish}
            disabled={busy}
            className="detectra-btn-primary mt-7 inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Finishing…' : 'Go to Women Safety Home'}
            {!busy && <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />}
          </button>
        </section>
      )}

      <SafetyPrivacyNotice className="mt-6" />
    </WomenSafetyPageShell>
  );
}
