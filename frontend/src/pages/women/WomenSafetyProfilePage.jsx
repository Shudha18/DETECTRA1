import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UserIcon,
  DevicePhoneMobileIcon,
  EnvelopeIcon,
  HomeIcon,
  UserGroupIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import SafetyPrivacyNotice from '../../components/safety/SafetyPrivacyNotice';
import safetyProfileService from '../../services/safetyProfile.service';
import emergencyService from '../../services/emergency.service';
import useAuth from '../../hooks/useAuth';

/**
 * My Profile.
 *
 * Deliberately free of platform language. There is no role, no permission, no
 * clearance, no "case access" and no explanation of how DETECTRA authorises
 * anything: a woman editing her own home address has no reason to learn any of
 * it, and showing it invites the reading that she is a kind of DETECTRA
 * employee rather than a person using a personal safety app.
 *
 * Two further rules:
 *
 * 1. Only fields the backend actually supports are editable. The home address
 *    and the emergency contacts are real, writable endpoints. The mobile number
 *    is an account credential and is not editable here — the API refuses it on
 *    this route — so it is shown read-only instead of being offered as a field
 *    that silently fails.
 *
 * 2. Verification is shown only when it is real. If the phone-verification
 *    provider is not configured, this screen says so plainly instead of
 *    showing a green tick.
 */

const HOME_MAX = 300;
const inputClass =
  'detectra-input mt-1.5 w-full rounded-xl px-4 py-3 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-600';

function Row({ icon: Icon, label, value, missing }) {
  return (
    <div className="flex items-start gap-3.5 py-3.5">
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/60"
      >
        <Icon className="h-4 w-4 text-slate-600 dark:text-slate-400" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className={`mt-0.5 text-sm ${missing ? 'text-slate-500 italic' : 'text-slate-900 dark:text-slate-100'}`}>
          {value || (missing ? 'Not added yet' : '—')}
        </p>
      </div>
    </div>
  );
}

export default function WomenSafetyProfilePage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [profile, setProfile] = useState(null);
  const [contacts, setContacts] = useState([]);
  // Three distinct states, not two. "The provider is not configured" and "we
  // could not reach the server to find out" are different facts, and collapsing
  // them would tell her a vendor capability is missing when the truth is a
  // transient request failure.
  const [verification, setVerification] = useState(null);
  const [verificationUnknown, setVerificationUnknown] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [panelError, setPanelError] = useState(null);

  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setPanelError(null);
    try {
      const res = await safetyProfileService.getMyProfile();
      const data = res.data?.data || null;
      setProfile(data);
      setAddress(data?.homeAddress?.line1 || data?.homeAddress || '');
    } catch (err) {
      setError(
        err?.response?.data?.message || 'We could not load your profile. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Contacts and verification state are context, not the page's reason to
  // exist. Each is loaded independently so one failure does not blank the
  // profile, and neither failure is shown as if the data were empty.
  useEffect(() => {
    let active = true;
    emergencyService
      .listContacts()
      .then((res) => {
        if (active) setContacts(Array.isArray(res.data?.data?.contacts) ? res.data.data.contacts : []);
      })
      .catch((err) => {
        if (!active) return;
        setContacts([]);
        setPanelError(
          err?.response?.data?.message || 'We could not load your emergency contacts.'
        );
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    safetyProfileService
      .getPhoneVerificationSupport()
      .then((res) => {
        if (!active) return;
        setVerification(res.data?.data || null);
        setVerificationUnknown(false);
      })
      .catch(() => {
        // We do not know. No tick is shown either way, so she is never told she
        // is verified on a failed request; the copy below says only that the
        // state could not be read.
        if (!active) return;
        setVerification(null);
        setVerificationUnknown(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const saveAddress = async (e) => {
    e.preventDefault();
    const value = address.trim();

    if (!value) {
      setAddressError('Please enter your home address.');
      return;
    }
    if (value.length > HOME_MAX) {
      setAddressError(`Please keep this under ${HOME_MAX} characters.`);
      return;
    }

    setAddressError(null);
    setSaving(true);
    setSaved(false);
    try {
      const res = await safetyProfileService.updateMyProfile({ homeAddress: value });
      setProfile(res.data?.data || null);
      setSaved(true);
    } catch (err) {
      setAddressError(
        err?.response?.data?.message || 'We could not save your address. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    // Women Safety sign-out must not return her to the staff role-selection
    // screen. That was the original defect: signing out of the safety app put
    // a survivor in front of a list of officer job titles.
    navigate('/women-safety/login', { replace: true });
  };

  const verified = Boolean(profile?.phoneVerification?.verified ?? verification?.verified);

  return (
    <WomenSafetyPageShell title="My Profile" description="Your details and emergency contact." crumb="Profile">
      {loading ? (
        <div className="detectra-glass-card rounded-2xl p-6">
          <p className="text-sm text-slate-600 dark:text-slate-400">Loading your profile…</p>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-500/40 bg-red-950/30 p-6">
          <p className="text-sm text-red-200">{error}</p>
          <button
            type="button"
            onClick={load}
            className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-red-900/40 px-5 text-sm font-semibold text-red-100"
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {panelError && (
            <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
              {panelError}
            </p>
          )}

          {/* Details */}
          <section aria-labelledby="profile-details" className="detectra-glass-card rounded-2xl p-5 sm:p-6">
            <h2 id="profile-details" className="text-sm font-semibold text-slate-900 dark:text-white">
              Your details
            </h2>
            <div className="mt-1 divide-y divide-white/5">
              <Row icon={UserIcon} label="Name" value={profile?.fullName || user?.name} />
              <Row icon={DevicePhoneMobileIcon} label="Mobile number" value={profile?.mobile || user?.phone} />
              <Row icon={EnvelopeIcon} label="Email" value={profile?.email || user?.email} />
            </div>

            {/* Honest verification state. No green tick without a real one. */}
            <div className="mt-2 rounded-xl border border-white/10 bg-white/60 dark:bg-slate-900/40 px-4 py-3.5">
              {verified ? (
                <p className="flex items-center gap-2.5 text-sm text-emerald-200">
                  <CheckCircleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Your mobile number is verified.
                </p>
              ) : verificationUnknown ? (
                <p className="flex items-start gap-2.5 text-sm text-slate-600 dark:text-slate-400">
                  <ExclamationTriangleIcon
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
                    aria-hidden="true"
                  />
                  <span>
                    We could not check your verification status just now, so we are not showing a
                    verified mark. Your safety features work without it.
                  </span>
                </p>
              ) : (
                <p className="flex items-start gap-2.5 text-sm text-slate-600 dark:text-slate-400">
                  <ExclamationTriangleIcon
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
                    aria-hidden="true"
                  />
                  <span>
                    Phone verification is currently unavailable, so your number is not verified. Your
                    safety features work without it.
                  </span>
                </p>
              )}
            </div>
          </section>

          {/* Home address */}
          <section aria-labelledby="profile-address" className="detectra-glass-card rounded-2xl p-5 sm:p-6">
            <h2 id="profile-address" className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <HomeIcon className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              Home address
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Used as a journey destination. Only you can see this.
            </p>

            <form onSubmit={saveAddress} noValidate className="mt-4">
              <label htmlFor="profile-home-address" className="text-xs text-slate-600 dark:text-slate-400">
                Address
              </label>
              <input
                id="profile-home-address"
                type="text"
                value={address}
                maxLength={HOME_MAX}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setAddressError(null);
                  setSaved(false);
                }}
                placeholder="Your home address"
                aria-invalid={Boolean(addressError)}
                aria-describedby={addressError ? 'profile-address-error' : undefined}
                className={inputClass}
              />
              <p className="mt-1 text-right text-[11px] text-slate-600">
                {address.length} / {HOME_MAX}
              </p>

              {addressError && (
                <p id="profile-address-error" role="alert" className="mt-1 text-xs text-red-300">
                  {addressError}
                </p>
              )}

              <div className="mt-3 flex items-center gap-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="detectra-btn-primary inline-flex min-h-[48px] items-center justify-center rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save address'}
                </button>
                {saved && (
                  <p role="status" className="text-sm text-emerald-300">
                    Address saved.
                  </p>
                )}
              </div>
            </form>
          </section>

          {/* Emergency contacts */}
          <section aria-labelledby="profile-contacts" className="detectra-glass-card rounded-2xl p-5 sm:p-6">
            <h2 id="profile-contacts" className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <UserGroupIcon className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              Emergency contacts
            </h2>

            {contacts.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                No emergency contact added yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {contacts.map((c) => (
                  <li
                    key={c.contactId || c._id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/60 dark:bg-slate-900/40 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{c.name}</p>
                      <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                        {c.relationship ? `${c.relationship} · ` : ''}
                        {c.phone}
                      </p>
                    </div>
                    {c.isPrimary && (
                      <span className="shrink-0 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-200">
                        Main
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <Link
              to="/women-safety/contacts"
              className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl border border-white/15 px-5 text-sm font-semibold text-slate-800 dark:text-slate-200 transition-colors hover:border-white/30"
            >
              Manage contacts
            </Link>
          </section>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex min-h-[52px] w-full items-center justify-center rounded-xl border border-white/10 px-6 text-sm font-medium text-slate-600 dark:text-slate-400 transition-colors hover:border-white/25 hover:text-slate-800 dark:hover:text-slate-200"
          >
            Sign out
          </button>
        </div>
      )}

      <SafetyPrivacyNotice className="mt-6" />
    </WomenSafetyPageShell>
  );
}