import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPinIcon, ClockIcon } from '@heroicons/react/24/outline';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import SafetyMapPanel from '../../components/safety/SafetyMapPanel';
import SafetyPrivacyNotice from '../../components/safety/SafetyPrivacyNotice';
import safetyProfileService from '../../services/safetyProfile.service';
import useJourneyLocationTracking from '../../hooks/useJourneyLocationTracking';

function fmtClock(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * My Movement.
 *
 * "Movement" means exactly one thing here: HER OWN CURRENT ACTIVE JOURNEY. Not
 * every woman, not every user, not a historical location trail. The endpoint it
 * reads (GET /safety-profile/my-movement) is owner-scoped on the server by the
 * verified token, so this screen cannot show anything that is not hers even if
 * the URL or a client-supplied id were tampered with.
 *
 * Two honesty rules:
 *
 * 1. No active journey is a normal state, not a 404 and not an error. The
 *    screen says plainly that she is not sharing her location and offers one
 *    action.
 *
 * 2. The position shown is her most recent check-in on that journey, labelled
 *    with when it was taken. It is never drawn as a live GPS feed, because it
 *    is not one unless the live watcher below is actually running.
 */
export default function WomenSafetyMovementPage() {
  const navigate = useNavigate();

  const [movement, setMovement] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [trackingError, setTrackingError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await safetyProfileService.getMyMovement();
      setMovement(res.data?.data || null);
    } catch (err) {
      setMovement(null);
      setError(
        err?.response?.data?.message ||
          'We could not load your movement right now. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sharing = Boolean(movement?.sharing);
  const journey = movement?.journey || null;

  // Live updates only while she actually has an active journey that is
  // sharing. Completing or leaving the page clears the watcher.
  const { state: trackingState, supported: trackingSupported } = useJourneyLocationTracking({
    journeyId: journey?.journeyId || null,
    enabled: sharing && Boolean(journey?.journeyId),
    onError: () => setTrackingError('Live updates paused. Your journey is still active — you can check in manually.'),
  });

  // Refresh the displayed position while a live journey is running so the last
  // known time does not quietly go stale while she watches the screen.
  useEffect(() => {
    if (!sharing) return undefined;
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [sharing, load]);

  return (
    <WomenSafetyPageShell
      title="My Movement"
      description="Your own journey and location sharing."
      crumb="My Movement"
    >
      {loading ? (
        <div className="detectra-glass-card rounded-2xl p-6">
          <p className="text-sm text-slate-600 dark:text-slate-400">Checking whether you are sharing your location…</p>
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
      ) : !sharing ? (
        /* The normal state for most visits. Explicitly not an error. */
        <div className="detectra-glass-card rounded-2xl p-6 sm:p-7">
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-700/40"
            >
              <MapPinIcon className="h-6 w-6 text-slate-700 dark:text-slate-300" />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">You&rsquo;re not sharing your location</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Start a journey to turn location sharing on for that trip. DETECTRA does not track
                you at any other time.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/women-safety/journey')}
            className="detectra-btn-primary mt-6 inline-flex min-h-[56px] w-full items-center justify-center rounded-xl px-6 text-base font-semibold text-white"
          >
            Start Journey
          </button>

          {movement?.message && (
            <p className="mt-4 text-xs leading-relaxed text-slate-500">{movement.message}</p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Active journey summary */}
          <div className="detectra-glass-card rounded-2xl p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Journey in progress</h2>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Going to
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                  {journey.destination || 'No destination given'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Started
                </dt>
                <dd className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                  <ClockIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  {fmtClock(journey.startedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Expected arrival
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                  {fmtClock(journey.expectedArrivalAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Location sharing
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                  {trackingSupported && trackingState === 'active'
                    ? 'Live'
                    : trackingSupported && trackingState === 'requesting'
                      ? 'Connecting'
                      : 'On for this trip'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Last known position, honestly dated */}
          <div className="detectra-glass-card rounded-2xl p-5 sm:p-6">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Last known location</h3>
            {movement.currentLocation ? (
              <>
                <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
                  {Number.isFinite(movement.currentLocation.lat)
                    ? `${movement.currentLocation.lat.toFixed(5)}, ${Number.isFinite(
                        movement.currentLocation.lng
                      )
                        ? movement.currentLocation.lng.toFixed(5)
                        : '—'}`
                    : 'Position unavailable'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Recorded {fmtDate(movement.currentLocation.recordedAt)}
                  {Number.isFinite(movement.currentLocation.ageMinutes)
                    ? ` · ${movement.currentLocation.ageMinutes} min ago`
                    : ''}
                  {Number.isFinite(movement.currentLocation.accuracy)
                    ? ` · accurate to about ${movement.currentLocation.accuracy} m`
                    : ''}
                </p>
                {!movement.currentLocation.isFresh && (
                  <p className="mt-2 text-xs text-amber-200">
                    This is your last recorded position, not a live reading.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                No position has been recorded for this journey yet. Check in on your journey screen
                to record one.
              </p>
            )}
          </div>

          {trackingError && (
            <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
              {trackingError}
            </p>
          )}

          <SafetyMapPanel
            title="Journey map"
            currentLocation={movement.currentLocation}
            origin={journey.origin || null}
          />

          <p className="text-xs leading-relaxed text-slate-500">
            The map shows your real recorded position on OpenStreetMap. Route and distance are not
            calculated here, so DETECTRA will not estimate them.
          </p>

          <button
            type="button"
            onClick={() => navigate('/women-safety/journey')}
            className="detectra-btn-primary inline-flex min-h-[52px] w-full items-center justify-center rounded-xl px-6 text-sm font-semibold text-white"
          >
            Open journey
          </button>
        </div>
      )}

      <SafetyPrivacyNotice className="mt-6" />
    </WomenSafetyPageShell>
  );
}