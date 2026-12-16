import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftIcon } from '@heroicons/react/24/outline';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import SafetyPrivacyNotice from '../../components/safety/SafetyPrivacyNotice';
import StatusBadge from '../../components/common/StatusBadge';
import JourneyStartWizard from '../../components/safety/JourneyStartWizard';
import JourneyActivePanel from '../../components/safety/JourneyActivePanel';
import { SafetyAlertActive } from '../../components/safety/JourneySafetyActions';
import { JourneyCompletedSummary } from '../../components/safety/JourneyCompletion';
import useDeviceLocation from '../../hooks/useDeviceLocation';
import useJourneyLocationTracking from '../../hooks/useJourneyLocationTracking';
import SafetyMapPanel from '../../components/safety/SafetyMapPanel';
import emergencyService from '../../services/emergency.service';

/**
 * Start and monitor a Safe Journey.
 *
 * The existing safe-journey backend is reused unchanged: it already owns the
 * whole lifecycle (POST /safe-journeys, /check-in, /unsafe, /complete) along
 * with the delayed and missed-check-in evaluation. This page only presents it,
 * in the order a traveler thinks about the trip: starting point, destination,
 * travel details, then a review she has to confirm.
 *
 * Two things it deliberately does not do: it never substitutes coordinates for
 * a failed location request, and it never decides on her behalf that she is
 * safe or unsafe. Reporting, checking in, completing and SOS are all actions
 * she takes herself.
 */

const ACTIVE_STATUSES = ['ACTIVE', 'ON_TRACK', 'CHECKED_IN', 'DELAYED', 'USER_FEELS_UNSAFE'];

function fmtTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function WomenSafetyJourneyPage() {
  const navigate = useNavigate();

  const [journeys, setJourneys] = useState([]);
  const [options, setOptions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState(null);
  const [alertResult, setAlertResult] = useState(null);
  // The journey she just completed, held so the confirmation screen can show
  // the real record instead of a client-side guess at it.
  const [completedJourney, setCompletedJourney] = useState(null);
  const activeJourney = useMemo(
    () => journeys.find((j) => ACTIVE_STATUSES.includes(j.status)) || null,
    [journeys]
  );

  const checkInLoc = useDeviceLocation();

  // Live updates, only while a journey is genuinely active. The hook clears its
  // watcher on completion, on unmount and whenever the journey changes, so no
  // position is requested after she has arrived.
  const { state: trackingState, updatesSent } = useJourneyLocationTracking({
    journeyId: activeJourney?.journeyId || null,
    enabled: Boolean(activeJourney?.journeyId),
  });

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await emergencyService.listJourneys({ page: 1, limit: 20 });
      const payload = res.data?.data || {};
      const list = Array.isArray(payload.journeys) ? payload.journeys : [];
      setJourneys(list);
      // Rebuild the post-alert view from the server, so a reload or a shared
      // link cannot make a raised alert disappear from her screen.
      const active = list.find((j) => ACTIVE_STATUSES.includes(j.status)) || null;
      if (active && active.status === 'USER_FEELS_UNSAFE' && active.emergencyEventId) {
        setAlertResult((prev) => prev || {
          ...active,
          emergencyEvent: {
            eventId: active.emergencyEventId,
            createdAt: active.unsafeAt || active.lastCheckInAt,
          },
        });
      }
    } catch (err) {
      setError(err.response?.data?.message || 'We could not load your journeys.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // The vehicle list and the destination-search capability are read from the
  // server so this page can never offer a vehicle the API would reject, or
  // imply a map search that is not switched on.
  useEffect(() => {
    let cancelled = false;
    emergencyService
      .journeyOptions()
      .then((res) => {
        if (!cancelled) setOptions(res.data?.data || null);
      })
      .catch(() => {
        // Non-fatal: the wizard falls back to a minimal list and manual entry.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pastJourneys = useMemo(
    () => journeys.filter((j) => !ACTIVE_STATUSES.includes(j.status)).slice(0, 5),
    [journeys]
  );
  const vehicles = options?.vehicleTypes || [];

  /* ------------------------------- start ------------------------------- */
  const handleStart = async (payload) => {
    setStartError(null);
    setBusy(true);
    try {
      await emergencyService.startJourney(payload);
      await load();
    } catch (err) {
      // 409 means she already has a journey running; showing the real state is
      // more useful than a generic failure.
      if (err.response?.status === 409) {
        await load();
        setStartError(err.response?.data?.message || 'You already have a journey in progress.');
      } else {
        setStartError(err.response?.data?.message || 'We could not start your journey.');
      }
    } finally {
      setBusy(false);
    }
  };

  /* ------------------------------ actions ------------------------------ */
  const handleCheckIn = async () => {
    if (!activeJourney) return;
    setBusy(true);
    setMessage(null);
    try {
      // Attach the position only if a real one is actually available now.
      const position = checkInLoc.isLive ? checkInLoc.position : await checkInLoc.request();
      await emergencyService.checkInJourney(
        activeJourney.journeyId,
        position
          ? {
              lat: position.lat,
              lng: position.lng,
              // Quality travels with the fix, so a responder reading the last
              // known position can see how good it was.
              accuracy: position.accuracy,
              capturedAt: position.capturedAt,
            }
          : {}
      );
      checkInLoc.reset();
      setMessage('Checked in. Your safety team knows you are on the way.');
      await load();
    } catch (err) {
      setMessage(err.response?.data?.message || 'We could not record your check-in.');
    } finally {
      setBusy(false);
    }
  };

  // "I'm still travelling." The new expected arrival is computed on the server
  // from her own journey length, so the message quotes what the server
  // actually decided rather than predicting it on the client.
  const handleStillTravelling = async (payload = {}) => {
    if (!activeJourney) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await emergencyService.stillTravelling(activeJourney.journeyId, payload);
      const updated = res.data?.data || null;
      setMessage(
        updated?.expectedArrivalAt
          ? `Noted. Your expected arrival is now ${new Date(updated.expectedArrivalAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
          : 'Noted. Your expected arrival time has been updated.'
      );
      await load();
    } catch (err) {
      setMessage(err.response?.data?.message || 'We could not update your expected arrival time.');
    } finally {
      setBusy(false);
    }
  };

  /**
   * "I reached safely."
   *
   * The completed journey is held in state and shown as a summary rather than
   * letting the list re-render underneath her, because the confirmation is the
   * answer to the question she just asked — arriving and seeing the active
   * journey vanish into a list would feel like the record was lost rather than
   * kept.
   */
  const handleComplete = async (payload = {}) => {
    if (!activeJourney) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await emergencyService.completeJourney(activeJourney.journeyId, payload);
      const completed = res.data?.data || null;
      // Monitoring is over: the position captured for the completion is dropped
      // here and no further fix is requested from this page.
      checkInLoc.reset();
      setAlertResult(null);
      setCompletedJourney(completed);
      await load();
    } catch (err) {
      // Rethrown so the dialog can show the reason and keep the retry button
      // alive. A retry is safe: completion is idempotent server-side, so a
      // request that actually succeeded but whose response was lost resolves on
      // the second attempt instead of showing her a failure.
      throw err;
    } finally {
      setBusy(false);
    }
  };

  // Location is released the moment the journey is no longer active, so nothing
  // on this page keeps asking a device for a position after she has arrived.
  useEffect(() => {
    if (!activeJourney) checkInLoc.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJourney?.journeyId]);

  const handleUnsafe = async (payload = {}) => {
    if (!activeJourney) {
      navigate('/women-safety/sos');
      return;
    }
    setBusy(true);
    try {
      const res = await emergencyService.reportUnsafe(activeJourney.journeyId, payload);
      // Kept so the screen can show the real alert state returned by the
      // backend, rather than asserting success from the click alone.
      setAlertResult(res.data?.data || null);
      setMessage(null);
      await load();
    } catch (err) {
      setMessage(err.response?.data?.message || 'We could not send that report. Please use SOS.');
    } finally {
      setBusy(false);
    }
  };

  /* ------------------------------- render ------------------------------ */
  return (
    <WomenSafetyPageShell
      title={
        completedJourney ? 'Journey completed'
          : activeJourney ? 'Your journey'
          : 'Start a Safe Journey'
      }
      description={
        completedJourney
          ? 'A record of the trip you just finished.'
          : activeJourney
            ? 'We are watching this trip until you tell us you have arrived.'
            : 'Four short steps: where you are, where you are going, how you are travelling, then start.'
      }
      crumb="Women Safety"
    >
      <button
        type="button"
        onClick={() => navigate('/women-safety/home')}
        className="mb-5 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400 transition-colors hover:text-slate-800 dark:hover:text-slate-200"
      >
        <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
        Back to Women Safety Home
      </button>

      {error && (
        <p role="alert" className="mb-5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mb-5 rounded-xl border border-cyan-600/30 bg-cyan-900/15 px-4 py-3 text-sm text-cyan-100">
          {message}
        </p>
      )}

      {completedJourney ? (
        <JourneyCompletedSummary
          journey={completedJourney}
          onBackHome={() => navigate('/women-safety/home')}
          // Her own history, not /safety/emergency/:id. That route is the
          // internal responder screen, so a WOMEN_USER following it was bounced
          // straight back here by <InternalRoute> with the alert silently lost.
          onViewEmergency={() => navigate('/women-safety/history')}
        />
      ) : activeJourney ? (
        alertResult ? (
          /* The alert is raised and stays visible until she dismisses it, so
             it cannot be missed by a glance at the journey screen. */
          <SafetyAlertActive
            result={alertResult}
            onViewEmergency={() => navigate('/women-safety/history')}
            onDismiss={() => setAlertResult(null)}
          />
        ) : (
          <JourneyActivePanel
            journey={activeJourney}
            vehicles={vehicles}
            onCheckIn={handleCheckIn}
            onComplete={handleComplete}
            onUnsafe={handleUnsafe}
            onStillTravelling={handleStillTravelling}
            onSos={() => navigate('/women-safety/sos')}
            busy={busy}
          />
        )
      ) : (
        <JourneyStartWizard options={options} onStart={handleStart} busy={busy} startError={startError} />
      )}

      {/* Live tracking state, shown only while a journey is running. It is the
          honest answer to "is DETECTRA following me right now?", and it
          disappears the moment the journey does. */}
      {activeJourney && !completedJourney && (
        <section aria-label="Live location" className="mt-4">
          <p className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/70 dark:bg-slate-900/50 px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                trackingState === 'active'
                  ? 'bg-emerald-400'
                  : trackingState === 'requesting'
                    ? 'animate-pulse bg-amber-400'
                    : 'bg-slate-500'
              }`}
            />
            {trackingState === 'active' ? (
              <>
                Live location sharing is on for this trip
                {updatesSent > 0 ? ` · ${updatesSent} update${updatesSent === 1 ? '' : 's'} sent` : ''}
                . It stops automatically when you finish.
              </>
            ) : trackingState === 'requesting' ? (
              'Waiting for your first location update. Allow your browser to use your location, and sharing will start on its own.'
            ) : trackingState === 'denied' ? (
              'Live location is off because your browser blocked it. You can still check in manually or use SOS.'
            ) : (
              'Live location updates are not running. You can still check in manually or use SOS.'
            )}
          </p>

          <SafetyMapPanel
            className="mt-3"
            title="Journey map"
            destination={
              activeJourney.destinationCoordinates
                ? {
                    lat: Number(activeJourney.destinationCoordinates.lat),
                    lng: Number(activeJourney.destinationCoordinates.lng),
                  }
                : null
            }
          />
        </section>
      )}

      {/* ---------------------- recent journeys ---------------------- */}
      {!loading && pastJourneys.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Recent journeys
          </h2>
          <ul className="space-y-2">
            {pastJourneys.map((j) => (
              <li
                key={j.journeyId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/60 dark:bg-slate-900/40 px-4 py-3"
              >
                <span className="min-w-0 truncate text-sm text-slate-700 dark:text-slate-300">
                  {j.destination || 'Journey without a destination'}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                  {fmtTime(j.startedAt)}
                  <StatusBadge status={j.status} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SafetyPrivacyNotice className="mt-6" />
    </WomenSafetyPageShell>
  );
}
