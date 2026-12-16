import React, { useEffect, useState } from 'react';
import {
  CheckCircleIcon,
  MapPinIcon,
  ShieldCheckIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import useDeviceLocation, { LOCATION_REQUESTING } from '../../hooks/useDeviceLocation';
import { DialogShell, useFocusTrap } from './JourneySafetyActions';

/**
 * The end of a journey: "I reached safely" → COMPLETE JOURNEY.
 *
 * Two things this screen is careful about.
 *
 * It is a CONFIRMATION, not a claim. She has just arrived; the system has not
 * been watching her arrive and cannot know anything about her walk from the
 * car to her door. So it asks, and it records what she said and when — the
 * server's clock, never her device's.
 *
 * And it stops monitoring, which is the part that has to be real. Confirming
 * this clears the next expected check-in, so the missed-check-in sweep can never
 * raise an emergency for a trip she has finished, and the journey leaves the
 * responder's attention queue. What it does NOT do is claim that any emergency
 * behind the journey is over: if she pressed "I feel unsafe" or raised an SOS on
 * the way here, that alert stays open for a responder to resolve, and the screen
 * says so.
 */

function fmtStamp(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CompleteJourneyDialog({ journey, onSubmit, onCancel, busy }) {
  const ref = React.useRef(null);
  useFocusTrap(ref, onCancel);
  const loc = useDeviceLocation();
  const [error, setError] = useState('');

  useEffect(() => {
    loc.request().catch(() => {});
    // A fix is requested once, on open, purely to record where she was when she
    // said she had arrived. Nothing is watched, and a refusal changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setError('');
    const position = loc.isLive ? loc.position : null;
    try {
      await onSubmit(
        position
          ? {
              lat: position.lat,
              lng: position.lng,
              accuracy: position.accuracy,
              capturedAt: position.capturedAt,
            }
          : {}
      );
    } catch (err) {
      // Network failure and retry land here. The dialog stays open with the
      // reason, because the honest state is "we do not know yet" — and the
      // backend is idempotent, so retrying is safe.
      setError(
        err?.response?.data?.message
          || 'We could not confirm your arrival. Check your connection and try again — trying again is safe.'
      );
    }
  };

  return (
    <DialogShell ref={ref} onCancel={onCancel} labelledBy="complete-title" tone="emerald">
      <div className="flex items-start gap-3">
        <CheckCircleIcon className="h-7 w-7 shrink-0 text-emerald-400" aria-hidden="true" />
        <h2 id="complete-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
          I reached safely
        </h2>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        Confirm that you have arrived at{' '}
        <span className="font-semibold text-slate-900 dark:text-slate-100">{journey.destination || 'your destination'}</span>.
        This records the time you arrived and stops watching this journey.
      </p>

      <ul className="mt-4 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        <li className="flex items-start gap-2">
          <ShieldCheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          Monitoring stops. No further check-ins are expected for this trip.
        </li>
        <li className="flex items-start gap-2">
          <MapPinIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          {loc.isLive
            ? `Your position at arrival is recorded (accuracy ${Math.round(loc.position.accuracy || 0)} m).`
            : 'Your position is not being shared, and that is fine — the journey can be completed without it.'}
        </li>
      </ul>

      {journey.status === 'USER_FEELS_UNSAFE' && (
        <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs leading-relaxed text-amber-200">
          You reported feeling unsafe on this journey. That alert stays open for a Safety Responder
          to close, because arriving somewhere is not proof that a threat has passed.
        </p>
      )}

      {loc.error && <p className="mt-3 text-xs leading-relaxed text-amber-200/90">{loc.error}</p>}
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-200">
          <ArrowPathIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-slate-600 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy || loc.state === LOCATION_REQUESTING}
          autoFocus
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-emerald-500/50 bg-emerald-500/20 px-5 text-sm font-bold text-emerald-50 transition-colors hover:bg-emerald-500/30 disabled:opacity-50"
        >
          {busy ? 'Confirming…' : 'COMPLETE JOURNEY'}
        </button>
      </div>
    </DialogShell>
  );
}

/**
 * What she is shown once the journey is closed.
 *
 * Every line is a stored fact or arithmetic on stored timestamps. The one thing
 * this screen is careful not to do is claim the journey was uneventful: if she
 * reported feeling unsafe, or an emergency is still open, that is stated here
 * rather than buried, because a green "you reached safely" banner over an
 * unresolved alert would be a lie with a nice icon on it.
 */
export function JourneyCompletedSummary({ journey, onBackHome, onViewEmergency }) {
  const vehicle = [journey.vehicleType, journey.vehicleNumber].filter(Boolean).join(' · ');
  const emergencyEventId = journey.emergencyEventId;
  const late = journey.minutesVsExpected > 0;
  const early = journey.minutesVsExpected < 0;

  const rows = [
    {
      label: 'From',
      value: journey.source?.address
        ? journey.source.address
        : journey.source?.lat != null
          ? `${journey.source.lat}, ${journey.source.lng}`
          : null,
    },
    { label: 'To', value: journey.destination || null },
    { label: 'Vehicle', value: vehicle || null },
    { label: 'Started', value: fmtStamp(journey.startedAt) },
    { label: 'Expected arrival', value: fmtStamp(journey.expectedArrivalAt) },
    { label: 'Actual arrival', value: fmtStamp(journey.actualArrivalAt || journey.completedAt) },
    {
      label: 'Duration',
      value:
        journey.actualDurationMin == null
          ? null
          : journey.actualDurationMin >= 60
            ? `${Math.floor(journey.actualDurationMin / 60)} hr ${journey.actualDurationMin % 60} min`
            : `${journey.actualDurationMin} min`,
    },
  ];

  return (
    <section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-5">
      <div className="flex items-center gap-2">
        <CheckCircleIcon className="h-6 w-6 text-emerald-400" aria-hidden="true" />
        <h2 className="text-sm font-bold uppercase tracking-wide text-emerald-200">
          Journey Completed
        </h2>
      </div>
      <p className="mt-2 text-xl font-semibold text-slate-900 dark:text-slate-100">You reached safely.</p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Monitoring has stopped for this journey. It stays in your history.
      </p>

      <dl className="mt-5 space-y-2">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex flex-wrap items-baseline gap-x-3 rounded-xl border border-white/5 bg-black/20 px-4 py-2.5"
          >
            <dt className="w-32 shrink-0 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {row.label}
            </dt>
            <dd className="min-w-0 flex-1 break-words text-sm text-slate-800 dark:text-slate-200">{row.value || '—'}</dd>
          </div>
        ))}
      </dl>

      {(late || early) && journey.expectedArrivalAt && (
        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {late
            ? `You arrived ${journey.minutesVsExpected} min after your expected arrival time.`
            : `You arrived ${Math.abs(journey.minutesVsExpected)} min before your expected arrival time.`}
        </p>
      )}

      {emergencyEventId && (
        <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/25 px-4 py-3">
          <p className="text-xs font-semibold text-amber-200">
            A safety alert on this journey is still open
          </p>
          <p className="mt-1 text-xs leading-relaxed text-amber-200/80">
            Completing your journey did not close it, and did not contact anyone new. A Safety
            Responder still has to close it.
          </p>
          {onViewEmergency && emergencyEventId && (
            <button
              type="button"
              onClick={() => onViewEmergency(emergencyEventId)}
              className="mt-2.5 inline-flex min-h-[40px] items-center rounded-lg border border-amber-500/50 px-3 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/10"
            >
              View the alert
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onBackHome}
        className="mt-5 inline-flex min-h-[52px] w-full items-center justify-center rounded-xl border border-emerald-500/50 bg-emerald-500/20 px-5 text-sm font-bold text-emerald-50 transition-colors hover:bg-emerald-500/30"
      >
        Back to Safety Home
      </button>
    </section>
  );
}
