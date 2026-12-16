import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { SAFETY_ICONS } from '../../components/safety/safetyIcons';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import SafetyStatusCard from '../../components/safety/SafetyStatusCard';
import SafetyHowItWorks from '../../components/safety/SafetyHowItWorks';
import SafetyPrivacyNotice from '../../components/safety/SafetyPrivacyNotice';
import SafetyActionButton from '../../components/safety/SafetyActionButton';
import MovementStatusPanel from '../../components/safety/MovementStatusPanel';
import OfficialContactsPanel from '../../components/safety/OfficialContactsPanel';
import safetyProfileService from '../../services/safetyProfile.service';
import emergencyService from '../../services/emergency.service';
import useAuth from '../../hooks/useAuth';

const ShieldGlyph = SAFETY_ICONS.shield;
const JourneyGlyph = SAFETY_ICONS.journeyStart;
const SafeGlyph = SAFETY_ICONS.checkCircle;
const UnsafeGlyph = SAFETY_ICONS.alert;
const SosGlyph = SAFETY_ICONS.sos;
const MapPinGlyph = SAFETY_ICONS.mapPin;

/**
 * Women Safety Home — the first screen after setup.
 *
 * Intentionally the SIMPLEST screen in the product. No case numbers, no
 * workflow states, no RBAC language, no investigation chrome. Four things only:
 * a greeting, a status card, one primary action and three safety actions.
 *
 * Status is not computed here. It comes from GET /safety-profile/safety-status,
 * which derives it on the server from real SafeJourney / EmergencyEvent states.
 *
 * The three secondary actions act on the real journey the server reports:
 *   "I'm Safe"      completes an active journey; with no journey running it
 *                   simply confirms the current SAFE state and says so.
 *   "I Feel Unsafe" reports against the active journey (or opens SOS when
 *                   there is none). It always asks first, because it can raise
 *                   a real HIGH-priority emergency event.
 *   "Emergency/SOS" hands off to the existing SOS screen.
 */
export default function WomenSafetyHomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const [status, setStatus] = useState(null);
  const [movement, setMovement] = useState(null);
  const [official, setOfficial] = useState(null);
  const [movementError, setMovementError] = useState(null);
  const [officialError, setOfficialError] = useState(null);
  const [setupComplete, setSetupComplete] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyAction, setBusyAction] = useState(null);
  const [message, setMessage] = useState(null);
  const [confirmUnsafe, setConfirmUnsafe] = useState(false);
  // Set when a WOMEN_USER follows a bookmarked internal URL and is bounced back
  // here by <InternalRoute>. Explained plainly, because a silent redirect off a
  // page she expected to be open looks like a bug.
  const [redirected, setRedirected] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await safetyProfileService.getSafetyStatus();
      setStatus(res.data?.data || null);
    } catch (err) {
      setError(err.response?.data?.message || 'We could not load your safety status.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Location sharing state and the DETECTRA-side contacts are separate reads so
  // that a failure in one does not blank the whole home screen. The safety
  // status above is the thing that must never go missing; these two are context.
  const loadMovement = useCallback(async () => {
    setMovementError(null);
    try {
      const res = await safetyProfileService.getMyMovement();
      setMovement(res.data?.data || null);
    } catch (err) {
      setMovement(null);
      setMovementError(
        err.response?.data?.message || 'We could not confirm whether your location is being shared.'
      );
    }
  }, []);

  const loadOfficial = useCallback(async () => {
    setOfficialError(null);
    try {
      const res = await safetyProfileService.getOfficialContacts();
      setOfficial(res.data?.data || null);
    } catch (err) {
      setOfficial(null);
      setOfficialError(err.response?.data?.message || 'We could not load the contact details.');
    }
  }, []);

  useEffect(() => {
    const from = location.state?.redirectedFrom;
    if (from) {
      setRedirected(from);
      // Clear it so a later visit to this page does not repeat the notice.
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  // Someone who has not finished first-time setup is offered a resume link
  // rather than being dropped into a home screen that cannot work yet.
  useEffect(() => {
    let active = true;
    safetyProfileService
      .getOnboarding()
      .then((res) => {
        if (active) setSetupComplete(Boolean(res.data?.data?.completed));
      })
      .catch(() => {
        // If we cannot tell, assume setup is done and let the status card speak.
        if (active) setSetupComplete(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // Only meaningful once first-time setup is genuinely finished.
    if (!setupComplete) return undefined;
    load();
    loadMovement();
    // Safety status is time-sensitive, so refresh it periodically while the
    // screen is open. This is a read of her own data, not a location ping.
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load, loadMovement, setupComplete]);

  // The contact details are configuration, not live state, so they are fetched
  // once rather than polled.
  useEffect(() => {
    loadOfficial();
  }, [loadOfficial]);

  const activeJourney = status?.source?.activeJourney || null;
  const hasActiveEvent = Boolean(status?.source?.activeEvent);

  const handleImSafe = useCallback(async () => {
    setMessage(null);
    if (!activeJourney) {
      setMessage('You have no journey running, so there is nothing to close. You are marked as safe.');
      return;
    }
    setBusyAction('safe');
    try {
      await emergencyService.completeJourney(activeJourney.journeyId);
      setMessage('Journey closed. Glad you reached safely.');
      await load();
    } catch (err) {
      setMessage(err.response?.data?.message || 'We could not close your journey.');
    } finally {
      setBusyAction(null);
    }
  }, [activeJourney, load]);

  const handleUnsafe = useCallback(async () => {
    if (!activeJourney) {
      // No journey to annotate — send her to the emergency screen instead of
      // silently doing nothing.
      navigate('/women-safety/sos');
      return;
    }
    setBusyAction('unsafe');
    try {
      await emergencyService.reportUnsafe(activeJourney.journeyId, {});
      setMessage('Reported. If you are in danger, use SOS now — do not wait for a reply.');
      setConfirmUnsafe(false);
      await load();
    } catch (err) {
      setMessage(err.response?.data?.message || 'We could not send that report. Please use SOS.');
    } finally {
      setBusyAction(null);
    }
  }, [activeJourney, load, navigate]);

  const firstName = (user?.name || '').trim().split(/\s+/)[0] || 'there';

  // Someone who has not finished first-time setup is offered a resume link
  // rather than being dropped into a home screen that cannot work yet. This
  // sits after every hook so hook order is stable across renders.
  if (!setupComplete) {
    return (
      <WomenSafetyPageShell title="Women Safety" crumb="Women Safety">
        <section className="detectra-glass-card rounded-2xl p-6 sm:p-7">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Finish setting up your safety profile</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            You still need to add your home address and one emergency contact before you can start a
            Safe Journey. It takes about a minute.
          </p>
          <button
            type="button"
            onClick={() => navigate('/women-safety/setup')}
            className="detectra-btn-primary mt-6 inline-flex min-h-[56px] w-full items-center justify-center rounded-xl px-6 text-base font-semibold text-white"
          >
            Continue setup
          </button>
        </section>
        <SafetyPrivacyNotice className="mt-6" />
      </WomenSafetyPageShell>
    );
  }

  return (
    <WomenSafetyPageShell
      title="Women Safety"
      description="Your personal safety dashboard."
      crumb="Women Safety"
    >
      {/* Greeting. The tagline is the promise the screen is built on, so it
          sits with the greeting rather than being buried in help text. */}
      <header className="mb-5">
        {redirected && (
          <p
            role="status"
            className="mb-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-4 py-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300"
          >
            That page is part of DETECTRA&rsquo;s internal system, not your personal safety service, so
            you are back here. Your own safety tools are the tabs below.
          </p>
        )}
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          Hi, {firstName} <span aria-hidden="true">👋</span>
        </h2>
        <p className="mt-1.5 text-base text-slate-700 dark:text-slate-300">You&rsquo;re in control of your journey.</p>
      </header>

      {/* Status */}
      <SafetyStatusCard status={status} loading={loading} error={error} onRetry={load} />

      {hasActiveEvent && (
        <p className="mt-3 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
          An emergency is active. If you need to update responders, open the emergency screen.
        </p>
      )}

      {/* Whether her location is being shared, and who to call. Both sit directly
          under the status so the two questions a woman actually has — "is
          DETECTRA watching me" and "who do I call" — are answered without
          scrolling past the action buttons. */}
      <div className="mt-4 space-y-3">
        <MovementStatusPanel
          movement={movement}
          loading={loading}
          error={movementError}
          onRetry={loadMovement}
        />
        <OfficialContactsPanel
          contacts={official}
          loading={false}
          error={officialError}
          onRetry={loadOfficial}
        />
      </div>

      {/* The three safety actions, ABOVE the start-journey CTA. On a phone the
          order of this screen is the order of urgency: the two seconds she may
          need are the two seconds after deciding she needs help, so those
          controls must not sit below a 60px button she has to scroll past. */}
      <section aria-labelledby="home-safety-actions" className="mt-6 space-y-3">
        <h2 id="home-safety-actions" className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          If you need help
        </h2>

        <SafetyActionButton
          icon={SafeGlyph}
          title="I'm Safe"
          description={
            activeJourney ? 'Close your journey — you have arrived.' : 'No journey is running right now.'
          }
          variant="safe"
          disabled={busyAction === 'safe'}
          onClick={handleImSafe}
        />

        {confirmUnsafe ? (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/[0.07] p-5">
            <p className="text-sm font-semibold text-amber-100">Send an “I feel unsafe” report?</p>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-100/70">
              This tells the safety team you need help. If you are in immediate danger, use SOS
              instead — it alerts responders straight away.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={handleUnsafe}
                disabled={busyAction === 'unsafe'}
                className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-amber-500/50 bg-amber-500/15 px-5 text-sm font-semibold text-amber-100 disabled:opacity-50"
              >
                {busyAction === 'unsafe' ? 'Sending…' : 'Yes, send it'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmUnsafe(false)}
                className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-slate-600 px-5 text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <SafetyActionButton
            icon={UnsafeGlyph}
            title="I Feel Unsafe"
            description="Tell us you need help before it becomes an emergency."
            variant="caution"
            onClick={() => setConfirmUnsafe(true)}
          />
        )}

        <SafetyActionButton
          icon={SosGlyph}
          title="SOS"
          description="Alert the safety response team immediately."
          variant="emergency"
          onClick={() => navigate('/women-safety/sos')}
        />
      </section>

      {/* Start Journey, below the help controls for the reason above. */}
      <div className="mt-6">
        <section
          aria-label="Start a safe journey"
          className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-cyan-500/[0.10] to-slate-900/40 p-6 sm:p-7"
        >
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15"
            >
              <ShieldGlyph className="h-6 w-6 text-cyan-300" />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Start a Safe Journey</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                Tell us where you&rsquo;re going and we&rsquo;ll help monitor your journey.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/women-safety/journey')}
            className="detectra-btn-primary mt-5 inline-flex min-h-[60px] w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-bold text-white"
          >
            <JourneyGlyph className="h-5 w-5" aria-hidden="true" />
            Start Safe Journey
          </button>

          {activeJourney && (
            <p className="mt-3 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
              <MapPinGlyph className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                You already have a journey running
                {activeJourney.destination ? ` to ${activeJourney.destination}` : ''}. Open it to
                check in, close it, or ask for help.
              </span>
            </p>
          )}
        </section>
      </div>

      {message && (
        <p
          role="status"
          className="mt-5 rounded-xl border border-cyan-600/30 bg-cyan-900/15 px-4 py-3 text-sm text-cyan-100"
        >
          {message}
        </p>
      )}

      {/* Education + privacy */}
      <div className="mt-6 space-y-4">
        <SafetyHowItWorks />
        <SafetyPrivacyNotice />
      </div>
    </WomenSafetyPageShell>
  );
}
