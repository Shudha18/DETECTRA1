import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  BellAlertIcon, ShieldCheckIcon, ExclamationTriangleIcon,
  MapPinIcon, CheckCircleIcon, ArrowRightIcon, ArrowLeftIcon,
} from '@heroicons/react/24/outline';
import emergencyService from '../../services/emergency.service';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import StatusBadge from '../../components/common/StatusBadge';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import { describeApiError } from '../../utils/requestErrors';

const EVENT_TYPES = [
  { value: 'SOS', label: 'SOS' },
  { value: 'SILENT_SOS', label: 'Silent SOS' },
  { value: 'VOICE_SOS', label: 'Voice SOS' },
  { value: 'HARASSMENT_REPORT', label: 'Harassment Report' },
  { value: 'THREAT_REPORT', label: 'Threat Report' },
  { value: 'OTHER', label: 'Other' },
];

const TIMERS = [5, 10, 15, 30, 60, 120];
const OPEN_STATUSES = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'];
const SOS_TYPES = ['SOS', 'SILENT_SOS', 'VOICE_SOS'];
// A journey is attachable to an SOS only while it is genuinely in progress.
const ACTIVE_JOURNEY_STATUSES = ['ACTIVE', 'ON_TRACK', 'CHECKED_IN', 'DELAYED', 'USER_FEELS_UNSAFE'];

function formatTime(date) {
  if (!date) return '';
  const d = new Date(date);
  return d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function statusLabel(status) {
  if (!status) return '';
  if (status === 'TRIGGERED') return 'Active — awaiting authorized responder';
  if (status === 'CONFIRMED') return 'Active — confirmed';
  if (status === 'ACKNOWLEDGED') return 'Acknowledged — response in progress';
  if (status === 'RESPONDING') return 'Responder on the way';
  if (status === 'ESCALATED') return 'Escalated for response';
  if (status === 'SAFE') return 'You confirmed you are safe';
  if (status === 'RESOLVED') return 'Officially resolved';
  if (status === 'CANCELLED') return 'Cancelled';
  return status;
}

export default function SOSPage() {
  const navigate = useNavigate();

  const [phase, setPhase] = useState('form'); // form | confirm | success
  const [activeSos, setActiveSos] = useState(null);
  const [activeJourney, setActiveJourney] = useState(null);
  const [checkingActive, setCheckingActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [captured, setCaptured] = useState(null);
  const [locationFailed, setLocationFailed] = useState(false);
  const [form, setForm] = useState({
    type: 'SOS',
    description: '',
    timerWindowMinutes: 30,
    anonymous: false,
    shareLocation: true,
    locationRestricted: false,
  });

  const openingRef = useRef(false);

  const set = (key, val) => setForm((f) => {
      const next = { ...f, [key]: val };
      // The two location choices contradict each other: you cannot both share
      // your position with responders and ask for it to stay restricted. Ticking
      // "restrict" therefore turns sharing off, and unticking it hands the
      // decision back to the share toggle, so the form can never submit a
      // request the server would have to silently reinterpret.
      if (key === 'locationRestricted' && val) next.shareLocation = false;
      if (key === 'shareLocation' && val) next.locationRestricted = false;
      return next;
    });

  /* Real backend check: is there already an open SOS on this account? */
  const loadActiveSos = useCallback(async () => {
    try {
      const res = await emergencyService.listMyEvents({ page: 1, limit: 50 });
      const events = res?.data?.data?.events || [];
      const open = events.find((e) => SOS_TYPES.includes(e.type) && OPEN_STATUSES.includes(e.status));
      setActiveSos(open || null);
    } catch {
      // A failed check must never block raising a genuine emergency.
      setActiveSos(null);
    } finally {
      setCheckingActive(false);
    }
  }, []);

  useEffect(() => { loadActiveSos(); }, [loadActiveSos]);

  /**
   * An SOS raised from inside a journey should carry that journey, so the
   * responder queue can show where she was heading and in what vehicle
   * instead of an isolated emergency with no context.
   *
   * Read-only and owner-scoped: the backend filters by the authenticated user
   * and silently drops any journey id it does not own, so a crafted request
   * cannot attach somebody else's journey to an SOS.
   */
  useEffect(() => {
    let cancelled = false;
    emergencyService
      .listJourneys({ page: 1, limit: 20 })
      .then((res) => {
        if (cancelled) return;
        const journeys = res?.data?.data?.journeys || [];
        const open = journeys.find((j) => ACTIVE_JOURNEY_STATUSES.includes(j.status));
        setActiveJourney(open || null);
      })
      .catch(() => {
        // Not being able to find the journey must never block a real SOS; the
        // alert is simply raised without the journey context.
      });
    return () => { cancelled = true; };
  }, []);

  const capturePosition = () =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy || undefined }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
      );
    });

  const openConfirm = async () => {
    if (openingRef.current || submitting) return;
    openingRef.current = true;
    setError('');
    if (form.shareLocation && !captured && !locationFailed) {
      setLocating(true);
      const coords = await capturePosition();
      if (coords) setCaptured({ ...coords, at: new Date() });
      else setLocationFailed(true);
      setLocating(false);
    }
    setPhase('confirm');
    openingRef.current = false;
  };

  const closeConfirm = () => {
    setError('');
    setPhase('form');
  };

  const confirmSos = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const coords = form.shareLocation ? captured : null;
      const res = await emergencyService.triggerEvent({
        type: form.type,
        description: form.description.trim() || undefined,
        source: 'SOS Button',
        timerWindowMinutes: Number(form.timerWindowMinutes) || 30,
        anonymous: Boolean(form.anonymous),
        shareLocation: Boolean(form.shareLocation && coords),
        locationRestricted: Boolean(form.locationRestricted),
        location: coords ? { lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy } : undefined,
        // Links the SOS to the journey the woman was travelling on, so the
        // responder sees the destination and vehicle alongside the emergency.
        relatedJourneys: activeJourney ? [activeJourney.journeyId] : undefined,
      });
      setResult(res?.data?.data || res?.data);
      setPhase('success');
    } catch (err) {
      setError(describeApiError(err, 'Unable to raise SOS. Please try again.'));
      setPhase('form');
    } finally {
      setSubmitting(false);
    }
  };

  const locationNote = () => {
    if (form.locationRestricted) return 'Location sharing is restricted for this event. Responders will not see your position.';
    if (!form.shareLocation) return 'Location will not be shared with this event.';
    if (captured) return `Location captured (accuracy ${Math.round(captured.accuracy || 0)} m).`;
    if (locationFailed) return 'Location is unavailable. You can still raise an SOS without a location.';
    return 'Location will be captured when you confirm.';
  };

  if (checkingActive) {
    return (
      <WomenSafetyPageShell
        title={<span className="flex items-center gap-2"><BellAlertIcon className="h-6 w-6 text-red-400" /> Raise SOS</span>}
        badge="Women Safety"
        crumb="Raise SOS"
      >
        <div className="flex justify-center py-20"><LoadingSpinner small message="Checking for an active SOS..." /></div>
      </WomenSafetyPageShell>
    );
  }

  /* Active SOS protection (Step 12): an open SOS on this account is shown with a
     single clear path to the existing event instead of a fresh creation form. */
  if (activeSos && phase === 'form') {
    return (
      <WomenSafetyPageShell
        title={<span className="flex items-center gap-2"><BellAlertIcon className="h-6 w-6 text-red-400" /> Raise SOS</span>}
        badge="Women Safety"
        description="Secure anonymous assistance · Reviewed by authorized response teams"
        crumb="Raise SOS"
      >
        <div className="detectra-card p-8 sm:p-10 bg-gradient-to-br from-red-950/20 to-slate-900/50 border-red-500/30">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-3 rounded-xl bg-red-900/30">
              <ExclamationTriangleIcon className="h-7 w-7 text-red-400" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">You already have an active SOS</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                An SOS for this account is still open and requires attention before a new one is raised.
              </p>
            </div>
          </div>

          <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
              <dt className="text-slate-500 mb-1">Type</dt>
              <dd className="text-slate-800 dark:text-slate-200 font-medium">{activeSos.type?.replace(/_/g, ' ')}</dd>
            </div>
            <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
              <dt className="text-slate-500 mb-1">Status</dt>
              <dd><StatusBadge status={activeSos.status} /></dd>
            </div>
            <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
              <dt className="text-slate-500 mb-1">Raised</dt>
              <dd className="text-slate-800 dark:text-slate-200 font-medium">{formatTime(activeSos.createdAt)}</dd>
            </div>
            <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
              <dt className="text-slate-500 mb-1">Location</dt>
              <dd className="text-slate-800 dark:text-slate-200 font-medium">{activeSos.locationShared ? 'Shared with responders' : 'Not shared'}</dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to={`/safety/emergency/${activeSos.eventId}`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-semibold transition-colors"
            >
              View Active SOS <ArrowRightIcon className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => navigate('/safety')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 text-sm font-medium border border-slate-300 dark:border-slate-700/40 transition-colors"
            >
              Return to Safety Home
            </button>
          </div>

          <button
            type="button"
            onClick={() => { setActiveSos(null); }}
            className="mt-6 text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2"
          >
            I understand — allow raising a new SOS anyway
          </button>
        </div>
      </WomenSafetyPageShell>
    );
  }

  return (
    <WomenSafetyPageShell
      title={<span className="flex items-center gap-2"><BellAlertIcon className="h-6 w-6 text-red-400" /> Raise Emergency SOS</span>}
      badge="Women Safety"
      description="Use SOS when you need immediate safety assistance."
      crumb="Raise SOS"
    >
      {phase === 'success' && result ? (
        <SosSuccessView result={result} sharedLocation={Boolean(form.shareLocation && captured)} capturedAt={captured?.at} locationUnavailable={Boolean(form.shareLocation && !captured)} />
      ) : (
        <>
          <div className="detectra-card p-6 sm:p-8 bg-gradient-to-br from-red-950/10 to-slate-900/50 border-red-500/20 mb-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-3 rounded-xl bg-red-900/30">
                <ShieldCheckIcon className="h-6 w-6 text-red-400" />
              </div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">What raising an SOS does</p>
            </div>
            <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <li className="flex gap-2"><span className="text-slate-600">1.</span> Your incident type, optional message and current location (only if you allow it) become available to authorized Safety Responders in the Detectra response queue.</li>
              <li className="flex gap-2"><span className="text-slate-600">2.</span> A real emergency record is created and appears in the Emergency Feed and Safety Home.</li>
              <li className="flex gap-2"><span className="text-slate-600">3.</span> Responders acknowledge, respond, escalate or resolve it from the response board.</li>
              <li className="flex gap-2"><span className="text-slate-600">4.</span> You can confirm you are safe from the event detail page — separate from official resolution.</li>
            </ul>
          </div>

          <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-5">Incident details</h2>

            {error && (
              <div role="alert" className="mb-5 rounded-xl p-4 text-sm bg-red-950/30 border border-red-800/40 text-red-300">
                <ExclamationTriangleIcon className="h-4 w-4 inline mr-2 -mt-0.5" />
                {error}
              </div>
            )}

            <form onSubmit={(e) => e.preventDefault()} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="sos-type" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Emergency type</label>
                  <select
                    id="sos-type"
                    value={form.type}
                    onChange={(e) => set('type', e.target.value)}
                    className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  >
                    {EVENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="sos-timer" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Safety timer window (minutes)</label>
                  <select
                    id="sos-timer"
                    value={form.timerWindowMinutes}
                    onChange={(e) => set('timerWindowMinutes', Number(e.target.value))}
                    className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  >
                    {TIMERS.map((m) => <option key={m} value={m}>{m} minutes</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="sos-desc" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Message (optional)</label>
                <textarea
                  id="sos-desc"
                  value={form.description}
                  onChange={(e) => set('description', e.target.value)}
                  rows={3}
                  maxLength={5000}
                  placeholder="What is happening? (optional)"
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-slate-800 dark:text-slate-200 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent placeholder-slate-600"
                />
              </div>

              <div className="bg-white/60 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
                <div className="flex items-start gap-2.5">
                  <MapPinIcon className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Location</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{locationNote()}</p>
                    {captured && (
                      <p className="text-[11px] text-slate-600 mt-1">Captured {formatTime(captured.at)} — {captured.lat.toFixed(5)}, {captured.lng.toFixed(5)} (accuracy {Math.round(captured.accuracy || 0)} m). Only authorized responders can see it.</p>
                    )}
                    {locationFailed && (
                      <p className="text-[11px] text-amber-400 mt-1">No fabricated location is used. Your SOS is raised without coordinates.</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-5 text-xs text-slate-700 dark:text-slate-300">
                <Toggle checked={form.shareLocation} onChange={(v) => set('shareLocation', v)} label="Share current location" />
                <Toggle checked={form.locationRestricted} onChange={(v) => set('locationRestricted', v)} label="Restrict location sharing (sensitive environment)" />
                <Toggle checked={form.anonymous} onChange={(v) => set('anonymous', v)} label="Submit anonymously" />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={openConfirm}
                  disabled={submitting || locating}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-bold transition-colors"
                >
                  {locating ? <LoadingSpinner small message="Locating..." /> : <BellAlertIcon className="h-4 w-4" />}
                  {locating ? 'Capturing location...' : 'Raise SOS'}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/safety')}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 text-sm font-medium border border-slate-300 dark:border-slate-700/40 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </>
      )}

      {phase === 'confirm' && (
        <SosConfirmDialog
          form={form}
          locationNote={locationNote()}
          captured={captured}
          submitting={submitting}
          onConfirm={confirmSos}
          onClose={closeConfirm}
        />
      )}
    </WomenSafetyPageShell>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 select-none"
    >
      <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${checked ? 'bg-indigo-600' : 'bg-slate-700'}`}>
        <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${checked ? 'translate-x-4' : 'translate-x-0.5'}`} />
      </span>
      {label}
    </button>
  );
}

/* Isolated confirmation overlay. Only rendered during the confirm step; Cancel /
   Escape restores the form and never covers the rest of the application. */
function SosConfirmDialog({ form, locationNote: note, captured, submitting, onConfirm, onClose }) {
  const handleCancel = () => {
    if (submitting) return;
    onClose();
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') handleCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitting]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-confirm-title"
    >
      <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={handleCancel} />
      <div className="relative w-full max-w-md detectra-card bg-white/95 dark:bg-slate-900/95 border-red-500/30 p-6 sm:p-8">
        <p id="sos-confirm-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
          Are you sure you want to raise an SOS?
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">
          Your safety event will be shared with authorized responders.
        </p>

        <dl className="mt-5 space-y-2.5 text-xs">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Type</dt>
            <dd className="text-slate-800 dark:text-slate-200 text-right">{form.type.replace(/_/g, ' ')}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Safety timer</dt>
            <dd className="text-slate-800 dark:text-slate-200 text-right">{form.timerWindowMinutes} min</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Anonymous</dt>
            <dd className="text-slate-800 dark:text-slate-200 text-right">{form.anonymous ? 'Yes' : 'No'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Location</dt>
            <dd className="text-slate-800 dark:text-slate-200 text-right max-w-[55%]">{note}</dd>
          </div>
          {form.description && (
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Message</dt>
              <dd className="text-slate-800 dark:text-slate-200 text-right max-w-[55%] line-clamp-2">{form.description}</dd>
            </div>
          )}
        </dl>

        {captured && (
          <p className="mt-3 text-[11px] text-slate-500">
            Exact coordinates are sent only on confirmation. No location is stored unless shared.
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse sm:flex-row gap-3">
          <button
            type="button"
            onClick={handleCancel}
            disabled={submitting}
            className="flex-1 px-5 py-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 text-sm font-medium border border-slate-300 dark:border-slate-700/40 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            autoFocus
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-bold transition-colors"
          >
            {submitting ? <LoadingSpinner small message="Raising SOS..." /> : <BellAlertIcon className="h-4 w-4" />}
            {submitting ? 'Processing...' : 'Confirm SOS'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* Post-creation state (Step 11): refresh the reference here is intentionally not
   auto-navigated; the user chooses View Emergency / Return to Safety Home. */
function SosSuccessView({ result, sharedLocation, capturedAt, locationUnavailable }) {
  const navigate = useNavigate();
  const responseStatus =
    result.status === 'ESCALATED' ? 'Escalated for response'
      : result.status === 'RESPONDING' ? 'Responder on the way'
        : result.status === 'ACKNOWLEDGED' ? 'Acknowledged — response in progress'
          : result.responder ? 'Responder assigned'
            : 'Awaiting authorized responder';

  return (
    <div className="detectra-card p-8 sm:p-10 bg-gradient-to-br from-emerald-950/20 to-slate-900/50 border-emerald-500/30">
      <div className="flex items-center gap-3 mb-5">
        <div className="p-3 rounded-xl bg-emerald-900/30">
          <CheckCircleIcon className="h-7 w-7 text-emerald-400" />
        </div>
        <div>
          <p className="text-sm font-bold text-emerald-300 tracking-wide">SOS ACTIVE — alert registered</p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Your emergency alert is recorded and is now available to authorized Safety Responders in
            the Detectra response queue.
          </p>
          <p className="text-[11px] text-amber-200/80 mt-1">
            Detectra does not contact the police or any emergency service. If you are in danger,
            please also call your local emergency number.
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
          <dt className="text-slate-500 mb-1">Status</dt>
          <dd><StatusBadge status={result.status} /> <span className="text-slate-700 dark:text-slate-300 ml-1">{statusLabel(result.status)}</span></dd>
        </div>
        <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
          <dt className="text-slate-500 mb-1">Created</dt>
          <dd className="text-slate-800 dark:text-slate-200 font-medium">{formatTime(result.createdAt)}</dd>
        </div>
        <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
          <dt className="text-slate-500 mb-1">Reference</dt>
          <dd className="text-slate-800 dark:text-slate-200 font-medium break-all">{result.eventId}</dd>
        </div>
        <div className="bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
          <dt className="text-slate-500 mb-1">Location</dt>
          <dd className="text-slate-800 dark:text-slate-200 font-medium">
            {sharedLocation && result.locationShared
              ? `Last known location captured ${capturedAt ? formatTime(capturedAt) : '(captured)'}.`
              : locationUnavailable
                ? 'Location is unavailable. SOS raised without coordinates.'
                : 'Location not shared.'}
          </dd>
        </div>
        <div className="sm:col-span-2 bg-white dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-xl p-4">
          <dt className="text-slate-500 mb-1">Response</dt>
          <dd className="text-slate-800 dark:text-slate-200 font-medium">
            <ShieldCheckIcon className="h-4 w-4 inline mr-1 -mt-0.5 text-indigo-400" />
            {responseStatus}
          </dd>
        </div>
      </dl>

      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          to={`/safety/emergency/${result.eventId}`}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors"
        >
          View Emergency <ArrowRightIcon className="h-4 w-4" />
        </Link>
        <button
          type="button"
          onClick={() => navigate('/safety')}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 text-sm font-medium border border-slate-300 dark:border-slate-700/40 transition-colors"
        >
          <ArrowLeftIcon className="h-4 w-4" /> Return to Safety Home
        </button>
      </div>
    </div>
  );
}