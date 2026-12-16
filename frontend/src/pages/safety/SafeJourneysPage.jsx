import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MapPinIcon, PlusIcon, XMarkIcon, ExclamationTriangleIcon, ShieldExclamationIcon, ClockIcon,
} from '@heroicons/react/24/outline';
import emergencyService from '../../services/emergency.service';
import StatusBadge from '../../components/common/StatusBadge';
import WomenSafetyPageShell, { SafetyPanelState } from '../../components/safety/WomenSafetyPageShell';
import { describeApiError } from '../../utils/requestErrors';

const INTERVALS = [5, 10, 15, 30, 60, 120];
const ACTIVE = ['ACTIVE', 'ON_TRACK', 'DELAYED', 'USER_FEELS_UNSAFE', 'CHECKED_IN'];
const SOS_TYPES = ['SOS', 'SILENT_SOS', 'VOICE_SOS'];
const OPEN_STATUSES = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'];
const UNSAFE_REASONS = {
  UNSPECIFIED: 'Unspecified',
  FOLLOWED: 'I am being followed',
  RECEIVED_THREATS: 'I received threats',
  INTRUDED_PERSONAL_SPACE: 'Someone intruded my personal space',
  DRIVER_BEHAVIOR: 'Driver behaviour is concerning',
  DANGEROUS_ENVIRONMENT: 'The environment feels dangerous',
  HEALTH_EMERGENCY: 'I have a health emergency',
  OTHER: 'Other reason',
};
const VEHICLES = {
  WALK: 'Walking',
  BICYCLE: 'Bicycle',
  TWO_WHEELER: 'Two-wheeler',
  AUTO_RICKSHAW: 'Auto-rickshaw',
  CAB_PRIVATE: 'Private cab',
  TAXI_OPERATOR_APP: 'App-based taxi',
  BUS: 'Bus',
  METRO_RAIL: 'Metro / rail',
  PRIVATE_CAR: 'Private car',
  OTHER: 'Other',
};

function timeAgo(date) {
  if (!date) return '—';
  const s = Math.floor((Date.now() - new Date(date)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function fmtTime(date) {
  if (!date) return '—';
  return new Date(date).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const capturePosition = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy || undefined }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  });

const HOT_CORDS = (v) => typeof v === 'number' && Number.isFinite(v);

const lastGps = (j) => {
  const checkIn = ((j.checkIns) || []).slice().reverse().find((c) => HOT_CORDS(c.lat) && HOT_CORDS(c.lng));
  if (checkIn) return { lat: checkIn.lat, lng: checkIn.lng, at: checkIn.at };
  if (j.source && HOT_CORDS(j.source.lat) && HOT_CORDS(j.source.lng)) {
    return { lat: j.source.lat, lng: j.source.lng, at: j.startedAt };
  }
  return null;
};

const EMPTY_FORM = {
  destination: '',
  destinationMode: 'MANUAL_LOCATION',
  vehicleType: 'OTHER',
  transportMode: '',
  expectedArrivalAt: '',
  delayThresholdMinutes: 10,
  checkInIntervalMinutes: 15,
};

export default function SafeJourneysPage() {
  const navigate = useNavigate();
  const [journeys, setJourneys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [showStart, setShowStart] = useState(false);
  const [startForm, setStartForm] = useState(EMPTY_FORM);
  const [startError, setStartError] = useState('');
  const [starting, setStarting] = useState(false);
  const [checkInTarget, setCheckInTarget] = useState(null);
  const [ciForm, setCiForm] = useState({ lat: '', lng: '', address: '', automatic: false });
  const [abortTarget, setAbortTarget] = useState(null);
  const [abortReason, setAbortReason] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await emergencyService.listJourneys({ page: 1, limit: 100 });
      setJourneys(res?.data?.data?.journeys || []);
    } catch (err) {
      setError(describeApiError(err, 'Unable to load journeys.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const act = async (fn, label) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setToast(null);
    try {
      await fn();
      await load();
      setToast({ type: 'ok', msg: `${label}` });
    } catch (err) {
      setToast({ type: 'err', msg: describeApiError(err, `${label} failed.`) });
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  /* ------------------------------ start form ---------------------------- */
  const resetStart = () => { setStartForm(EMPTY_FORM); setStartError(''); };
  const setField = (key, value) => setStartForm((f) => ({ ...f, [key]: value }));

  const handleStart = async (e) => {
    e.preventDefault();
    if (starting || lock.current) return;
    if (!startForm.destination.trim()) { setStartError('Destination is required.'); return; }
    setStartError('');
    lock.current = true;
    setStarting(true);
    setToast(null);
    try {
      // The starting location always comes live from the device; typed/manual
      // start coordinates are rejected by the server.
      const pos = await capturePosition();
      if (!pos) throw new Error('Location permission is required to start a safe journey. Allow browser location access and try again.');
      const capturedAt = new Date().toISOString();
      const source = { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, capturedAt, mode: 'LIVE_LOCATION' };

      let destinationLocation;
      if (startForm.destinationMode === 'LIVE_LOCATION') {
        const destPos = await capturePosition();
        destinationLocation = destPos
          ? { lat: destPos.lat, lng: destPos.lng, accuracy: destPos.accuracy, capturedAt, mode: 'LIVE_LOCATION' }
          : { mode: 'MANUAL_LOCATION', address: startForm.destination.trim() };
      } else {
        destinationLocation = { mode: 'MANUAL_LOCATION', address: startForm.destination.trim() };
      }

      await emergencyService.startJourney({
        destination: startForm.destination.trim(),
        vehicleType: startForm.vehicleType,
        transportMode: startForm.transportMode.trim() || undefined,
        expectedArrivalAt: startForm.expectedArrivalAt ? new Date(startForm.expectedArrivalAt).toISOString() : undefined,
        delayThresholdMinutes: Number(startForm.delayThresholdMinutes) || 10,
        checkInIntervalMinutes: Number(startForm.checkInIntervalMinutes) || 15,
        source,
        destinationLocation,
      });
      setToast({ type: 'ok', msg: 'Safe journey started with a live start location.' });
      setShowStart(false);
      resetStart();
      load();
    } catch (err) {
      if (err?.message?.startsWith('Location permission')) {
        setStartError(err.message);
      } else {
        setToast({ type: 'err', msg: describeApiError(err, 'Unable to start journey.') });
      }
    } finally {
      setStarting(false);
      lock.current = false;
    }
  };

  /* ------------------------------ check-in ------------------------------ */
  const openCheckIn = (j) => {
    setCheckInTarget(j);
    setCiForm({ lat: '', lng: '', address: '', automatic: false });
  };

  const useCurrentLocation = async () => {
    setToast(null);
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const pos = await capturePosition();
      if (!pos) { setToast({ type: 'err', msg: 'Location unavailable. Checking in without coordinates instead is fine.' }); return; }
      setCiForm((f) => ({ ...f, lat: String(pos.lat), lng: String(pos.lng) }));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  const submitCheckIn = () =>
    act(async () => {
      const la = Number(ciForm.lat);
      const ln = Number(ciForm.lng);
      const hasCoords = Number.isFinite(la) && Number.isFinite(ln);
      if (ciForm.lat.trim() && !Number.isFinite(la)) throw new Error('lat out-of-range');
      if (ciForm.lng.trim() && !Number.isFinite(ln)) throw new Error('lng out-of-range');
      await emergencyService.checkInJourney(checkInTarget.journeyId, {
        lat: hasCoords ? la : undefined,
        lng: hasCoords ? ln : undefined,
        address: ciForm.address.trim() || undefined,
        automatic: ciForm.automatic,
      });
      setCheckInTarget(null);
    }, 'Safety check-in recorded (journey marked on track).');

  /* ------------------------------ unsafe -------------------------------- */
  const [unsafeTarget, setUnsafeTarget] = useState(null);
  const [unsafeForm, setUnsafeForm] = useState({ reasonCategory: 'UNSPECIFIED', reason: '' });

  const openUnsafe = (j) => {
    setUnsafeTarget(j);
    setUnsafeForm({ reasonCategory: 'UNSPECIFIED', reason: '' });
  };

  const submitUnsafe = () =>
    act(async () => {
      await emergencyService.reportUnsafe(unsafeTarget.journeyId, {
        reason: unsafeForm.reason.trim() || undefined,
        reasonCategory: unsafeForm.reasonCategory,
      });
      setUnsafeTarget(null);
    }, 'Unsafe journey reported with category — responders can see it in the emergency feed.');

  /* ------------------------------ SOS ----------------------------------- */
  const findOpenSos = async () => {
    try {
      const res = await emergencyService.listMyEvents({ page: 1, limit: 50 });
      const events = res?.data?.data?.events || [];
      return events.find((e) => SOS_TYPES.includes(e.type) && OPEN_STATUSES.includes(e.status)) || null;
    } catch {
      return null;
    }
  };

  const raiseSos = async (j) => {
    if (lock.current) return;
    const open = await findOpenSos();
    if (open) {
      setToast({ type: 'err', msg: 'You already have an active SOS on your account — open the Emergency Feed.' });
      return;
    }
    lock.current = true;
    setBusy(true);
    setToast(null);
    try {
      const known = lastGps(j);
      const coords = j.locationMode === 'LIVE_LOCATION' ? (await capturePosition()) || known : known;
      const location = coords ? { lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy } : undefined;
      await emergencyService.triggerEvent({
        type: 'SOS',
        source: 'SOS from Safe Journey',
        shareLocation: Boolean(location),
        location,
        relatedJourneys: [j.journeyId],
      });
      setToast({ type: 'ok', msg: 'SOS raised — it now appears in the emergency feed.' });
      navigate('/safety/emergency');
    } catch (err) {
      setToast({ type: 'err', msg: describeApiError(err, 'Unable to raise SOS.') });
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  /* ------------------------------ abort --------------------------------- */
  const submitAbort = () =>
    act(async () => {
      await emergencyService.abortJourney(abortTarget.journeyId, abortReason.trim());
      setAbortTarget(null);
    }, 'Journey ended (aborted).');

  const destIsManual = (j) => j.destinationLocation
    ? j.destinationLocation.mode === 'MANUAL_LOCATION'
    : j.locationMode === 'MANUAL_LOCATION';

  const modeBadge = (j) => {
    const manualDest = destIsManual(j);
    return (
      <span className="inline-flex items-center gap-1">
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-green-900/30 text-green-300 border border-green-800/40">Start: Live</span>
        <span className={`text-[11px] px-2 py-0.5 rounded-full border ${manualDest ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700/40' : 'bg-green-900/30 text-green-300 border-green-800/40'}`}>
          Destination: {manualDest ? 'Manual' : 'Live'}
        </span>
      </span>
    );
  };

  const activeJourneys = journeys.filter((j) => ACTIVE.includes(j.status));
  const pastJourneys = journeys.filter((j) => !ACTIVE.includes(j.status));

  return (
    <WomenSafetyPageShell
      title={<span className="flex items-center gap-2"><MapPinIcon className="h-6 w-6 text-indigo-400" /> Safe Journeys</span>}
      badge="Women Safety"
      description="Plan a journey and stay connected during travel"
      crumb="Safe Journeys"
      actions={(
        <button
          onClick={() => { if (!showStart) resetStart(); setShowStart(!showStart); }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors"
        >
          <PlusIcon className="h-4 w-4" /> {showStart ? 'Cancel' : 'Start Safe Journey'}
        </button>
      )}
    >
      {toast && (
        <div role="status" aria-live="polite" className={`mb-5 rounded-xl p-4 text-sm ${toast.type === 'ok' ? 'bg-green-950/30 border border-green-800/40 text-green-300' : 'bg-red-950/30 border border-red-800/40 text-red-300'}`}>
          {toast.msg}
        </div>
      )}

      {showStart && (
        <div className="detectra-card p-6 mb-6">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-4">Start a new journey</p>
          {startError && <p role="alert" className="mb-4 text-xs text-red-400">{startError}</p>}
          <form onSubmit={handleStart} noValidate className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="journey-destination" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Destination *</label>
                <input
                  id="journey-destination"
                  value={startForm.destination}
                  onChange={(e) => setField('destination', e.target.value)}
                  maxLength={300}
                  placeholder="Where are you going?"
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent placeholder-slate-600"
                />
              </div>
              <div>
                <label htmlFor="journey-dest-mode" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Destination location</label>
                <select
                  id="journey-dest-mode"
                  value={startForm.destinationMode}
                  onChange={(e) => setField('destinationMode', e.target.value)}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                >
                  <option value="MANUAL_LOCATION">Manual (typed address)</option>
                  <option value="LIVE_LOCATION">Live (GPS at destination)</option>
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  {startForm.destinationMode === 'LIVE_LOCATION'
                    ? 'A GPS position is captured at your destination. If GPS fails there, it is recorded honestly as Manual.'
                    : 'Your destination address is stored as-is — clearly marked as Manual (typed address), never presented as GPS.'}
                </p>
              </div>
              <div>
                <label htmlFor="journey-vehicle" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Vehicle</label>
                <select
                  id="journey-vehicle"
                  value={startForm.vehicleType}
                  onChange={(e) => setField('vehicleType', e.target.value)}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                >
                  {Object.entries(VEHICLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="journey-arrival" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Expected arrival</label>
                <input
                  id="journey-arrival"
                  type="datetime-local"
                  value={startForm.expectedArrivalAt}
                  onChange={(e) => setField('expectedArrivalAt', e.target.value)}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label htmlFor="journey-delay" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Delay alert after expected arrival</label>
                <select
                  id="journey-delay"
                  value={startForm.delayThresholdMinutes}
                  onChange={(e) => setField('delayThresholdMinutes', Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                >
                  {[5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="journey-interval" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Check-in interval (minutes)</label>
                <select
                  id="journey-interval"
                  value={startForm.checkInIntervalMinutes}
                  onChange={(e) => setField('checkInIntervalMinutes', Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                >
                  {INTERVALS.map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-4 flex items-start gap-3">
              <MapPinIcon className="h-5 w-5 text-green-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">Starting location: Live (GPS)</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Your starting position is always captured live from your device when you create the journey. You will be
                  asked for browser location permission. Typed or spoofed start coordinates are not accepted.
                </p>
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <button type="submit" disabled={starting} className="px-5 py-2 min-h-[40px] text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl transition-colors">
                {starting ? 'Creating...' : 'Create Journey'}
              </button>
              <button type="button" onClick={() => { setShowStart(false); resetStart(); }} className="px-5 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Cancel</button>
            </div>
          </form>
        </div>
      )}

      {loading || error ? (
        <SafetyPanelState loading={loading} error={error} onRetry={load} />
      ) : (
        <>
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
                {activeJourneys.length > 0 ? 'Active journey' : 'No active journey'}
              </p>
              {activeJourneys.length === 0 && (
                <button onClick={() => { resetStart(); setShowStart(true); }} className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200">
                  <PlusIcon className="h-3.5 w-3.5" /> Start Safe Journey
                </button>
              )}
            </div>
            {activeJourneys.length === 0 ? (
              <div className="detectra-card p-5 border-slate-200 dark:border-slate-800/70">
                <p className="text-sm text-slate-600 dark:text-slate-400">No active journey. Plan your trip and stay connected while traveling.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeJourneys.map((j, idx) => (
                  <div key={j.journeyId} className="detectra-card p-5 border-l-4 border-l-indigo-500 bg-indigo-950/10">
                    <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <StatusBadge status={j.status} />
                          {modeBadge(j)}
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{j.destination || 'No destination'}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Start location is live (GPS captured from your device). {destIsManual(j)
                            ? 'Your destination was recorded with the address you typed.'
                            : 'Destination location is live as well. GPS is captured at start and at each check-in (not continuous background tracking).'}
                        </p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-600 dark:text-slate-400">
                          <span>Journey {idx + 1}</span>
                          <span>Started {timeAgo(j.startedAt)}</span>
                          {j.vehicleType && j.vehicleType !== 'OTHER' && <span>{(VEHICLES[j.vehicleType] || j.vehicleType).replace(/_/g, ' ')}</span>}
                          {j.expectedArrivalAt && <span>Expected {fmtTime(j.expectedArrivalAt)}</span>}
                          {j.delayMinutes > 0 && <span className="text-amber-300">{j.delayMinutes} min delayed</span>}
                          {lastGps(j) && <span>Location {timeAgo(lastGps(j).at)}</span>}
                          {j.checkIns?.length > 0 && <span>{j.checkIns.length} check-in{j.checkIns.length !== 1 ? 's' : ''}</span>}
                          {j.nextCheckInAt && j.status !== 'DELAYED' && j.status !== 'USER_FEELS_UNSAFE' && <span>Next check-in {fmtTime(j.nextCheckInAt)}</span>}
                        </div>
                        {j.unsafeReason && (
                          <p className="mt-2 flex items-start gap-1.5 text-[11px] text-red-300">
                            <ExclamationTriangleIcon className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            Unsafe report: {UNSAFE_REASONS[j.unsafeReasonCategory] || j.unsafeReasonCategory || ''}
                            {j.unsafeReason ? ` — ${j.unsafeReason}` : ''}
                          </p>
                        )}
                        {j.status === 'DELAYED' && (
                          <p className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-300/90">
                            <ClockIcon className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            Delayed only means the expected arrival time has passed — it is not treated as danger and no automatic SOS or escalation is triggered.
                          </p>
                        )}
                        {destIsManual(j) &&
                          <p className="mt-2 text-[11px] text-amber-300/90">Destination was recorded manually (typed address). Route estimate unavailable — no routing provider is configured.</p>}
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <SafeAction onClick={() => act(async () => { await emergencyService.checkInJourney(j.journeyId, { automatic: true }); }, 'You are marked safe — journey is on track.')} busy={busy} tone="safe" label="I'm Safe" />
                        <SafeAction onClick={() => openCheckIn(j)} busy={busy} tone="plain" label="Add location" />
                        <SafeAction onClick={() => openUnsafe(j)} busy={busy} tone="warn" label="I feel unsafe" />
                        <SafeAction onClick={() => raiseSos(j)} busy={busy} tone="urgent" label="Raise SOS" />
                        <SafeAction onClick={() => act(async () => { await emergencyService.completeJourney(j.journeyId); }, 'Journey completed.')} busy={busy} tone="safe" label="Complete" />
                        <SafeAction onClick={() => { setAbortTarget(j); setAbortReason(''); }} busy={busy} tone="plain" label="Abort" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-3">Previous journeys</p>
            {pastJourneys.length === 0 ? (
              <p className="text-sm text-slate-500">No journey history yet.</p>
            ) : (
              <div className="space-y-3">
                {pastJourneys.map((j, idx) => (
                  <div key={j.journeyId} className="detectra-card p-5">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <StatusBadge status={j.status} />
                          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{j.destination || 'No destination'}</span>
                          {destIsManual(j) ? <span className="text-[11px] text-slate-500">start live · destination manual</span> : <span className="text-[11px] text-slate-500">start live · destination live</span>}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-500">
                          <span>Started {fmtTime(j.startedAt)}</span>
                          {j.completedAt && <span>Arrived {timeAgo(j.completedAt)}</span>}
                          {j.abortedReason && <span className="text-red-400">Aborted: {j.abortedReason}</span>}
                          {j.delayMinutes > 0 && <span className="text-amber-300">Delayed {j.delayMinutes} min</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {checkInTarget && (
        <CheckInDialog
          journey={checkInTarget}
          form={ciForm}
          busy={busy}
          onField={(k, v) => setCiForm((f) => ({ ...f, [k]: v }))}
          onUseLocation={useCurrentLocation}
          onCheckIn={submitCheckIn}
          onClose={() => setCheckInTarget(null)}
        />
      )}

      {abortTarget && (
        <AbortDialog
          busy={busy}
          reason={abortReason}
          onReason={setAbortReason}
          onAbort={submitAbort}
          onClose={() => setAbortTarget(null)}
        />
      )}

      {unsafeTarget && (
        <UnsafeDialog
          busy={busy}
          form={unsafeForm}
          onField={(k, v) => setUnsafeForm((f) => ({ ...f, [k]: v }))}
          onSubmit={submitUnsafe}
          onClose={() => setUnsafeTarget(null)}
        />
      )}
    </WomenSafetyPageShell>
  );
}

function SafeAction({ onClick, busy, tone, label }) {
  const tones = {
    safe: 'bg-green-900/30 hover:bg-green-800/40 text-green-300 border border-green-800/40',
    warn: 'bg-amber-900/30 hover:bg-amber-800/40 text-amber-300 border border-amber-800/40',
    urgent: 'bg-red-900/50 hover:bg-red-800/60 text-red-200 border border-red-800/40',
    plain: 'bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700/40',
  };
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className={`px-3 py-2 min-h-[40px] text-[11px] font-medium rounded-xl transition-colors disabled:opacity-50 ${tones[tone]}`}
    >
      {label}
    </button>
  );
}

function CheckInDialog({ journey, form, busy, onField, onUseLocation, onCheckIn, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="checkin-title">
      <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={onClose} />
      <div className="relative w-full max-w-sm detectra-card bg-white/95 dark:bg-slate-900/95 p-6">
        <div className="flex items-center justify-between mb-4">
          <p id="checkin-title" className="text-sm font-semibold text-slate-800 dark:text-slate-200">Add check-in location</p>
          <button onClick={onClose} aria-label="Close dialog" className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"><XMarkIcon className="h-5 w-5" /></button>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
          Your start location is live (GPS). You can capture a fresh GPS position now — it is real and timestamped on the server — or check in without coordinates.
        </p>
        <div className="space-y-3">
          <div>
            <label htmlFor="ci-lat" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Latitude</label>
            <input id="ci-lat" value={form.lat} onChange={(e) => onField('lat', e.target.value)} type="number" step="any" inputMode="decimal" className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
          </div>
          <div>
            <label htmlFor="ci-lng" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Longitude</label>
            <input id="ci-lng" value={form.lng} onChange={(e) => onField('lng', e.target.value)} type="number" step="any" inputMode="decimal" className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
          </div>
          <div>
            <label htmlFor="ci-address" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Address (optional)</label>
            <input id="ci-address" value={form.address} onChange={(e) => onField('address', e.target.value)} maxLength={300} placeholder="Street, area, landmark" className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 select-none">
            <input type="checkbox" checked={form.automatic} onChange={(e) => onField('automatic', e.target.checked)} className="rounded border-slate-600 bg-slate-50 dark:bg-slate-900 text-indigo-500 focus:ring-indigo-500" />
            Automatic (system-timed)
          </label>
          <button type="button" onClick={onUseLocation} disabled={busy} className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200 disabled:opacity-50">
            <MapPinIcon className="h-3.5 w-3.5" /> Use my current location
          </button>
        </div>
        <div className="flex gap-2 justify-end mt-5">
          <button onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Cancel</button>
          <button onClick={onCheckIn} disabled={busy} className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl transition-colors">
            {busy ? 'Saving...' : 'Check In'}
          </button>
        </div>
      </div>
    </div>
  );
}

function UnsafeDialog({ busy, form, onField, onSubmit, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="unsafe-title">
      <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={onClose} />
      <div className="relative w-full max-w-sm detectra-card bg-white/95 dark:bg-slate-900/95 border-amber-500/30 p-6">
        <div className="flex items-start justify-between gap-4">
          <p id="unsafe-title" className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
            <ExclamationTriangleIcon className="h-5 w-5 text-amber-400" /> I feel unsafe
          </p>
          <button onClick={onClose} aria-label="Close dialog" className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"><XMarkIcon className="h-5 w-5" /></button>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-4">
          This is a safety report on your journey — responders can see it in the emergency feed alongside SOS alerts. Use Raised SOS for an emergency.
        </p>
        <label htmlFor="unsafe-why" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">What is making you feel unsafe?</label>
        <select
          id="unsafe-why"
          value={form.reasonCategory}
          onChange={(e) => onField('reasonCategory', e.target.value)}
          className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-amber-500 focus:border-transparent"
        >
          {Object.entries(UNSAFE_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <label htmlFor="unsafe-reason" className="block text-xs text-slate-600 dark:text-slate-400 mt-3 mb-1">More detail (optional)</label>
        <textarea
          id="unsafe-reason"
          value={form.reason}
          onChange={(e) => onField('reason', e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Tell responders as much as you feel comfortable sharing"
          className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-amber-500 placeholder-slate-600"
        />
        <div className="flex gap-2 justify-end mt-5">
          <button onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Cancel</button>
          <button onClick={onSubmit} disabled={busy} className="px-4 py-2 text-xs font-medium bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded-xl transition-colors">
            {busy ? 'Reporting...' : 'Report unsafe'}
          </button>
        </div>
      </div>
    </div>
  );
}

function AbortDialog({ busy, reason, onReason, onAbort, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="abort-title">
      <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={onClose} />
      <div className="relative w-full max-w-sm detectra-card bg-white/95 dark:bg-slate-900/95 border-red-500/30 p-6">
        <div className="flex items-start justify-between gap-4">
          <p id="abort-title" className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
            <ShieldExclamationIcon className="h-5 w-5 text-red-400" /> End this journey?
          </p>
          <button onClick={onClose} aria-label="Close dialog" className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"><XMarkIcon className="h-5 w-5" /></button>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-4">The journey is ended and marked as aborted. Ending a journey does not mean it was dangerous.</p>
        <label htmlFor="abort-reason" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reason (optional)</label>
        <input id="abort-reason" value={reason} onChange={(e) => onReason(e.target.value)} maxLength={300} className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
        <div className="flex gap-2 justify-end mt-5">
          <button onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Cancel</button>
          <button onClick={onAbort} disabled={busy} autoFocus className="px-4 py-2 text-xs font-medium bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-xl transition-colors">
            {busy ? 'Ending...' : 'End Journey'}
          </button>
        </div>
      </div>
    </div>
  );
}