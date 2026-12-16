import React, { useEffect, useState } from 'react';
import {
  MapPinIcon,
  ClockIcon,
  TruckIcon,
  MapIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import StatusBadge from '../common/StatusBadge';
import useDeviceLocation, { LOCATION_REQUESTING } from '../../hooks/useDeviceLocation';
import JourneySafetyActions from './JourneySafetyActions';
import { CompleteJourneyDialog } from './JourneyCompletion';

/**
 * The running Safe Journey, and the only screen a woman needs once she is
 * travelling.
 *
 * It answers the four questions she actually has while moving: where am I
 * going, when am I due, when do I need to check in, and what do I press if
 * something is wrong. The four actions map onto the EXISTING endpoints
 * (/check-in, /still-travelling, /unsafe, /complete and the SOS page); none of
 * them is new, and pressing one does not start a different kind of event than it
 * always did.
 *
 * Lateness is presented as lateness. The overdue banner is ORANGE and says a
 * fact about a clock. It never implies danger, never says an emergency exists,
 * and never says anyone has been alerted — because none of that is true, and a
 * woman who is merely late should not be frightened into thinking she is not.
 */

const TONE = {
  ACTIVE: 'border-cyan-500/30 bg-cyan-500/[0.07]',
  ON_TRACK: 'border-emerald-500/30 bg-emerald-500/[0.07]',
  CHECKED_IN: 'border-emerald-500/30 bg-emerald-500/[0.07]',
  DELAYED: 'border-amber-500/40 bg-amber-500/[0.08]',
  USER_FEELS_UNSAFE: 'border-amber-500/50 bg-amber-500/[0.1]',
};

function fmtTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtClock(value) {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** "1 hr 20 min" / "18 min" — used for both time remaining and the countdown. */
export function humanDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return 'now';
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export default function JourneyActivePanel({ journey, vehicles, onCheckIn, onComplete, onUnsafe, onSos, onStillTravelling, busy }) {
  const loc = useDeviceLocation();
  const [now, setNow] = useState(() => Date.now());
  // Completion is confirmed, never a single tap: it ends her trip, and the
  // dialog is where the final position and the "monitoring stops" promise are
  // actually stated.
  const [confirmComplete, setConfirmComplete] = useState(false);

  // A single ticking clock drives "time remaining" and the check-in countdown.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const vehicle = vehicles?.find((v) => v.value === journey.vehicleType);
  const eta = journey.expectedArrivalAt ? new Date(journey.expectedArrivalAt).getTime() : null;
  const remainingMs = eta ? eta - now : null;
  const nextCheckIn = journey.nextCheckInAt ? new Date(journey.nextCheckInAt).getTime() : null;
  const checkInOverdue = nextCheckIn ? nextCheckIn <= now : false;
  const overdue = remainingMs !== null && remainingMs <= 0;

  const sourceAddress = journey.source?.address;
  const destinationManual = journey.destinationLocation?.mode === 'MANUAL_LOCATION';

  return (
    <section className={`rounded-2xl border p-5 sm:p-6 ${TONE[journey.status] || TONE.ACTIVE}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-300/80">
            Journey in progress
          </p>
          <h2 className="mt-1.5 flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
            <MapPinIcon className="h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {journey.destination || journey.destinationLocation?.address || 'Destination not set'}
            </span>
          </h2>
        </div>
        <StatusBadge status={journey.status} />
      </div>

      {/* ------------------------- from / to ------------------------- */}
      <dl className="mt-5 space-y-2.5">
        <PlaceRow
          label="From"
          value={sourceAddress || 'Live location at start'}
          note={sourceAddress ? null : 'Captured on your device'}
        />
        <PlaceRow
          label="To"
          value={journey.destination || journey.destinationLocation?.address || 'Not set'}
          note={destinationManual ? 'Written by you' : journey.destinationLocation?.mode === 'LIVE_LOCATION' ? 'Live location' : null}
        />
      </dl>

      {/* --------------------------- timing --------------------------- */}
      {/* ORANGE, not red. Red is reserved for an actual emergency, and a
          journey that is simply late is not one. */}
      {overdue && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/[0.08] p-4"
        >
          {/* "Attention required", never "overdue" as a headline. The word
              "overdue" reads like a failure she has committed; this is a clock
              she and Detectra disagree about by a few minutes. The sentence
              that follows is the plain fact, and the reassurance immediately
              after it is the true one — nobody has been alerted, because this
              screen cannot alert anybody. */}
          <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-amber-200">
            <ExclamationTriangleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            Attention required
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-amber-100/90">
            Your expected arrival time has passed
            {remainingMs !== null ? ` by about ${humanDuration(-remainingMs)}` : ''}. This is only a
            timing reminder — it is not an emergency, and nobody has been alerted. Let us know below
            if you are still on your way.
          </p>
          {journey.lastCheckInAt && (
            <p className="mt-1.5 text-xs text-amber-100/70">
              You last checked in {fmtClock(journey.lastCheckInAt)}.
            </p>
          )}
        </div>
      )}

      {/* ---------------------- timing + vehicle --------------------- */}
      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat
          label="Expected arrival"
          value={fmtTime(journey.expectedArrivalAt)}
          tone={overdue ? 'text-amber-200' : undefined}
        />
        <Stat
          label="Time remaining"
          value={remainingMs === null ? 'Not set' : remainingMs <= 0 ? `Past by ${humanDuration(-remainingMs)}` : humanDuration(remainingMs)}
          tone={overdue ? 'text-amber-200' : 'text-slate-900 dark:text-white'}
        />
        <Stat
          label="Next check-in"
          value={checkInOverdue ? 'Due now' : fmtClock(journey.nextCheckInAt)}
          tone={checkInOverdue ? 'text-amber-200' : undefined}
        />
      </dl>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <TruckIcon className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          {vehicle?.label || 'Vehicle not recorded'}
        </span>
        {journey.vehicleNumber && <span>Number {journey.vehicleNumber}</span>}
        {journey.routeDetails && (
          <span className="inline-flex items-start gap-1.5">
            <MapIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            <span>
              {journey.routeDetails} <span className="text-slate-500">(your notes)</span>
            </span>
          </span>
        )}
      </div>

      {/* ------------------------- current place ---------------------- */}
      <div className="mt-4 rounded-xl border border-white/10 bg-black/20 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Your current location
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {loc.isLive ? 'Live Location' : 'Not shown'}
            </p>
            {loc.isLive && (
              <p className="mt-0.5 text-xs text-emerald-200/80">
                Accurate to about {loc.position.accuracy} m
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={loc.request}
            disabled={loc.state === LOCATION_REQUESTING}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 text-xs font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
          >
            {loc.isLive ? 'Refresh' : 'Show my location'}
          </button>
        </div>
        {loc.error && <p className="mt-2 text-xs leading-relaxed text-amber-200/90">{loc.error}</p>}
      </div>

      {/* --------------------------- actions -------------------------- */}
      {/* When the journey is late, the banner above already states the reason
          and the four choices sit right under it, so the decision is made in
          one glance without hunting. */}
      <JourneySafetyActions
        journey={journey}
        vehicles={vehicles}
        onCheckIn={onCheckIn}
        onStillTravelling={onStillTravelling}
        onUnsafe={onUnsafe}
        onSos={onSos}
        busy={busy}
        overdue={overdue}
      />

      {/* Reaching the destination is not an alert, so it sits below the three
          that are, and is deliberately calmer. It still asks before acting:
          a journey is not closed on a single tap. */}
      <div className="mt-5 border-t border-white/10 pt-4">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <CheckCircleIcon className="h-3.5 w-3.5" aria-hidden="true" />
          I reached safely
        </p>
        <button
          type="button"
          onClick={() => setConfirmComplete(true)}
          disabled={busy}
          className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-slate-600/70 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60 disabled:opacity-50"
        >
          <CheckCircleIcon className="h-4 w-4" aria-hidden="true" />
          COMPLETE JOURNEY
        </button>
      </div>

      {confirmComplete && (
        <CompleteJourneyDialog
          journey={journey}
          busy={busy}
          onCancel={() => setConfirmComplete(false)}
          onSubmit={onComplete}
        />
      )}
    </section>
  );
}

function PlaceRow({ label, value, note }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 rounded-xl border border-white/5 bg-black/20 px-4 py-3">
      <dt className="w-12 shrink-0 text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm text-slate-800 dark:text-slate-200">
        {value}
        {note && <span className="ml-1.5 text-[11px] text-slate-500">({note})</span>}
      </dd>
    </div>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="rounded-xl border border-white/5 bg-black/20 px-4 py-3">
      <dt className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500">
        <ClockIcon className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </dt>
      <dd className={`mt-1 text-sm font-semibold ${tone || 'text-slate-800 dark:text-slate-200'}`}>{value}</dd>
    </div>
  );
}
