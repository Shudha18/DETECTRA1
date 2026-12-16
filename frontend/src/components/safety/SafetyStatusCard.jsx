import React from 'react';
import { SAFETY_ICONS, vehicleFor } from './safetyIcons';

// Bound to PascalCase locals so they can be used as JSX elements. The mapping
// still comes from the shared vocabulary — this is only naming.
const JourneyGlyph = SAFETY_ICONS.journeyStart;
const ChevronGlyph = SAFETY_ICONS.chevronRight;
const ClockGlyph = SAFETY_ICONS.clock;
const UserGlyph = SAFETY_ICONS.user;
const SignalGlyph = SAFETY_ICONS.signal;

/**
 * Large "CURRENT SAFETY STATUS" card.
 *
 * The status and the wording are NOT computed in the browser. They come from
 * GET /safety-profile/safety-status, which derives them on the server from
 * states that already exist in the database (SafeJourney.status and
 * EmergencyEvent.status) and maps them through a presentation table. The
 * underlying real states are passed through as `source` and shown underneath
 * so the headline can never claim something the data does not support.
 *
 * Colour discipline: red is used ONLY for the SOS state. Everything else uses
 * calm, non-alarming tones.
 */
const TONES = {
  safe: {
    ring: 'border-emerald-500/25 bg-emerald-500/[0.07]',
    dot: 'bg-emerald-400',
    text: 'text-emerald-200',
    label: 'text-emerald-300/80',
    Icon: SAFETY_ICONS.shield,
  },
  journey: {
    ring: 'border-sky-500/25 bg-sky-500/[0.07]',
    dot: 'bg-sky-400',
    text: 'text-sky-200',
    label: 'text-sky-300/80',
    Icon: SAFETY_ICONS.journeyStart,
  },
  attention: {
    ring: 'border-amber-500/30 bg-amber-500/[0.08]',
    dot: 'bg-amber-400',
    text: 'text-amber-200',
    label: 'text-amber-300/80',
    Icon: SAFETY_ICONS.alert,
  },
  sos: {
    ring: 'border-red-500/40 bg-red-500/[0.10]',
    dot: 'bg-red-400',
    text: 'text-red-100',
    label: 'text-red-300/90',
    Icon: SAFETY_ICONS.sos,
  },
};

/** Short clock time, used for the times a traveller is actually watching. */
function fmtClockTime(value) {
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function SafetyStatusCard({ status, loading = false, error = null, onRetry }) {
  if (loading) {
    return (
      <div
        className="detectra-glass-card rounded-2xl p-8 text-center"
        aria-busy="true"
        aria-live="polite"
      >
        <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-slate-600 border-t-cyan-400" />
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Checking your safety status…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="detectra-glass-card rounded-2xl p-6 text-center" role="alert">
        <p className="text-sm text-amber-200">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 min-h-11 rounded-xl border border-slate-600 px-5 text-sm font-medium text-slate-800 dark:text-slate-200 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800"
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  if (!status) return null;

  const tone = TONES[status.tone] || TONES.safe;
  const { Icon } = tone;
  const isSos = status.tone === 'sos';
  const journey = status.source?.activeJourney;
  const event = status.source?.activeEvent;

  return (
    <section
      aria-label="Current safety status"
      aria-live="polite"
      className={`rounded-2xl border p-6 sm:p-7 ${tone.ring}`}
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black/25 ${isSos ? 'animate-pulse' : ''}`}
        >
          <Icon className={`h-6 w-6 ${tone.text}`} />
        </span>

        <div className="min-w-0 flex-1">
          <p className={`text-[11px] font-bold uppercase tracking-[0.14em] ${tone.label}`}>
            Current safety status
          </p>

          <div className="mt-1.5 flex items-center gap-2.5">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${tone.dot}`} />
            <p className={`text-xl font-bold tracking-tight sm:text-2xl ${tone.text}`}>{status.label}</p>
          </div>

          <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-200">{status.headline}</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{status.message}</p>

          {/* ACTIVE JOURNEY, in the order a traveller reads it: from, to, when,
              how, and whether we are actually seeing her position. Every value
              is the server's, and a missing one is written as "not recorded"
              rather than quietly omitted. */}
          {journey && (
            <div className="mt-4 rounded-xl border border-white/10 bg-black/25 p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600 dark:text-slate-400">
                <JourneyGlyph className="h-3.5 w-3.5" aria-hidden="true" />
                Active journey
              </p>

              {/* From -> To, with the arrow drawn rather than typed, and the
                  direction available to a screen reader. */}
              <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {journey.source?.address || 'Live location at start'}
                </span>
                <ChevronGlyph className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                <span className="sr-only">to</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {journey.destination || journey.destinationLocation?.address || 'Not set'}
                </span>
              </p>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-3">
                <div>
                  <dt className="flex items-center gap-1.5 text-slate-500">
                    <ClockGlyph className="h-3.5 w-3.5" aria-hidden="true" />
                    Expected arrival
                  </dt>
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                    {journey.expectedArrivalAt ? fmtClockTime(journey.expectedArrivalAt) : 'Not set'}
                  </dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1.5 text-slate-500">
                    {(() => {
                      const V = vehicleFor(journey.vehicleType);
                      const VehicleGlyph = V;
                      return VehicleGlyph ? <VehicleGlyph className="h-3.5 w-3.5" aria-hidden="true" /> : <UserGlyph className="h-3.5 w-3.5" aria-hidden="true" />;
                    })()}
                    Vehicle
                  </dt>
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                    {journey.vehicleLabel || 'Not recorded'}
                    {journey.vehicleNumber ? ` · ${journey.vehicleNumber}` : ''}
                  </dd>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <dt className="flex items-center gap-1.5 text-slate-500">
                    <SignalGlyph className="h-3.5 w-3.5" aria-hidden="true" />
                    Live location status
                  </dt>
                  {/* Never a bare colour or a bare "on/off": the state is
                      spelled out, and an unconfirmed position is never dressed
                      up as a live one. */}
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                    {journey.lastCheckInAt ? `Last check-in ${fmtClockTime(journey.lastCheckInAt)}` : 'No check-in yet'}
                    {journey.nextCheckInAt && journey.lastCheckInAt ? ` · next ${fmtClockTime(journey.nextCheckInAt)}` : ''}
                  </dd>
                </div>
              </dl>
            </div>
          )}
          {/* The real backend states, so the headline is always traceable. */}
          {journey && (
            <p className="mt-3 text-xs text-slate-500">
              Journey status: <span className="text-slate-600 dark:text-slate-400">{journey.status.replace(/_/g, ' ')}</span>
              {journey.destination ? ` · to ${journey.destination}` : ''}
            </p>
          )}
          {event && (
            <p className="mt-1 text-xs text-slate-500">
              Emergency status:{' '}
              <span className="text-slate-600 dark:text-slate-400">{event.status.replace(/_/g, ' ')}</span>
              {event.type ? ` · ${event.type.replace(/_/g, ' ')}` : ''}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
