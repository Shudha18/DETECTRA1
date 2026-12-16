import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheckIcon,
  BellAlertIcon,
  ExclamationTriangleIcon,
  MapPinIcon,
  ClockIcon,
  CheckCircleIcon,
  MagnifyingGlassIcon,
  LockClosedIcon,
  UsersIcon,
  PhoneIcon,
  ChevronRightIcon,
  PlusIcon,
  TrashIcon,
  SparklesIcon,
  ArrowPathIcon,
  BookOpenIcon,
} from '@heroicons/react/24/outline';
import Layout from '../../components/common/Layout';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import emergencyService from '../../services/emergency.service';
import { search as aiSearchSearch } from '../../services/aiSearch.service';
import WomenUserRoleManual from '../../components/common/WomenUserRoleManual';
import { describeApiError } from '../../utils/requestErrors';

const ACTIVE = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'];
const ATTENTION = ['ESCALATED', 'TRIGGERED', 'CONFIRMED'];

const STATUS_META = {
  TRIGGERED: { badge: 'border-red-500/40 bg-red-500/10 text-red-300', dot: 'bg-red-400', text: 'SOS Active' },
  CONFIRMED: { badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300', dot: 'bg-amber-400', text: 'Attention' },
  ACKNOWLEDGED: { badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300', dot: 'bg-orange-400', text: 'Response In Progress' },
  RESPONDING: { badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300', dot: 'bg-orange-400', text: 'Response In Progress' },
  SAFE: { badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400', text: 'Safe' },
  RESOLVED: { badge: 'border-green-500/40 bg-green-500/10 text-green-300', dot: 'bg-green-400', text: 'Resolved' },
  CANCELLED: { badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400', text: 'Cancelled' },
  ESCALATED: { badge: 'border-purple-500/40 bg-purple-500/10 text-purple-300', dot: 'bg-purple-400', text: 'Attention Required' },
};

const TYPE_META = {
  SOS: { label: 'SOS', tone: 'text-red-300' },
  SILENT_SOS: { label: 'Silent SOS', tone: 'text-orange-300' },
  VOICE_SOS: { label: 'Voice SOS', tone: 'text-orange-300' },
  TIMER_EXPIRED: { label: 'Timer expired', tone: 'text-amber-300' },
  MISSED_CHECK_IN: { label: 'Missed check-in', tone: 'text-amber-300' },
  THREAT_REPORT: { label: 'Threat report', tone: 'text-slate-700 dark:text-slate-300' },
  HARASSMENT_REPORT: { label: 'Harassment report', tone: 'text-slate-700 dark:text-slate-300' },
  OTHER: { label: 'Other', tone: 'text-slate-700 dark:text-slate-300' },
};

const JOURNEY_STATUS_META = {
  ACTIVE: { badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' },
  ON_TRACK: { badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' },
  DELAYED: { badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300', dot: 'bg-amber-400' },
  USER_FEELS_UNSAFE: { badge: 'border-red-500/40 bg-red-500/10 text-red-300', dot: 'bg-red-400' },
  CHECKED_IN: { badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' },
  COMPLETED: { badge: 'border-green-500/40 bg-green-500/10 text-green-300', dot: 'bg-green-400' },
  ABORTED: { badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400' },
  MISSED_CHECK_IN: { badge: 'border-red-500/40 bg-red-500/10 text-red-300', dot: 'bg-red-400' },
  EXPIRED: { badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300', dot: 'bg-amber-400' },
};

const UNSAFE_REASON_LABELS = {
  UNSPECIFIED: 'Unsafe',
  FOLLOWED: 'I am being followed',
  RECEIVED_THREATS: 'I received threats',
  INTRUDED_PERSONAL_SPACE: 'Personal space intruded',
  DRIVER_BEHAVIOR: 'Driver behaviour concerning',
  DANGEROUS_ENVIRONMENT: 'Dangerous environment',
  HEALTH_EMERGENCY: 'Health emergency',
  OTHER: 'Other reason',
};

function cut(s, n) { return s && s.length > n ? s.slice(0, n) + '…' : s || ''; }
function label(v) { return v ? v.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : '—'; }
function timeAgo(d) {
  if (!d) return '—';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function fmtDateTime(d) {
  if (!d) return '—';
  const x = new Date(d);
  return x.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function shortId(v) { return v ? String(v).slice(-8) : '—'; }

function StatusBadge({ status }) {
  const m = STATUS_META[status] || { badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${m.badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {label(status)}
    </span>
  );
}

function PriorityPill({ priority }) {
  const map = {
    CRITICAL: 'border-red-500/40 bg-red-500/10 text-red-300',
    HIGH: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
    MEDIUM: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    LOW: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  };
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${map[priority] || map.MEDIUM}`}>{label(priority)}</span>;
}

function JourneyBadge({ status }) {
  const m = JOURNEY_STATUS_META[status] || { badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${m.badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {label(status)}
    </span>
  );
}

function Panel({ title, icon, right, children, className = '' }) {
  return (
    <section className={`detectra-glass-card rounded-2xl p-5 sm:p-6 ${className}`}>
      <div className="flex items-center gap-2 mb-4">
        {icon && <span className="text-indigo-400">{icon}</span>}
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">{title}</h2>
        {right && <div className="ml-auto">{right}</div>}
      </div>
      {children}
    </section>
  );
}

const EMPTY_LINE = <p className="text-xs text-slate-500">No records available in the current view.</p>;

export default function WomenUserDashboard() {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [patterns, setPatterns] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [journeys, setJourneys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState({});
  const [eventsLimit, setEventsLimit] = useState(8);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const errs = {};
    try {
      // Each panel is fetched independently: one failing request must not blank
      // the whole dashboard, and `evRes` in particular used to call the
      // responder-only feed, which answers 403 for a woman and took every other
      // panel down with it. Her own reports come from the owner-scoped route.
      const [evRes, patRes, conRes, jrRes] = await Promise.all([
        emergencyService.listMyEvents({ limit: 50 }).catch(() => ({ data: null })),
        emergencyService.patterns().catch(() => ({ data: null })),
        emergencyService.listContacts().catch(() => ({ data: null })),
        emergencyService.listJourneys({ page: 1, limit: 50 }).catch(() => ({ data: null })),
      ]);
      setEvents(evRes?.data?.data?.events || []);
      setPatterns(patRes?.data?.data || null);
      const conList = conRes?.data?.data ?? conRes?.data;
      setContacts(Array.isArray(conList) ? conList : []);
      setJourneys(jrRes?.data?.data?.journeys || jrRes?.data?.journeys || []);
    } catch (err) {
      errs.main = describeApiError(err, 'Unable to load your safety data.');
    } finally {
      setLoading(false);
      setErrors(errs);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const activeEvents = useMemo(() => events.filter((e) => ACTIVE.includes(e.status)), [events]);
  const attentionEvents = useMemo(
    () => events.filter((e) => ATTENTION.includes(e.status)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    [events]
  );
  const activeJourneys = useMemo(() => journeys.filter((j) => ['ACTIVE', 'CHECKED_IN'].includes(j.status)), [journeys]);

  const currentStatus = useMemo(() => {
    if (attentionEvents.length > 0) return 'Attention Required';
    if (activeEvents.some((e) => ['TRIGGERED', 'CONFIRMED'].includes(e.status))) return 'SOS Active';
    if (activeEvents.some((e) => ['ACKNOWLEDGED', 'RESPONDING'].includes(e.status))) return 'Response In Progress';
    if (activeJourneys.length > 0) return 'Journey Monitoring';
    if (activeEvents.length === 0 && events.length > 0) return 'Resolved';
    return 'Safe';
  }, [attentionEvents, activeEvents, activeJourneys, events]);

  const currentEvent = useMemo(
    () => attentionEvents[0] || activeEvents.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null,
    [attentionEvents, activeEvents]
  );

  const metrics = [
    { key: 'active', label: 'Active events', value: activeEvents.length, tone: 'text-rose-300', sub: 'needs response' },
    { key: 'attention', label: 'Needs attention', value: attentionEvents.length, tone: 'text-orange-300', sub: 'escalated / fresh' },
    { key: 'contacts', label: 'Contacts', value: contacts.length, tone: 'text-sky-300', sub: 'your list' },
    { key: 'journeys', label: 'Journeys', value: journeys.length, tone: 'text-emerald-300', sub: `${activeJourneys.length} active` },
  ];

  const visibleEvents = useMemo(() => events.slice(0, eventsLimit), [events, eventsLimit]);

  /* ------------------------------- SOS ---------------------------------- */

  const [sosState, setSosState] = useState('idle'); // idle | armed | pending | success | error
  const [sosMsg, setSosMsg] = useState(null);
  const [sosCreatedId, setSosCreatedId] = useState('');
  const [sosForm, setSosForm] = useState({ type: 'SOS', description: '', shareLocation: true, anonymous: false, timerWindowMinutes: 30 });
  const [sosPending, setSosPending] = useState(false);
  const armTimer = useRef(null);

  useEffect(() => () => clearTimeout(armTimer.current), []);

  const armSOS = () => {
    setSosState('armed');
    clearTimeout(armTimer.current);
    armTimer.current = setTimeout(() => { if (!sosPending) { setSosState('idle'); setSosMsg(null); } }, 8000);
  };

  const capturePosition = () =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            capturedAt: new Date().toISOString(),
          }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
      );
    });

  const confirmSOS = async () => {
    if (sosPending) return;
    setSosPending(true);
    setSosState('pending');
    setSosMsg(null);
    try {
      const coords = sosForm.shareLocation ? await capturePosition() : null;
      const res = await emergencyService.triggerEvent({
        type: sosForm.type,
        source: 'SOS Button',
        description: sosForm.description.trim() || undefined,
        shareLocation: Boolean(sosForm.shareLocation) && Boolean(coords),
        anonymous: Boolean(sosForm.anonymous),
        timerWindowMinutes: Number(sosForm.timerWindowMinutes) || 30,
        location: sosForm.shareLocation && coords
          ? { lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy }
          : undefined,
      });
      const created = res?.data?.data?.eventId || res?.data?.eventId;
      setSosCreatedId(created || '');
      setSosState('success');
      const locationNote = sosForm.shareLocation && !coords
        ? ' Location could not be captured, so it was not shared with the event.'
        : '';
      setSosMsg({ type: 'ok', text: `SOS event recorded. Authorized response teams can review and act on it now.${locationNote}` });
      await load();
    } catch (err) {
      setSosState('error');
      setSosMsg({ type: 'err', text: describeApiError(err, 'SOS could not be raised.') });
    } finally {
      setSosPending(false);
      clearTimeout(armTimer.current);
    }
  };

  const sosFor = (k) => ({
    ...sosForm,
    [k]: !sosForm[k],
  });

  /* ------------------------------- contacts ------------------------------ */

  const [addContactOpen, setAddContactOpen] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', phone: '', relationship: '', isPrimary: false, consentToShareInEmergency: false });
  const [contactBusy, setContactBusy] = useState('');
  const [contactMsg, setContactMsg] = useState(null);

  const addContact = async (e) => {
    e.preventDefault();
    setContactBusy('add');
    setContactMsg(null);
    try {
      await emergencyService.createContact(contactForm);
      setContactForm({ name: '', phone: '', relationship: '', isPrimary: false, consentToShareInEmergency: false });
      setAddContactOpen(false);
      await load();
    } catch (err) {
      setContactMsg({ type: 'err', text: describeApiError(err, 'Contact could not be saved.') });
    } finally {
      setContactBusy('');
    }
  };

  const setPrimary = async (c) => {
    setContactBusy(c.contactId + ':primary');
    setContactMsg(null);
    try {
      await emergencyService.updateContact(c.contactId, { isPrimary: true });
      await load();
    } catch (err) {
      setContactMsg({ type: 'err', text: describeApiError(err, 'Could not set primary contact.') });
    } finally {
      setContactBusy('');
    }
  };

  const removeContact = async (c) => {
    setContactBusy(c.contactId + ':remove');
    setContactMsg(null);
    try {
      await emergencyService.removeContact(c.contactId);
      await load();
    } catch (err) {
      setContactMsg({ type: 'err', text: describeApiError(err, 'Could not remove contact.') });
    } finally {
      setContactBusy('');
    }
  };

  /* ------------------------------- journeys ------------------------------ */

  const [startOpen, setStartOpen] = useState(false);
  const [journeyForm, setJourneyForm] = useState({
    destination: '',
    destinationMode: 'MANUAL_LOCATION',
    vehicleType: 'OTHER',
    transportMode: '',
    expectedArrivalAt: '',
    delayThresholdMinutes: 10,
    checkInIntervalMinutes: 15,
  });
  const [journeyBusy, setJourneyBusy] = useState('');
  const [journeyMsg, setJourneyMsg] = useState(null);
  const [unsafeTarget, setUnsafeTarget] = useState(null);
  const [unsafeForm, setUnsafeForm] = useState({ reasonCategory: 'UNSPECIFIED', reason: '' });
  const submitUnsafe = async () => {
    if (!unsafeTarget) return;
    setJourneyBusy(unsafeTarget.journeyId + ':unsafe');
    setJourneyMsg(null);
    try {
      await emergencyService.reportUnsafe(unsafeTarget.journeyId, {
        reason: unsafeForm.reason.trim() || undefined,
        reasonCategory: unsafeForm.reasonCategory,
      });
      setUnsafeTarget(null);
      await load();
    } catch (err) {
      setJourneyMsg({ type: 'err', text: describeApiError(err, 'Unsafe report failed.') });
    } finally {
      setJourneyBusy('');
    }
  };

  const startJourney = async (e) => {
    e.preventDefault();
    setJourneyBusy('start');
    setJourneyMsg(null);
    try {
      const pos = await capturePosition();
      if (!pos) {
        setJourneyMsg({ type: 'err', text: 'Location permission is required to start a safe journey. Grant browser location access and try again.' });
        return;
      }
      const capturedAt = new Date().toISOString();
      const source = { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, capturedAt, mode: 'LIVE_LOCATION' };

      let destinationLocation;
      if (journeyForm.destinationMode === 'LIVE_LOCATION') {
        const destPos = await capturePosition();
        destinationLocation = destPos
          ? { lat: destPos.lat, lng: destPos.lng, accuracy: destPos.accuracy, capturedAt, mode: 'LIVE_LOCATION' }
          : { mode: 'MANUAL_LOCATION', address: journeyForm.destination.trim() };
      } else {
        destinationLocation = { mode: 'MANUAL_LOCATION', address: journeyForm.destination.trim() };
      }

      await emergencyService.startJourney({
        destination: journeyForm.destination.trim(),
        vehicleType: journeyForm.vehicleType,
        transportMode: journeyForm.transportMode.trim() || undefined,
        expectedArrivalAt: journeyForm.expectedArrivalAt ? new Date(journeyForm.expectedArrivalAt).toISOString() : undefined,
        delayThresholdMinutes: Number(journeyForm.delayThresholdMinutes) || 10,
        checkInIntervalMinutes: Number(journeyForm.checkInIntervalMinutes) || 15,
        source,
        destinationLocation,
      });
      setJourneyForm({ destination: '', destinationMode: 'MANUAL_LOCATION', vehicleType: 'OTHER', transportMode: '', expectedArrivalAt: '', delayThresholdMinutes: 10, checkInIntervalMinutes: 15 });
      setStartOpen(false);
      await load();
    } catch (err) {
      setJourneyMsg({ type: 'err', text: describeApiError(err, 'Journey could not be started.') });
    } finally {
      setJourneyBusy('');
    }
  };

  const journeyAction = async (j, fn, actionLabel) => {
    setJourneyBusy(j.journeyId + ':' + actionLabel);
    setJourneyMsg(null);
    try {
      await fn(j.journeyId);
      await load();
    } catch (err) {
      setJourneyMsg({ type: 'err', text: describeApiError(err, `${actionLabel} failed.`) });
    } finally {
      setJourneyBusy('');
    }
  };

  /* ------------------------------- search -------------------------------- */

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState(null);
  const [searchError, setSearchError] = useState('');

  const doSearch = async () => {
    const q = searchQuery.trim();
    if (!q || searching) return;
    setSearching(true);
    setSearchError('');
    setSearchResults(null);
    try {
      const res = await aiSearchSearch(q);
      const data = res?.data?.data || {};
      setSearchResults({ total: data.total || 0, results: data.results || [] });
    } catch (err) {
      setSearchError(describeApiError(err, 'Search failed.'));
    } finally {
      setSearching(false);
    }
  };

  /* ------------------------------- advisory ------------------------------ */

  const advisoryEvents = useMemo(
    () => events.filter((e) => e.aiAdvisory && e.aiAdvisory.analysis).slice(0, 2),
    [events]
  );

  const activityRows = useMemo(() => {
    const rows = [];
    events.slice(0, 12).forEach((e) =>
      (e.statusHistory || []).forEach((h, idx) => {
        if (!h.at) return;
        rows.push({
          evId: e.eventId,
          type: e.type,
          at: h.at,
          status: h.status,
          note: h.note || 'Status updated',
          key: e.eventId + idx,
        });
      })
    );
    return rows.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8);
  }, [events]);

  return (
    <Layout>
      <div className="relative min-h-screen overflow-x-hidden">
        <div className="detectra-hero-gradient absolute inset-0" aria-hidden="true" />
        <div className="detectra-grid-bg absolute inset-0 opacity-30 pointer-events-none motion-reduce:hidden" aria-hidden="true" />
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">

          {/* ---------- HERO ---------- */}
          <div className="detectra-glass rounded-2xl p-6 sm:p-8 mb-6">
            <div className="flex flex-col lg:flex-row lg:items-start gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30">
                    <ShieldCheckIcon className="h-6 w-6 text-indigo-300" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">My Safety Center</h1>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Your secure personal safety and emergency support center</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] uppercase tracking-wider text-slate-500">
                  <span className="inline-flex items-center gap-1"><UsersIcon className="h-3 w-3 text-indigo-400" /> {user?.name || 'Women Safety User'}</span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-800/40 bg-indigo-950/30 px-2 py-0.5 text-indigo-300">WOMEN USER</span>
                  <Link to="/women/profile" className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200 underline decoration-dotted">My profile</Link>
                  <span className="inline-flex items-center gap-1"><LockClosedIcon className="h-3 w-3 text-indigo-400" /> Scope · your records</span>
                  <span className="inline-flex items-center gap-1"><ClockIcon className="h-3 w-3 text-indigo-400" /> {now.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <WorkflowChainBanner
                  chain={['WOMEN_USER', 'SAFETY_RESPONDER', 'RESOLVED']}
                  title="My safety chain"
                  note="Your SOS is acknowledged by a Safety Responder and driven to RESOLVED. This is a safety flow, not an investigation — your records stay out of the case pipeline unless you explicitly link an emergency to a case."
                />
              </div>
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <div className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 px-3 py-2">
                  <p className="text-slate-500 uppercase tracking-wider">Your events</p>
                  <p className="text-lg font-semibold text-slate-800 dark:text-slate-200">{events.length}</p>
                </div>
                <div className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 px-3 py-2">
                  <p className="text-slate-500 uppercase tracking-wider">Live data</p>
                  <p className="text-lg font-semibold text-green-300">Connected</p>
                </div>
              </div>
            </div>
          </div>

          {errors.main && (
            <div className="mb-6 rounded-2xl border border-red-800/40 bg-red-950/30 p-4 text-center">
              <ExclamationTriangleIcon className="h-6 w-6 text-red-400 mx-auto mb-2" />
              <p className="text-sm text-red-300">{errors.main}</p>
              <button onClick={load} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-xs text-red-200 bg-red-900/30 hover:bg-red-800/40 rounded-lg transition-colors">
                <ArrowPathIcon className="h-3.5 w-3.5" /> Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-20"><LoadingSpinner /></div>
          ) : (
            <>
              <WomenUserRoleManual events={events} journeys={journeys} />
              {/* ---------- SOS + CURRENT STATUS ---------- */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                <div className="lg:col-span-2">
                  <section className="detectra-glass-card rounded-2xl p-5 sm:p-6 border-red-500/20 bg-gradient-to-br from-red-950/10 to-slate-900/30">
                    <div className="flex items-center gap-2 mb-1">
                      <BellAlertIcon className="h-5 w-5 text-red-300" />
                      <h2 className="text-sm font-semibold uppercase tracking-wide text-red-200">Emergency SOS</h2>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-4">
                      In an emergency, raise an SOS. The Detectra response team will be alerted to this event.
                    </p>

                    {sosMsg && (
                      <div className={`mb-4 rounded-xl border p-3 text-[11px] ${sosMsg.type === 'ok' ? 'border-green-800/40 bg-green-950/30 text-green-300' : 'border-red-800/40 bg-red-950/30 text-red-300'}`}>
                        {sosMsg.type === 'ok' && <p className="flex flex-wrap items-center gap-2">
                          <CheckCircleIcon className="h-4 w-4" /> {sosMsg.text}
                          {sosCreatedId && <Link to={`/safety/emergency/${sosCreatedId}`} className="inline-flex items-center gap-0.5 text-indigo-300 hover:text-indigo-200 underline">View event <ChevronRightIcon className="h-3 w-3" /></Link>}
                        </p>}
                        {sosMsg.type === 'err' && <p className="flex items-center gap-2"><ExclamationTriangleIcon className="h-4 w-4 shrink-0" /> {sosMsg.text}</p>}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                      <button
                        type="button"
                        aria-label="Emergency SOS — confirm twice to raise an emergency event"
                        onClick={() => (sosState === 'armed' ? confirmSOS() : armSOS())}
                        disabled={sosPending}
                        className="inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white text-base font-bold transition-colors shadow-lg shadow-red-950/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      >
                        {sosPending ? <ArrowPathIcon className="h-5 w-5 animate-spin motion-reduce:animate-none" /> : <BellAlertIcon className="h-5 w-5" />}
                        {sosPending ? 'Raising SOS…' : sosState === 'armed' ? 'Hold — tap again to confirm' : 'Emergency SOS'}
                      </button>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setSosForm((f) => ({ ...f, type: f.type === 'SOS' ? 'SILENT_SOS' : 'SOS' }))}
                          className="rounded-xl border border-orange-800/40 bg-orange-950/20 px-3 py-2 text-[11px] font-medium text-orange-300 hover:bg-orange-900/30 transition-colors"
                        >
                          {sosForm.type === 'SOS' ? 'Type: SOS' : 'Type: Silent SOS'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSosForm(sosFor('shareLocation'))}
                          className={`rounded-xl border px-3 py-2 text-[11px] font-medium transition-colors ${sosForm.shareLocation ? 'border-indigo-800/40 bg-indigo-950/30 text-indigo-300' : 'border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 text-slate-600 dark:text-slate-400'}`}
                        >
                          {sosForm.shareLocation ? 'Share location: on' : 'Share location: off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSosForm(sosFor('anonymous'))}
                          className={`rounded-xl border px-3 py-2 text-[11px] font-medium transition-colors ${sosForm.anonymous ? 'border-indigo-800/40 bg-indigo-950/30 text-indigo-300' : 'border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 text-slate-600 dark:text-slate-400'}`}
                        >
                          {sosForm.anonymous ? 'Anonymous: on' : 'Anonymous: off'}
                        </button>
                      </div>
                    </div>

                    <label className="block mt-3 text-[10px] uppercase tracking-wider text-slate-500 mb-1" htmlFor="sos-desc">Description (optional)</label>
                    <textarea
                      id="sos-desc"
                      value={sosForm.description}
                      onChange={(e) => setSosForm((f) => ({ ...f, description: e.target.value }))}
                      disabled={sosPending}
                      rows={2}
                      maxLength={5000}
                      placeholder="What is happening? (optional)"
                      className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600 disabled:opacity-50"
                    />

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[9px] text-slate-600">
                      <span className="inline-flex items-center gap-1"><MapPinIcon className="h-3 w-3" /> Location is sent only if your device provides coordinates and sharing is on.</span>
                      <span className="inline-flex items-center gap-1"><ShieldCheckIcon className="h-3 w-3" /> Success is confirmed exactly when the backend confirms the event.</span>
                    </div>
                    <div className="mt-3 rounded-xl border border-red-900/30 bg-red-950/10 p-3 text-[10px] text-slate-500 leading-relaxed">
                      What happens: your report is recorded, a response event is opened (status TRIGGERED), and the Detectra response team is notified.
                      If you are in immediate danger, do what you need to do to get to safety first — this tool does not replace your local emergency services.
                    </div>
                  </section>
                </div>

                <div>
                  <Panel title="Current Safety Status" icon={<ShieldCheckIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">live</span>}>
                    {currentStatus === 'Safe' && events.length === 0 ? (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">You're currently not in an active emergency.</p>
                    ) : (
                      <div className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 p-4">
                        <p className={`text-base font-bold ${currentStatus === 'Attention Required' ? 'text-purple-300' : currentStatus === 'SOS Active' ? 'text-red-300' : 'text-emerald-300'}`}>
                          {currentStatus}
                        </p>
                        {currentEvent && (
                          <Link to={`/safety/emergency/${currentEvent.eventId}`} className="mt-2 block">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={currentEvent.status} />
                              <PriorityPill priority={currentEvent.priority} />
                            </div>
                            <p className="mt-2 flex items-center gap-1 text-[10px] text-indigo-300 hover:text-indigo-200">
                              {label(currentEvent.type)} · {timeAgo(currentEvent.createdAt)} <ChevronRightIcon className="h-3 w-3" />
                            </p>
                          </Link>
                        )}
                      </div>
                    )}
                    <div className="mt-3 space-y-1.5 text-[10px] text-slate-500">
                      <p className="flex items-center justify-between"><span>Active events</span><span className="text-slate-700 dark:text-slate-300">{activeEvents.length}</span></p>
                      <p className="flex items-center justify-between"><span>Active journeys</span><span className="text-slate-700 dark:text-slate-300">{activeJourneys.length}</span></p>
                      <p className="flex items-center justify-between"><span>Pattern scope</span><span className="capitalize text-slate-700 dark:text-slate-300">{patterns?.scope || 'own'} · {patterns?.counts?.total || 0} in 30d</span></p>
                    </div>
                  </Panel>
                </div>
              </div>

              {/* ---------- METRICS ---------- */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                {metrics.map((m) => (
                  <div key={m.key} className="detectra-glass-card rounded-2xl px-4 py-4">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">{m.label}</p>
                    <p className={`text-2xl font-bold mt-1 ${m.tone}`}>{m.value}</p>
                    <p className="text-[9px] text-slate-600 mt-0.5">{m.sub}</p>
                  </div>
                ))}
              </div>

              {/* ---------- MAIN GRID ---------- */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                  {/* MY SAFETY ACTIVITY */}
                  <Panel title="My Safety Activity" icon={<BellAlertIcon className="h-4 w-4" />}
                    right={<Link to="/safety/emergency" className="inline-flex items-center gap-0.5 text-[10px] text-indigo-300 hover:text-indigo-200">Full activity <ChevronRightIcon className="h-3 w-3" /></Link>}>
                    {visibleEvents.length === 0 ? EMPTY_LINE : (
                      <div className="space-y-2">
                        {visibleEvents.map((ev) => {
                          const t = TYPE_META[ev.type] || TYPE_META.OTHER;
                          return (
                            <Link key={ev._id || ev.eventId} to={`/safety/emergency/${ev.eventId}`}
                              className="group block rounded-xl border border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3 hover:border-indigo-500/40 transition-colors">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`text-[11px] font-semibold uppercase tracking-wide ${t.tone}`}>{t.label}</span>
                                <StatusBadge status={ev.status} />
                                <PriorityPill priority={ev.priority} />
                                <span className="ml-auto text-[10px] text-slate-600">{fmtDateTime(ev.createdAt)}</span>
                              </div>
                              {ev.description && <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-1">{ev.description}</p>}
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                                <span className="inline-flex items-center gap-1">
                                  {ev.locationShared ? <span className="text-green-400"><MapPinIcon className="h-3 w-3" /> Location shared</span> : <span className="text-slate-600"><MapPinIcon className="h-3 w-3" /> No shared location</span>}
                                </span>
                                {ev.assignedResponder ? <span>response team engaged</span> : <span>awaiting acknowledgement</span>}
                                {ev.caseCreatedId ? <span className="text-indigo-300">linked case #{shortId(ev.caseCreatedId)}</span> : null}
                                <span className="group-hover:text-indigo-400 ml-auto inline-flex items-center gap-0.5 transition-colors">View <ChevronRightIcon className="h-3 w-3" /></span>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                    {events.length > eventsLimit && (
                      <button onClick={() => setEventsLimit((n) => n + 8)}
                        className="mt-3 w-full rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 px-4 py-2 text-[11px] font-medium text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-200/70 dark:bg-slate-800/40 transition-colors">
                        Show more ({events.length - eventsLimit} more)
                      </button>
                    )}
                  </Panel>

                  {/* SAFE JOURNEYS */}
                  <Panel title="Safe Journeys" icon={<MapPinIcon className="h-4 w-4" />}
                    right={<Link to="/safety/journeys" className="inline-flex items-center gap-0.5 text-[10px] text-indigo-300 hover:text-indigo-200">Manage <ChevronRightIcon className="h-3 w-3" /></Link>}>
                    {journeyMsg && (
                      <div className={`mb-3 rounded-xl border p-3 text-[11px] ${journeyMsg.type === 'ok' ? 'border-green-800/40 bg-green-950/30 text-green-300' : 'border-red-800/40 bg-red-950/30 text-red-300'}`}>
                        {journeyMsg.text}
                      </div>
                    )}

                    <button onClick={() => setStartOpen((v) => !v)}
                      className="mb-3 inline-flex items-center gap-2 rounded-xl border border-emerald-800/40 bg-emerald-950/20 px-3 py-2 text-[11px] font-medium text-emerald-300 hover:bg-emerald-900/30 transition-colors">
                      {startOpen ? 'Cancel' : (<><PlusIcon className="h-3.5 w-3.5" /> Start a safe journey</>)}
                    </button>

                    {startOpen && (
                      <form onSubmit={startJourney} className="mb-4 rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 p-3 space-y-2">
                        <input required value={journeyForm.destination} onChange={(e) => setJourneyForm((f) => ({ ...f, destination: e.target.value }))}
                          placeholder="Destination" maxLength={300}
                          aria-label="Journey destination"
                          className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600" />
                        <div className="grid grid-cols-2 gap-2">
                          <select value={journeyForm.destinationMode}
                            onChange={(e) => setJourneyForm((f) => ({ ...f, destinationMode: e.target.value }))}
                            className="w-full detectra-input rounded-xl px-2 py-2 text-xs text-slate-800 dark:text-slate-200"
                            aria-label="Destination location">
                            <option value="MANUAL_LOCATION">Destination: Manual (typed address)</option>
                            <option value="LIVE_LOCATION">Destination: Live (GPS)</option>
                          </select>
                          <select value={journeyForm.vehicleType}
                            onChange={(e) => setJourneyForm((f) => ({ ...f, vehicleType: e.target.value }))}
                            className="w-full detectra-input rounded-xl px-2 py-2 text-xs text-slate-800 dark:text-slate-200"
                            aria-label="Vehicle type">
                            <option value="WALK">Walking</option>
                            <option value="BICYCLE">Bicycle</option>
                            <option value="TWO_WHEELER">Two-wheeler</option>
                            <option value="AUTO_RICKSHAW">Auto-rickshaw</option>
                            <option value="CAB_PRIVATE">Private cab</option>
                            <option value="TAXI_OPERATOR_APP">App-based taxi</option>
                            <option value="BUS">Bus</option>
                            <option value="METRO_RAIL">Metro / rail</option>
                            <option value="PRIVATE_CAR">Private car</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="datetime-local" value={journeyForm.expectedArrivalAt}
                            onChange={(e) => setJourneyForm((f) => ({ ...f, expectedArrivalAt: e.target.value }))}
                            aria-label="Expected arrival"
                            className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200" />
                          <select value={journeyForm.delayThresholdMinutes}
                            onChange={(e) => setJourneyForm((f) => ({ ...f, delayThresholdMinutes: Number(e.target.value) }))}
                            className="w-full detectra-input rounded-xl px-2 py-2 text-xs text-slate-800 dark:text-slate-200"
                            aria-label="Delay alert after">
                            {[5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>Delay alert after {m} min</option>)}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input value={journeyForm.transportMode} onChange={(e) => setJourneyForm((f) => ({ ...f, transportMode: e.target.value }))}
                            placeholder="Transport details" maxLength={100}
                            aria-label="Transport details"
                            className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600" />
                          <select value={journeyForm.checkInIntervalMinutes}
                            onChange={(e) => setJourneyForm((f) => ({ ...f, checkInIntervalMinutes: Number(e.target.value) }))}
                            className="w-full detectra-input rounded-xl px-2 py-2 text-xs text-slate-800 dark:text-slate-200"
                            aria-label="Check-in interval">
                            {[5, 10, 15, 30, 60, 120].map((m) => <option key={m} value={m}>Check-in every {m} min</option>)}
                          </select>
                        </div>
                        <p className="rounded-xl border border-emerald-800/30 bg-emerald-950/20 px-3 py-2 text-[10px] text-emerald-200/80">
                          Starting location is captured live from your device when you start. Browser location permission is required — typed or spoofed start coordinates are not accepted.
                        </p>
                        <button disabled={journeyBusy === 'start'}
                          className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white transition-colors">
                          {journeyBusy === 'start' ? 'Starting…' : 'Start journey'}
                        </button>
                      </form>
                    )}

                    {journeys.length === 0 ? EMPTY_LINE : (
                      <div className="space-y-2">
                        {journeys.slice(0, 4).map((j) => (
                          <div key={j._id || j.journeyId} className="rounded-xl border border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <JourneyBadge status={j.status} />
                              <span className="text-[11px] text-slate-700 dark:text-slate-300">{j.destination || 'Untitled journey'}</span>
                              <span className="ml-auto text-[10px] text-slate-600">{fmtDateTime(j.startedAt)}</span>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                              {j.vehicleType && j.vehicleType !== 'OTHER' ? <span>{label(j.vehicleType)}</span> : j.transportMode && <span>{j.transportMode}</span>}
                              <span>{(() => { const manualDest = (j.destinationLocation && j.destinationLocation.mode === 'MANUAL_LOCATION') || (!j.destinationLocation && j.locationMode === 'MANUAL_LOCATION'); return manualDest ? 'start live · dest manual' : 'start live · dest live'; })()}</span>
                              <span>· GPS start</span>
                              {j.delayMinutes > 0 && <span className="text-amber-300">delayed {j.delayMinutes} min</span>}
                              {j.unsafeReason && <span className="text-red-300/80">unsafe: {UNSAFE_REASON_LABELS[j.unsafeReasonCategory] || 'Unsafe'}{j.unsafeReason ? ` · ${cut(j.unsafeReason, 30)}` : ''}</span>}
                              {j.nextCheckInAt && (
                                <span className={new Date(j.nextCheckInAt) < new Date() ? 'text-red-300' : 'text-slate-500'}>
                                  {new Date(j.nextCheckInAt) < new Date() ? 'check-in overdue' : `next check-in ${timeAgo(j.nextCheckInAt)}`}
                                </span>
                              )}
                              {j.checkIns && <span>{j.checkIns.length} check-in{j.checkIns.length === 1 ? '' : 's'}</span>}
                              {j.abortedReason && <span>{cut(j.abortedReason, 30)}</span>}
                            </div>
                            {['ACTIVE', 'ON_TRACK', 'DELAYED', 'USER_FEELS_UNSAFE', 'CHECKED_IN'].includes(j.status) && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button disabled={!!journeyBusy} onClick={() => journeyAction(j, (id) => emergencyService.checkInJourney(id, {}), 'Check-in')}
                                  className="px-3 py-1.5 min-h-[40px] rounded-lg border border-emerald-800/40 bg-emerald-950/20 text-[10px] font-medium text-emerald-300 hover:bg-emerald-900/30 transition-colors disabled:opacity-50">
                                  Check in
                                </button>
                                <button disabled={!!journeyBusy} onClick={() => { setUnsafeTarget(j); setUnsafeForm({ reasonCategory: 'UNSPECIFIED', reason: '' }); }}
                                  className="px-3 py-1.5 min-h-[40px] rounded-lg border border-red-800/40 bg-red-950/20 text-[10px] font-medium text-red-300 hover:bg-red-900/30 transition-colors disabled:opacity-50">
                                  I feel unsafe
                                </button>
                                <button disabled={!!journeyBusy} onClick={() => journeyAction(j, (id) => emergencyService.completeJourney(id), 'Complete')}
                                  className="px-3 py-1.5 min-h-[40px] rounded-lg border border-green-800/40 bg-green-950/20 text-[10px] font-medium text-green-300 hover:bg-green-900/30 transition-colors disabled:opacity-50">
                                  Complete
                                </button>
                                <button disabled={!!journeyBusy} onClick={() => journeyAction(j, (id) => emergencyService.abortJourney(id, 'No longer needed'), 'Abort')}
                                  className="px-3 py-1.5 min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 text-[10px] font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-200/70 dark:bg-slate-800/40 transition-colors disabled:opacity-50">
                                  End journey
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="mt-3 text-[9px] text-slate-600">
                      Location is captured once at journey start (with your consent) and at each check-in you confirm; no continuous GPS tracking is claimed.
                    </p>
                  </Panel>

                  {/* SEARCH MY SAFETY RECORDS */}
                  <Panel title="Search My Safety Records" icon={<MagnifyingGlassIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">ACL-clamped to your records</span>}>
                    <div className="flex gap-2">
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && doSearch()}
                        placeholder="Search your safety records"
                        aria-label="Search your safety records"
                        className="flex-1 detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600"
                      />
                      <button onClick={doSearch} disabled={searching || !searchQuery.trim()}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white detectra-btn-primary rounded-xl disabled:opacity-50">
                        {searching ? <ArrowPathIcon className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" /> : <MagnifyingGlassIcon className="h-3.5 w-3.5" />}
                        Search
                      </button>
                    </div>
                    {searchError && <p className="mt-2 text-[11px] text-red-300">{searchError}</p>}
                    {searchResults && (
                      <div className="mt-3">
                        <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-2">
                          {searchResults.total} result{searchResults.total === 1 ? '' : 's'} · restricted to records you can access
                        </p>
                        {searchResults.results.length === 0 ? (
                          <p className="text-[11px] text-slate-500">No visible records match this query — restricted records are excluded by access control.</p>
                        ) : (
                          <div className="space-y-2">
                            {searchResults.results.slice(0, 6).map((r, i) => (
                              <div key={i} className="rounded-xl border border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3">
                                <p className="text-[10px] uppercase tracking-wider text-indigo-300">{label(r.title || r.type || 'record')}</p>
                                {r.snippet && <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">{r.snippet}</p>}
                                <p className="mt-1 text-[9px] text-slate-600">{timeAgo(r.createdAt)} · sensitivity {label(r.sensitivity || 'normal')}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </Panel>
                </div>

                {/* ---------- RIGHT COLUMN ---------- */}
                <div className="space-y-6">
                  {/* SAFETY ATTENTION */}
                  <Panel title="Safety Attention" icon={<ExclamationTriangleIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">escalated / fresh</span>}>
                    {attentionEvents.length === 0 ? (
                      <p className="text-xs text-slate-500">Everything looks clear right now.</p>
                    ) : (
                      <div className="space-y-2">
                        {attentionEvents.slice(0, 5).map((ev) => (
                          <Link key={ev.eventId} to={`/safety/emergency/${ev.eventId}`}
                            className="flex items-center gap-2 rounded-xl border border-orange-800/30 bg-orange-950/10 p-3 hover:border-orange-500/50 transition-colors">
                            <ExclamationTriangleIcon className="h-4 w-4 text-orange-300 shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="text-[11px] text-slate-700 dark:text-slate-300 truncate">{label(ev.type)} · {label(ev.status)}</p>
                              <p className="text-[10px] text-slate-500">{timeAgo(ev.createdAt)} · {shortId(ev.eventId)}</p>
                            </div>
                            <ChevronRightIcon className="h-3.5 w-3.5 text-slate-600" />
                          </Link>
                        ))}
                      </div>
                    )}
                  </Panel>

                  {/* EMERGENCY CONTACTS */}
                  <Panel title="Emergency Contacts" icon={<PhoneIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">yours · {contacts.length}</span>}>
                    {contactMsg && (
                      <div className={`mb-3 rounded-xl border p-3 text-[11px] ${contactMsg.type === 'ok' ? 'border-green-800/40 bg-green-950/30 text-green-300' : 'border-red-800/40 bg-red-950/30 text-red-300'}`}>
                        {contactMsg.text}
                      </div>
                    )}
                    {contacts.length === 0 ? <p className="text-xs text-slate-500">No emergency contacts yet. Add people you trust who can act on your behalf in an emergency.</p> : (
                      <ul className="space-y-2">
                        {contacts.map((c) => (
                          <li key={c._id} className="rounded-xl border border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3">
                            <div className="flex items-center gap-2">
                              <UsersIcon className="h-4 w-4 text-indigo-400 shrink-0" />
                              <p className="text-[11px] font-medium text-slate-800 dark:text-slate-200">{c.name}</p>
                              {c.isPrimary && <span className="rounded-full border border-sky-800/40 bg-sky-950/30 px-2 py-0.5 text-[9px] font-semibold text-sky-300">Primary</span>}
                            </div>
                            <p className="mt-1 text-[10px] text-slate-600 dark:text-slate-400">{c.phone}{c.relationship ? ` · ${c.relationship}` : ''}</p>
                            <p className="mt-0.5 text-[9px] text-slate-600">
                              {c.consentToShareInEmergency ? 'Consent to share in emergency · yes' : 'Consent to share in emergency · not given'}
                            </p>
                            <div className="mt-2 flex items-center gap-2">
                              {!c.isPrimary && (
                                <button disabled={!!contactBusy} onClick={() => setPrimary(c)}
                                  className="px-2.5 py-1 rounded-lg border border-sky-800/40 bg-sky-950/20 text-[10px] font-medium text-sky-300 hover:bg-sky-900/30 transition-colors disabled:opacity-50">
                                  Set primary
                                </button>
                              )}
                              <button disabled={!!contactBusy} onClick={() => removeContact(c)}
                                aria-label={`Remove contact ${c.name}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-900/40 bg-red-950/20 text-[10px] font-medium text-red-300 hover:bg-red-900/30 transition-colors disabled:opacity-50">
                                <TrashIcon className="h-3 w-3" /> Remove
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    <button onClick={() => setAddContactOpen((v) => !v)}
                      className="mt-3 inline-flex items-center gap-2 rounded-xl border border-indigo-800/40 bg-indigo-950/30 px-3 py-2 text-[11px] font-medium text-indigo-300 hover:bg-indigo-900/40 transition-colors">
                      {addContactOpen ? 'Cancel' : (<><PlusIcon className="h-3.5 w-3.5" /> Add contact</>)}
                    </button>
                    {addContactOpen && (
                      <form onSubmit={addContact} className="mt-3 rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 p-3 space-y-2">
                        <input required value={contactForm.name} onChange={(e) => setContactForm((f) => ({ ...f, name: e.target.value }))}
                          placeholder="Full name" maxLength={200}
                          aria-label="Contact full name"
                          className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600" />
                        <input required value={contactForm.phone} onChange={(e) => setContactForm((f) => ({ ...f, phone: e.target.value }))}
                          placeholder="Phone number" maxLength={30}
                          aria-label="Contact phone number"
                          className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600" />
                        <input value={contactForm.relationship} onChange={(e) => setContactForm((f) => ({ ...f, relationship: e.target.value }))}
                          placeholder="Relationship (optional)" maxLength={100}
                          aria-label="Relationship"
                          className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600" />
                        <div className="flex flex-wrap gap-4 text-[10px] text-slate-600 dark:text-slate-400">
                          <label className="inline-flex items-center gap-2">
                            <input type="checkbox" checked={contactForm.isPrimary}
                              onChange={(e) => setContactForm((f) => ({ ...f, isPrimary: e.target.checked }))}
                              className="accent-sky-500" />
                            Set as primary
                          </label>
                          <label className="inline-flex items-center gap-2">
                            <input type="checkbox" checked={contactForm.consentToShareInEmergency}
                              onChange={(e) => setContactForm((f) => ({ ...f, consentToShareInEmergency: e.target.checked }))}
                              className="accent-sky-500" />
                            Consent to share in emergency
                          </label>
                        </div>
                        <button disabled={contactBusy === 'add'}
                          className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white transition-colors">
                          {contactBusy === 'add' ? 'Saving…' : 'Save contact'}
                        </button>
                      </form>
                    )}
                    <p className="mt-3 text-[9px] text-slate-600">Contacts are private to your account and not visible to other users.</p>
                  </Panel>

                  {/* SAFETY ASSISTANT (AI advisory, advisory only) */}
                  <Panel title="Safety Assistant" icon={<SparklesIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">rule-based advisory</span>}>
                    {advisoryEvents.length === 0 ? (
                      <p className="text-xs text-slate-500">No advisory has been generated on your records yet.</p>
                    ) : (
                      <div className="space-y-3">
                        {advisoryEvents.map((ev) => (
                          <div key={ev.eventId} className="rounded-xl border border-indigo-800/30 bg-indigo-950/10 p-3">
                            <div className="flex flex-wrap items-center gap-2 mb-1.5">
                              <span className="text-[10px] uppercase tracking-wider text-indigo-300">{label(ev.type)}</span>
                              <PriorityPill priority={ev.aiAdvisory.recommendedPriority} />
                              <span className="ml-auto text-[9px] text-slate-600">{ev.aiAdvisory.model} · {timeAgo(ev.aiAdvisory.generatedAt)}</span>
                            </div>
                            {ev.aiAdvisory.analysis && <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">{ev.aiAdvisory.analysis}</p>}
                          </div>
                        ))}
                        <p className="text-[9px] text-slate-600 italic leading-relaxed">
                          Advisory only. It never replaces responders, makes emergency decisions, or claims to contact authorities.
                          In an emergency, rely on the SOS action above and your local emergency services.
                        </p>
                      </div>
                    )}
                  </Panel>

                  {/* SAFETY GUIDANCE */}
                  <Panel title="Safety Guidance" icon={<BookOpenIcon className="h-4 w-4" />}>
                    <ul className="space-y-2 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      <li className="flex gap-2"><span className="text-slate-600">1.</span> If you are in immediate danger, move to safety and contact your local emergency number first.</li>
                      <li className="flex gap-2"><span className="text-slate-600">2.</span> Raise an SOS using the button above; location is transmitted only while sharing is enabled.</li>
                      <li className="flex gap-2"><span className="text-slate-600">3.</span> Keep your emergency contacts updated with people who can act on your behalf.</li>
                      <li className="flex gap-2"><span className="text-slate-600">4.</span> For a journey, start a Safe Journey and check in at the scheduled times.</li>
                      <li className="flex gap-2"><span className="text-slate-600">5.</span> After an SOS, confirm you are safe from the event detail page.</li>
                    </ul>
                    <p className="mt-3 rounded-xl border border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3 text-[10px] text-slate-500">
                      Static guidance only — not generated by AI, and never a substitute for emergency services.
                    </p>
                  </Panel>

                  {/* SENSITIVITY & PRIVACY */}
                  <Panel title="Sensitivity & Privacy" icon={<LockClosedIcon className="h-4 w-4" />}>
                    <div className="space-y-1.5 text-[10px] text-slate-500">
                      <p className="flex items-center justify-between"><span>Account clearance</span><span className="text-slate-700 dark:text-slate-300 font-medium">NORMAL</span></p>
                      <p className="flex items-center justify-between"><span>Visible records</span><span className="text-slate-700 dark:text-slate-300 font-medium">only your own</span></p>
                      <p className="flex items-center justify-between"><span>Contacts &amp; journeys</span><span className="text-slate-700 dark:text-slate-300 font-medium">owner-scoped</span></p>
                      <p className="flex items-center justify-between"><span>Location surfacing</span><span className="text-slate-600 dark:text-slate-400">you control sharing</span></p>
                      <p className="flex items-center justify-between"><span>Threat / harassment</span><span className="text-slate-700 dark:text-slate-300 font-medium">stay safety records</span></p>
                      <p className="flex items-center justify-between"><span>Admin / investigation tools</span><span className="text-red-300 font-medium">not exposed</span></p>
                    </div>
                  </Panel>

                  {/* RECENT SAFETY ACTIVITY */}
                  <Panel title="Recent Activity" icon={<ClockIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">from your events</span>}>
                    {activityRows.length === 0 ? <p className="text-xs text-slate-500">No activity yet.</p> : (
                      <div className="space-y-2">
                        {activityRows.map((a) => (
                          <div key={a.key} className="flex items-start gap-2 text-[11px]">
                            <StatusBadge status={a.status} />
                            <div className="flex-1 min-w-0">
                              <p className="text-slate-600 dark:text-slate-400 truncate">{a.note}</p>
                              <p className="text-slate-600 mt-0.5">{label(a.type)} · {timeAgo(a.at)}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Panel>
                </div>
              </div>

              {/* FOOTER NOTE */}
              <div className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800/60 bg-slate-50 dark:bg-slate-900/30 p-4 text-[10px] text-slate-600">
                <p className="flex items-center gap-2">
                  <CheckCircleIcon className="h-3.5 w-3.5 text-emerald-400" />
                  All figures are your own records served by the Detectra safety backend. Threat and harassment reports remain
                  survivorship records — they are not automatically turned into investigation cases.
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {unsafeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="women-unsafe-title">
          <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={() => setUnsafeTarget(null)} />
          <div className="relative w-full max-w-sm detectra-card bg-white/95 dark:bg-slate-900/95 border-amber-500/30 p-6">
            <div className="flex items-start justify-between gap-4">
              <p id="women-unsafe-title" className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                <ExclamationTriangleIcon className="h-5 w-5 text-amber-400" /> I feel unsafe
              </p>
              <button onClick={() => setUnsafeTarget(null)} aria-label="Close dialog" className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"><span className="text-lg leading-none">×</span></button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-4">
              This adds a categorized safety report to your journey — responders can see it in the emergency feed alongside SOS alerts. Use the SOS button above for an emergency.
            </p>
            <label htmlFor="women-unsafe-why" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">What is making you feel unsafe?</label>
            <select
              id="women-unsafe-why"
              value={unsafeForm.reasonCategory}
              onChange={(e) => setUnsafeForm((f) => ({ ...f, reasonCategory: e.target.value }))}
              className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200"
            >
              {Object.entries(UNSAFE_REASON_LABELS).map(([value, labelText]) => <option key={value} value={value}>{labelText}</option>)}
            </select>
            <label htmlFor="women-unsafe-reason" className="block text-xs text-slate-600 dark:text-slate-400 mt-3 mb-1">More detail (optional)</label>
            <textarea
              id="women-unsafe-reason"
              value={unsafeForm.reason}
              onChange={(e) => setUnsafeForm((f) => ({ ...f, reason: e.target.value }))}
              maxLength={1000}
              rows={3}
              placeholder="Tell responders as much as you feel comfortable sharing"
              className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-600"
            />
            <div className="flex gap-2 justify-end mt-5">
              <button onClick={() => setUnsafeTarget(null)} className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Cancel</button>
              <button onClick={submitUnsafe} disabled={!!journeyBusy} className="px-4 py-2 text-xs font-medium bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded-xl transition-colors">
                {journeyBusy ? 'Reporting...' : 'Report unsafe'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}