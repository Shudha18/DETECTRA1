import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DevicePhoneMobileIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline';
import safetyProfileService from '../../services/safetyProfile.service';

/**
 * Mobile verification panel.
 *
 * HONESTY RULES enforced here:
 *   - When the deployment has no phone-auth provider the panel says
 *     "Requires configuration" and shows NO code input. It never shows a fake
 *     code field, a fake countdown, or a "resend" that does nothing.
 *   - A code is only ever asked for once a real provider has actually sent one.
 *   - "Verified" is only ever shown when the SERVER says the status is
 *     VERIFIED, i.e. after the backend verified a provider-signed token. The
 *     client cannot mark itself verified.
 *   - Registration is never blocked by this panel: a woman without a configured
 *     provider can still finish setup and use every other safety feature.
 */
const RECAPTCHA_CONTAINER_ID = 'women-safety-recaptcha';

const STATUS_COPY = {
  VERIFIED: {
    tone: 'text-emerald-300',
    Icon: CheckCircleIcon,
    title: 'Mobile number verified',
    body: 'We confirmed this number belongs to you. It can now be used to reach you during an emergency.',
  },
  PENDING: {
    tone: 'text-cyan-300',
    Icon: DevicePhoneMobileIcon,
    title: 'Verification in progress',
    body: 'Request a code, then enter it below to confirm your number.',
  },
  FAILED: {
    tone: 'text-amber-300',
    Icon: ExclamationTriangleIcon,
    title: 'Verification not completed',
    body: 'That attempt did not go through. You can try again.',
  },
};

export default function PhoneVerificationPanel({ status, onStatusChange }) {
  const [support, setSupport] = useState(null);
  const [localStatus, setLocalStatus] = useState(status || 'NOT_STARTED');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const confirmationRef = useRef(null);

  useEffect(() => {
    if (status) setLocalStatus(status);
  }, [status]);

  useEffect(() => {
    let active = true;
    safetyProfileService
      .getPhoneVerificationSupport()
      .then((res) => {
        if (!active) return;
        const data = res.data?.data;
        setSupport(data || null);
        if (data?.status === 'REQUIRES_CONFIGURATION') setLocalStatus('REQUIRES_CONFIGURATION');
      })
      .catch(() => {
        if (active) setSupport({ configured: false, status: 'REQUIRES_CONFIGURATION' });
      });
    return () => {
      active = false;
    };
  }, []);

  const applyStatus = useCallback(
    (next) => {
      setLocalStatus(next);
      onStatusChange?.(next);
    },
    [onStatusChange]
  );

  const handleSend = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await safetyProfileService.startPhoneVerification();
      applyStatus(res.data?.data?.status || 'PENDING');

      // Lazy import: the phone-auth wiring is optional.
      const phoneModule = await import('../../config/firebasePhone');
      const data = res.data?.data;
      confirmationRef.current = await phoneModule.sendVerificationCode(
        data.phone,
        RECAPTCHA_CONTAINER_ID
      );
      setNotice(`We sent a code to ${data.phone}. Enter it below.`);
    } catch (err) {
      const code400 = err.response?.data?.message;
      if (err.response?.status === 503) {
        applyStatus('REQUIRES_CONFIGURATION');
        setError(err.response?.data?.message || 'Mobile verification is not available here yet.');
      } else {
        applyStatus('FAILED');
        setError(code400 || 'We could not send a code. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }, [applyStatus]);

  const handleConfirm = useCallback(async () => {
    if (!confirmationRef.current) {
      setError('Request a code first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const phoneModule = await import('../../config/firebasePhone');
      const idToken = await phoneModule.confirmVerificationCode(confirmationRef.current, code);
      await safetyProfileService.confirmPhoneVerification(idToken);
      applyStatus('VERIFIED');
      setCode('');
      confirmationRef.current = null;
      setNotice(null);
    } catch (err) {
      // Invalid / expired / mismatched code — the server is the authority and
      // the panel simply reports what it said.
      applyStatus('FAILED');
      setError(
        err.response?.data?.message ||
          'That code was not accepted. It may have expired — request a new one.'
      );
    } finally {
      setBusy(false);
    }
  }, [applyStatus, code]);

  /* ---------------------------------------------------------------- */
  /* Requires configuration — say so plainly, ask for nothing            */
  /* ---------------------------------------------------------------- */
  if (localStatus === 'REQUIRES_CONFIGURATION' || support?.status === 'REQUIRES_CONFIGURATION') {
    return (
      <section className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-5">
        <div className="flex gap-3.5">
          <WrenchScrewdriverIcon className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-amber-100">
              Mobile verification — requires configuration
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-100/70">
              Phone verification is not switched on for this DETECTRA deployment, so we cannot
              confirm your number yet. We have not marked it as verified, and you are not asked
              for a code.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              You can finish setting up your safety profile now and use journeys and SOS. An
              administrator can enable phone sign-in in Firebase to turn verification on.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const copy = STATUS_COPY[localStatus] || STATUS_COPY.PENDING;
  const { Icon } = copy;
  const awaitingCode = localStatus === 'PENDING' && Boolean(confirmationRef.current);

  return (
    <section className="rounded-2xl border border-slate-300 dark:border-slate-700/60 bg-white/60 dark:bg-slate-900/40 p-5">
      <div className="flex gap-3.5">
        <Icon className={`h-5 w-5 shrink-0 ${copy.tone}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{copy.title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{copy.body}</p>

          {error && (
            <p role="alert" className="mt-3 rounded-lg border border-amber-600/40 bg-amber-900/20 px-3 py-2 text-xs text-amber-200">
              {error}
            </p>
          )}
          {notice && (
            <p className="mt-3 rounded-lg border border-cyan-600/30 bg-cyan-900/15 px-3 py-2 text-xs text-cyan-200">
              {notice}
            </p>
          )}

          {localStatus !== 'VERIFIED' && (
            <div className="mt-4 space-y-3">
              <div id={RECAPTCHA_CONTAINER_ID} />

              {awaitingCode && (
                <div>
                  <label htmlFor="women-safety-otp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    6-digit code
                  </label>
                  <input
                    id="women-safety-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="000000"
                    className="detectra-input mt-1.5 w-full rounded-xl px-4 py-3 text-base tracking-[0.3em] text-slate-900 dark:text-slate-100 placeholder:text-slate-600"
                  />
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                {!awaitingCode ? (
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={busy}
                    className="detectra-btn-primary inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    <DevicePhoneMobileIcon className="h-4 w-4" aria-hidden="true" />
                    {busy ? 'Sending…' : 'Send code'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={busy || code.trim().length < 4}
                    className="detectra-btn-primary inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {busy ? 'Confirming…' : 'Confirm code'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
