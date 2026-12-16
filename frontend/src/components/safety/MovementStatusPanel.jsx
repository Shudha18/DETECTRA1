import React from 'react';

/**
 * Where DETECTRA stands on sharing her location, in one sentence, plus the one
 * position it holds while a journey is in progress.
 *
 * It reads GET /safety-profile/my-movement, which the server scopes to her own
 * token and derives from the real SafeJourney record. Three properties matter
 * and all three are enforced server-side rather than here:
 *
 *   - No journey, or a journey that has ended: no coordinates at all. The
 *     response deliberately does not carry a position to render, so a stale
 *     point cannot be shown next to a completed trip.
 *   - A journey in progress: exactly one check-in, the most recent one. This is
 *     not a live GPS feed, because there is no continuous tracking in the
 *     product, and the copy never says it is. `isFresh` reports the age of that
 *     one check-in and is labelled as a timestamp.
 *   - The check-in trail itself is never sent, so this screen cannot grow into a
 *     movement history.
 */
export default function MovementStatusPanel({ movement, loading, error, onRetry }) {
  if (loading) {
    return (
      <section
        aria-labelledby="movement-heading"
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-5"
      >
        <h2 id="movement-heading" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Location sharing
        </h2>
        <p className="mt-2 text-sm text-slate-500">Checking whether a journey is running…</p>
      </section>
    );
  }

  if (error) {
    return (
      <section
        aria-labelledby="movement-heading"
        className="rounded-2xl border border-red-900/50 bg-red-950/30 p-5"
      >
        <h2 id="movement-heading" className="text-sm font-semibold text-red-200">
          Location sharing
        </h2>
        <p className="mt-2 text-sm text-red-300/90">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-lg border border-red-800/60 px-4 text-sm font-medium text-red-200 transition-colors hover:bg-red-900/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70"
          >
            Try again
          </button>
        )}
      </section>
    );
  }

  if (!movement) return null;

  const { sharing, journey, currentLocation } = movement;

  return (
    <section
      aria-labelledby="movement-heading"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="movement-heading" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Location sharing
        </h2>
        <span
          className={[
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
            sharing
              ? 'border border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
              : 'border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400',
          ].join(' ')}
        >
          {sharing ? 'Sharing during your journey' : 'Not sharing'}
        </span>
      </div>

      {/* The one sentence that matters most on this card: she is owed a plain
          answer to "is DETECTRA watching me right now". */}
      <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {sharing
          ? 'Your location is shared while this journey is running, so a responder can see where you are if you need help.'
          : journey
            ? 'This journey has ended, so DETECTRA is not sharing your location.'
            : 'You have no journey running, so DETECTRA is not sharing your location.'}
      </p>

      {journey && (
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          {journey.isConcluded ? 'Last trip' : 'Current trip'}
          {journey.destination ? ` to ${journey.destination}` : ''}
          {journey.startedAt
            ? ` · started ${new Date(journey.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
            : ''}
        </p>
      )}

      {currentLocation && (
        <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Last place you checked in
          </p>
          <p className="mt-1.5 font-mono text-sm text-slate-800 dark:text-slate-200">
            {Number(currentLocation.lat).toFixed(5)}, {Number(currentLocation.lng).toFixed(5)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {currentLocation.recordedAt
              ? `Recorded ${new Date(currentLocation.recordedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
              : 'Time not recorded'}
            {currentLocation.ageMinutes !== null && currentLocation.ageMinutes !== undefined
              ? ` · ${currentLocation.ageMinutes} min ago`
              : ''}
            {/* Deliberately worded as an age, not as "live". There is no
                continuous tracking in the product and this must not imply it. */}
            {currentLocation.isFresh
              ? ' · recent'
              : ' · this is your last check-in, not a live feed'}
          </p>
        </div>
      )}

      {movement.message && !currentLocation && (
        <p className="mt-3 text-xs leading-relaxed text-slate-500">{movement.message}</p>
      )}

      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        DETECTRA only holds your most recent check-in for a journey that is running. It does not track
        you continuously, and it does not build a history of where you have been.
      </p>
    </section>
  );
}
