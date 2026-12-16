import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldExclamationIcon,
  ExclamationTriangleIcon,
  MapPinIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  LockClosedIcon,
  FunnelIcon,
  ChevronRightIcon,
  UsersIcon,
  BellAlertIcon,
  DocumentTextIcon,
  SignalIcon,
  BoltIcon,
  ArrowUpOnSquareIcon,
  ClockIcon,
  TruckIcon,
  ScaleIcon,
  BuildingOffice2Icon,
  UserIcon,
  MapIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import Layout from '../../components/common/Layout';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import emergencyService from '../../services/emergency.service';
import escalationService from '../../services/escalation.service';
import caseService from '../../services/case.service';
import { describeApiError } from '../../utils/requestErrors';

const ACTIVE = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'];
const SOS_TYPES = ['SOS', 'SILENT_SOS', 'VOICE_SOS'];
const RESPONDABLE = ACTIVE.concat(['SAFE']);

const PRIORITY_META = {
  CRITICAL: { label: 'Critical', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
  HIGH: { label: 'High', badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300' },
  MEDIUM: { label: 'Medium', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  LOW: { label: 'Low', badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' },
};

const STATUS_META = {
  TRIGGERED: { badge: 'border-red-500/40 bg-red-500/10 text-red-300', dot: 'bg-red-400' },
  CONFIRMED: { badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300', dot: 'bg-amber-400' },
  ACKNOWLEDGED: { badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300', dot: 'bg-orange-400' },
  RESPONDING: { badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300', dot: 'bg-orange-400' },
  SAFE: { badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' },
  RESOLVED: { badge: 'border-green-500/40 bg-green-500/10 text-green-300', dot: 'bg-green-400' },
  CANCELLED: { badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400' },
  ESCALATED: { badge: 'border-purple-500/40 bg-purple-500/10 text-purple-300', dot: 'bg-purple-400' },
};

const JOURNEY_STATUS_META = {
  ACTIVE: { label: 'Tracking', badge: 'border-sky-500/40 bg-sky-500/10 text-sky-300', dot: 'bg-sky-400' },
  ON_TRACK: { label: 'On track', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' },
  CHECKED_IN: { label: 'Checked in', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' },
  DELAYED: { label: 'Delayed', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300', dot: 'bg-amber-400' },
  USER_FEELS_UNSAFE: { label: 'User feels unsafe', badge: 'border-red-500/50 bg-red-500/10 text-red-300', dot: 'bg-red-400' },
  COMPLETED: { label: 'Completed', badge: 'border-green-500/40 bg-green-500/10 text-green-300', dot: 'bg-green-400' },
  MISSED_CHECK_IN: { label: 'Missed check-in', badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300', dot: 'bg-orange-400' },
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

const QUEUE_FILTERS = [
  { key: 'All', hint: 'all events' },
  { key: 'Active', params: { status: ACTIVE.join(',') }, hint: 'TRIGGERED → ESCALATED' },
  { key: 'SOS', params: { type: SOS_TYPES.join(',') }, hint: 'SOS / silent / voice' },
  { key: 'Unsafe', derived: 'unsafe', hint: 'linked journey' },
  { key: 'Delayed', derived: 'delayed', hint: 'linked journey' },
  { key: 'Responding', params: { status: 'RESPONDING' }, hint: 'in response' },
  { key: 'Resolved', params: { status: 'RESOLVED' }, hint: 'closed' },
];

// The three hand-off destinations that actually exist in the model. This is an
// internal, auditable record: selecting "Police" does not contact the police,
// and the dialog says so in as many words.
const ESCALATION_TARGETS = [
  { value: 'POLICE', label: 'Forward to Police', icon: BuildingOffice2Icon },
  { value: 'LEGAL_OFFICER', label: 'Forward to Legal Officer', icon: ScaleIcon },
  { value: 'BOTH', label: 'Forward to Both', icon: ShieldCheckIcon },
];

const ESCALATION_STATUS_META = {
  PENDING: { label: 'Pending', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  COMPLETED: { label: 'Completed', badge: 'border-green-500/40 bg-green-500/10 text-green-300' },
  CANCELLED: { label: 'Cancelled', badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' },
};

function cut(s, n) { return s && s.length > n ? s.slice(0, n) + '…' : s || ''; }
function timeAgo(d) {
  if (!d) return '—';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function shortId(v) { return v ? String(v).slice(-8) : '—'; }
function label(v) { return v ? v.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : '—'; }
function fmtTime(d) { return d ? new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; }
function coordsText(loc) {
  if (!loc) return null;
  if (loc.lat != null && loc.lng != null) return `${Number(loc.lat).toFixed(4)}, ${Number(loc.lng).toFixed(4)}`;
  return null;
}

function StatusPill({ status }) {
  const m = STATUS_META[status] || { badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${m.badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
      {label(status)}
    </span>
  );
}

function PriorityPill({ priority }) {
  const m = PRIORITY_META[priority] || PRIORITY_META.MEDIUM;
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${m.badge}`}>{m.label}</span>;
}

function Panel({ title, icon, right, children, className = '', id }) {
  return (
    <section id={id} className={`detectra-glass-card rounded-2xl p-5 sm:p-6 ${className}`}>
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

export default function SafetyResponderDashboard() {
  const { user, role } = useAuth();
  const [allEvents, setAllEvents] = useState([]);
  const [queueEvents, setQueueEvents] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [queueLoading, setQueueLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [queueFilter, setQueueFilter] = useState('All');
  const [selectedId, setSelectedId] = useState('');
  const [escalateReason, setEscalateReason] = useState('');
  const [priority, setPriority] = useState('HIGH');
  const [priorityReason, setPriorityReason] = useState('');
  const [linkCaseId, setLinkCaseId] = useState('');
  const [acting, setActing] = useState('');
  const [actionMsg, setActionMsg] = useState(null);
  const [escalations, setEscalations] = useState([]);
  const [escalationLoading, setEscalationLoading] = useState(false);
  const [escalateTargetOpen, setEscalateTargetOpen] = useState(false);
  const [escForm, setEscForm] = useState({
    target: 'POLICE',
    urgency: 'HIGH',
    reason: '',
    summary: '',
    includeLocation: true,
    includeWomanInfo: true,
  });
  const [escBusy, setEscBusy] = useState(false);
  const [escMsg, setEscMsg] = useState(null);

  // The five dashboard cards. These are COUNTS FROM THE SERVER, not arithmetic
  // over the 100 events this page happens to have loaded: a client-side count
  // of a capped page under-reports the moment the queue outgrows the page, and an
  // under-reported emergency count is worse than none because it looks calm.
  const [board, setBoard] = useState(null);
  const [counts, setCounts] = useState(null);
  const [countsError, setCountsError] = useState(null);
  const [asOf, setAsOf] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);

  // Overdue journeys: an ATTENTION signal, never an emergency. Kept in its own
  // state and its own panel so it can never be read as part of the emergency
  // queue, which is what "overdue ≠ emergency" has to mean in the interface.
  const [overdue, setOverdue] = useState([]);
  const [overdueLoading, setOverdueLoading] = useState(false);
  const [overdueError, setOverdueError] = useState(null);
  const [overdueOpen, setOverdueOpen] = useState('');
  const [overdueReason, setOverdueReason] = useState({});
  const [overdueBusy, setOverdueBusy] = useState('');

  const loadOverdue = useCallback(async () => {
    setOverdueLoading(true);
    setOverdueError(null);
    try {
      const res = await emergencyService.overdueAttention({ limit: 25 });
      setOverdue(res?.data?.data?.journeys || []);
    } catch (err) {
      // A responder without the permission, or a backend that is down, must not
      // take the emergency dashboard with it.
      setOverdue([]);
      setOverdueError(describeApiError(err, 'Unable to load overdue journeys.'));
    } finally {
      setOverdueLoading(false);
    }
  }, []);

  const acknowledgeOverdue = async (journeyId) => {
    setOverdueBusy(journeyId);
    try {
      await emergencyService.acknowledgeAttention(journeyId);
      await loadOverdue();
    } catch (err) {
      setOverdueError(describeApiError(err, 'Unable to acknowledge this journey.'));
    } finally {
      setOverdueBusy('');
    }
  };

  const escalateOverdue = async (journeyId) => {
    const reason = (overdueReason[journeyId] || '').trim();
    if (!reason) {
      setOverdueError('A written reason is required before raising attention on a journey.');
      return;
    }
    setOverdueBusy(journeyId);
    try {
      await emergencyService.escalateAttention(journeyId, reason);
      setOverdueReason((prev) => ({ ...prev, [journeyId]: '' }));
      await loadOverdue();
    } catch (err) {
      setOverdueError(describeApiError(err, 'Unable to raise attention on this journey.'));
    } finally {
      setOverdueBusy('');
    }
  };

  const loadCounts = useCallback(async () => {
    try {
      const res = await emergencyService.responderDashboard();
      const data = res?.data?.data;
      setBoard(data || null);
      setCounts(data?.counts || null);
      setAsOf(data?.asOf || null);
      setLastRefresh(new Date());
      setCountsError(null);
    } catch (err) {
      // Left null on purpose. A failed count must read as "unavailable", never
      // as 0 — a dashboard that silently shows zero emergencies because the
      // request failed is the most dangerous screen in the product.
      setBoard(null);
      setCounts(null);
      setCountsError(describeApiError(err, 'Unable to load live counts.'));
    }
  }, []);

  const loadEscalations = useCallback(async () => {
    setEscalationLoading(true);
    try {
      const res = await escalationService.listEscalations({ page: 1, limit: 8 });
      setEscalations(res?.data?.data?.escalations || []);
    } catch {
      setEscalations([]);
    } finally {
      setEscalationLoading(false);
    }
  }, []);

  const loadFeed = useCallback(async () => {
    const errs = {};
    try {
      const [evRes, conRes, caseRes] = await Promise.all([
        emergencyService.listEvents({ limit: 100 }),
        emergencyService.listContacts().catch(() => ({ data: null })),
        caseService.getAll({ limit: 50 }).catch(() => ({ data: null })),
      ]);
      const list = evRes?.data?.data?.events || [];
      setAllEvents(list);
      setQueueEvents(list);
      setSelectedId((prev) => prev || list[0]?.eventId || '');
      const conList = conRes?.data?.data ?? conRes?.data;
      setContacts(Array.isArray(conList) ? conList : []);
      setCases(caseRes?.data?.data?.cases || caseRes?.data?.cases || []);
    } catch (err) {
      errs.main = describeApiError(err, 'Unable to load safety data.');
    } finally {
      setLoading(false);
      setErrors(errs);
    }
  }, []);

  useEffect(() => {
    loadFeed();
    loadEscalations();
    loadOverdue();
    loadCounts();
  }, [loadFeed, loadEscalations, loadOverdue, loadCounts]);

  // A responder works this screen while something is happening, so it has to
  // update on its own. 30s, and only while the tab is visible: polling a live
  // emergency queue in a background tab is how a dashboard ends up hammering the
  // backend with requests nobody is reading. The interval is torn down on
  // unmount, and a manual refresh re-reads everything.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      loadCounts();
    };
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [loadCounts]);

  const applyQueueFilter = useCallback(async (key) => {
    const f = QUEUE_FILTERS.find((x) => x.key === key) || QUEUE_FILTERS[0];
    setQueueFilter(f.key);
    setQueueLoading(true);
    try {
      if (f.derived === 'unsafe') {
        setQueueEvents(allEvents.filter((e) => (e.journeys || []).some((j) => j.status === 'USER_FEELS_UNSAFE')));
      } else if (f.derived === 'delayed') {
        setQueueEvents(allEvents.filter((e) => (e.journeys || []).some((j) => j.status === 'DELAYED')));
      } else {
        const res = await emergencyService.listEvents({ ...(f.params || {}), limit: 100 });
        setQueueEvents(res?.data?.data?.events || []);
      }
    } catch (err) {
      setErrors((prev) => ({ ...prev, queue: describeApiError(err, 'Unable to apply queue filter.') }));
    } finally {
      setQueueLoading(false);
    }
  }, [allEvents]);

  const active = useMemo(() => allEvents.filter((e) => ACTIVE.includes(e.status)), [allEvents]);
  const sosActive = useMemo(() => allEvents.filter((e) => SOS_TYPES.includes(e.type) && ACTIVE.includes(e.status)), [allEvents]);
  const linkedJourneyEvents = useMemo(() => allEvents.filter((e) => (e.journeys || []).length > 0), [allEvents]);
  // "I feel unsafe" is its own report type, so it gets its own list rather than
  // being found by scanning journey badges inside a general queue.
  const feelUnsafeActive = useMemo(
    () => allEvents.filter((e) => e.type === 'THREAT_REPORT' && ACTIVE.includes(e.status)),
    [allEvents]
  );
  const journeyCount = useMemo(() => allEvents.reduce((n, e) => n + ((e.journeys || []).length || 0), 0), [allEvents]);
  const attention = useMemo(
    () => allEvents.filter(
      (e) =>
        (['ESCALATED', 'TRIGGERED', 'CONFIRMED'].includes(e.status) && e.priority !== 'LOW') ||
        (e.journeys || []).some((j) => j.status === 'USER_FEELS_UNSAFE'),
    ),
    [allEvents],
  );

  // The number the whole screen exists to answer. Taken from the server rather
  // than re-summed from the four cards, so the headline can never drift from
  // the counts it is made of.
  const requiresAttention = board ? board.requiresAttention : null;

  // One question, five answers, one of each tone the brief asks for: red only
  // for a real SOS, orange for something that needs attention, green for the
  // normal state. The counts come from the server; `counts === null` renders as
  // an explicit unavailable state rather than a zero.
  const countCards = [
    {
      key: 'activeSos',
      label: 'Active SOS',
      icon: BellAlertIcon,
      value: counts?.activeSos,
      tone: 'text-red-300',
      ring: 'border-red-800/40',
      sub: 'SOS · silent · voice',
      to: '/safety/emergency',
    },
    {
      key: 'feelUnsafe',
      label: 'Feel unsafe',
      icon: ShieldExclamationIcon,
      value: counts?.feelUnsafe,
      tone: 'text-orange-300',
      ring: 'border-orange-700/40',
      sub: 'reports awaiting a responder',
      to: '/safety/emergency',
    },
    {
      key: 'overdueJourneys',
      label: 'Overdue journeys',
      icon: ClockIcon,
      value: counts?.overdueJourneys,
      tone: 'text-orange-300',
      ring: 'border-orange-700/40',
      sub: 'attention required · not an emergency',
      // The overdue panel is on this same page, so its card is an in-page jump
      // rather than a link that would reload the board and lose the filter.
      anchor: 'panel-overdue',
    },
    {
      key: 'activeJourneys',
      label: 'Active journeys',
      icon: TruckIcon,
      value: counts?.activeJourneys,
      tone: 'text-emerald-300',
      ring: 'border-emerald-800/40',
      sub: 'women currently travelling',
      to: '/safety/journeys',
    },
    {
      key: 'openEscalations',
      label: 'Open escalations',
      icon: ScaleIcon,
      value: counts?.openEscalations,
      tone: 'text-slate-800 dark:text-slate-200',
      ring: 'border-slate-300 dark:border-slate-700/40',
      sub: 'forwarded to police / legal',
      to: '/safety/escalations',
    },
  ];

  const selected = queueEvents.find((e) => e.eventId === selectedId) || queueEvents[0] || null;

  const refresh = useCallback(async () => {
    await Promise.all([loadFeed(), loadOverdue(), loadCounts()]);
    applyQueueFilter(queueFilter);
  }, [loadFeed, applyQueueFilter, queueFilter, loadOverdue, loadCounts]);

  const act = async (fn, label) => {
    if (!selected) return;
    setActing(label); setActionMsg(null);
    try {
      await fn(selected.eventId);
      await refresh();
      setActionMsg({ type: 'ok', text: `${label} completed for ${selected.eventId.slice(0, 8)}.` });
    } catch (err) {
      setActionMsg({ type: 'err', text: describeApiError(err, `${label} failed.`) });
      await refresh();
    } finally { setActing(''); }
  };

  const createEscalation = async (e) => {
    e.preventDefault();
    if (!selected || escBusy) return;
    setEscBusy(true);
    setEscMsg(null);
    try {
      await escalationService.createEscalation({
        sourceEventId: selected.eventId,
        target: escForm.target,
        urgency: escForm.urgency,
        reason: escForm.reason.trim(),
        summary: escForm.summary.trim() || undefined,
        includeLocation: escForm.includeLocation,
        includeWomanInfo: escForm.includeWomanInfo,
      });
      setEscMsg({ type: 'ok', text: 'Escalation recorded. No external dispatch is sent — follow-up happens through official channels, and the event is not changed.' });
      setEscalateTargetOpen(false);
      setEscForm({ target: 'POLICE', urgency: 'HIGH', reason: '', summary: '', includeLocation: true, includeWomanInfo: true });
      loadEscalations();
    } catch (err) {
      setEscMsg({ type: 'err', text: describeApiError(err, 'Escalation could not be created.') });
    } finally {
      setEscBusy(false);
    }
  };

  const journeyThreat = (journeys) => {
    const unsafe = (journeys || []).find((j) => j.status === 'USER_FEELS_UNSAFE');
    if (unsafe) return { kind: 'unsafe', journey: unsafe };
    const delayed = (journeys || []).find((j) => j.status === 'DELAYED');
    if (delayed) return { kind: 'delayed', journey: delayed };
    return { kind: null };
  };

  const renderQueuedRow = (ev) => {
    const t = TYPE_META[ev.type] || TYPE_META.OTHER;
    const linked = ev.caseCreatedId ? String(ev.caseCreatedId) : null;
    return (
      <Link
        key={ev._id || ev.eventId}
        to={`/safety/emergency/${ev.eventId}`}
        className="group block rounded-xl border border-slate-300 dark:border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3 hover:border-indigo-500/40 transition-colors"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-[11px] font-semibold uppercase tracking-wide ${t.tone}`}>{t.label}</span>
          <StatusPill status={ev.status} />
          <PriorityPill priority={ev.priority} />
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300">
            <UserIcon className="h-3 w-3 text-slate-500" /> {ev.reportedBy?.name || 'Anonymous report'}
          </span>
          <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-slate-600">
            <ClockIcon className="h-3 w-3" /> {timeAgo(ev.createdAt)}
          </span>
        </div>
        {ev.description && <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-1">{ev.description}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
          {ev.locationShared && ev.location ? (
            <span className="inline-flex items-center gap-1 text-green-400"><MapPinIcon className="h-3 w-3" /> {cut(coordsText(ev.location) || ev.location.address || 'Location shared', 42)}</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-slate-600"><MapPinIcon className="h-3 w-3" /> No shared location</span>
          )}
          {ev.assignedResponder ? <span className="text-slate-500">responder · {shortId(ev.assignedResponder)}</span> : null}
          {linked && <span className="text-indigo-300">case #{shortId(linked)}</span>}
          <span className="group-hover:text-indigo-400 ml-auto inline-flex items-center gap-0.5 transition-colors">Open detail <ChevronRightIcon className="h-3 w-3" /></span>
        </div>
      </Link>
    );
  };

  const renderUnsafeRow = (ev) => (
    <Link
      key={ev._id || ev.eventId}
      to={`/safety/emergency/${ev.eventId}`}
      className="group block rounded-xl border border-orange-800/30 bg-orange-950/10 p-3 hover:border-orange-500/50 transition-colors"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/50 bg-orange-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-orange-300">
          <ShieldExclamationIcon className="h-3 w-3" /> Feel unsafe
        </span>
        <StatusPill status={ev.status} />
        <PriorityPill priority={ev.priority} />
        <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-slate-600">
          <ClockIcon className="h-3 w-3" /> {timeAgo(ev.createdAt)}
        </span>
      </div>
      <div className="mt-1.5 space-y-1 text-[10px] text-slate-600 dark:text-slate-400">
        <p className="flex items-start gap-1.5">
          <UserIcon className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
          <span className="text-slate-800 dark:text-slate-200">{ev.reportedBy?.name || 'Anonymous report'}</span>
        </p>
        <p className="flex items-start gap-1.5">
          <MapPinIcon className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
          {ev.locationShared && ev.location
            ? <span className="text-emerald-300">{cut(coordsText(ev.location) || ev.location.address || 'Location shared', 44)}</span>
            : <span className="text-slate-600">No shared location</span>}
        </p>
        <p className="flex items-start gap-1.5">
          <TruckIcon className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
          {(ev.journeys || []).length
            ? <span>{ev.journeys.map((j) => j.destination || j.journeyId).filter(Boolean).join(' → ') || `${ev.journeys.length} linked journey`}</span>
            : <span className="text-slate-600">No linked journey</span>}
        </p>
        <p className="flex items-start gap-1.5">
          <ExclamationTriangleIcon className="mt-0.5 h-3 w-3 shrink-0 text-orange-400" />
          <span className="text-orange-200">Reason · {label(ev.reason) || 'Unspecified'}</span>
        </p>
        {ev.description && <p className="pl-[18px] text-slate-600 dark:text-slate-400 line-clamp-2">“{ev.description}”</p>}
      </div>
      <p className="mt-1.5 text-[9px] text-slate-600 group-hover:text-orange-300">
        Open detail to acknowledge, respond, escalate or resolve
      </p>
    </Link>
  );

  const renderJourneyRow = (ev) => {
    const threats = journeyThreat(ev.journeys);
    const isSosActive = SOS_TYPES.includes(ev.type) && ACTIVE.includes(ev.status);
    return (
      <Link
        key={ev._id || ev.eventId}
        to={`/safety/emergency/${ev.eventId}`}
        className="group block rounded-xl border border-slate-300 dark:border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3 hover:border-indigo-500/40 transition-colors"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-[11px] font-semibold uppercase tracking-wide ${TYPE_META[ev.type]?.tone || 'text-slate-700 dark:text-slate-300'}`}>{TYPE_META[ev.type]?.label || label(ev.type)}</span>
          <StatusPill status={ev.status} />
          {threats.kind === 'unsafe' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-500/50 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300">
              <ExclamationTriangleIcon className="h-3 w-3" /> USER FEELS UNSAFE
            </span>
          )}
          {threats.kind === 'delayed' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">Delayed</span>
          )}
          {isSosActive && !threats.kind && (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300">SOS ACTIVE</span>
          )}
          <span className="ml-auto text-[10px] text-slate-600">{timeAgo(ev.createdAt)}</span>
        </div>
        <div className="mt-2 space-y-1.5">
          {(ev.journeys || []).map((j) => {
            const jm = JOURNEY_STATUS_META[j.status] || { label: j.status || '—', badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400' };
            return (
              <div key={j.journeyId || j._id} className="rounded-lg border border-slate-300 dark:border-slate-700/30 bg-slate-100 dark:bg-slate-950/30 px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <span className="text-slate-700 dark:text-slate-300 font-medium">{j.journeyId || 'journey'}</span>
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${jm.badge}`}>
                    <span className={`h-1 w-1 rounded-full ${jm.dot}`} /> {jm.label}
                  </span>
                  <span className="text-slate-600">mode · {label(j.locationMode) || '—'}</span>
                  {j.vehicleType && (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <TruckIcon className="h-3 w-3" /> {label(j.vehicleType)}
                      {j.vehicleNumber ? ` · ${j.vehicleNumber}` : ''}
                    </span>
                  )}
                  {(j.destination || j.destinationLocation?.address) && (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <MapIcon className="h-3 w-3" /> {cut(j.destination || j.destinationLocation.address, 30)}
                    </span>
                  )}
                  {j.expectedArrivalAt && (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <ClockIcon className="h-3 w-3" /> expected {fmtTime(j.expectedArrivalAt)}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] text-slate-500">
                  {j.lastLocation ? (
                    <span className="inline-flex items-center gap-1 text-sky-300"><MapPinIcon className="h-2.5 w-2.5" /> last known {cut(coordsText(j.lastLocation) || j.lastLocation.address || 'location', 40)} · {fmtTime(j.lastLocation.capturedAt)}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1"><MapPinIcon className="h-2.5 w-2.5" /> Location unavailable.</span>
                  )}
                  {j.lastCheckInAt && <span>last check-in {timeAgo(j.lastCheckInAt)}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </Link>
    );
  };

  return (
    <Layout>
      <div className="relative min-h-screen overflow-hidden">
        <div className="detectra-hero-gradient absolute inset-0" aria-hidden="true" />
        <div className="detectra-grid-bg absolute inset-0 opacity-40 pointer-events-none motion-reduce:hidden" aria-hidden="true" />
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">

          {/* HERO */}
          <div className="detectra-glass rounded-2xl p-6 sm:p-8 mb-6">
            <div className="flex flex-col lg:flex-row lg:items-start gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30">
                    <ShieldExclamationIcon className="h-6 w-6 text-indigo-300" />
                  </div>
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Safety Response Command</h1>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Emergency monitoring &amp; response operations</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] uppercase tracking-wider text-slate-500">
                  <span className="inline-flex items-center gap-1"><ShieldExclamationIcon className="h-3 w-3 text-indigo-400" /> Role · {role}</span>
                  <span className="inline-flex items-center gap-1"><LockClosedIcon className="h-3 w-3 text-indigo-400" /> Clearance · NORMAL</span>
                  <span className="inline-flex items-center gap-1"><BellAlertIcon className="h-3 w-3 text-indigo-400" /> Scope · managed (all reports)</span>
                  <span className="inline-flex items-center gap-1"><ArrowPathIcon className="h-3 w-3 text-indigo-400" /> Request-time data · refreshed on demand</span>
                </div>
                <WorkflowChainBanner
                  chain={['WOMEN_USER', 'SAFETY_RESPONDER', 'RESOLVED']}
                  title="Safety response chain"
                  note="WOMEN_USER → SAFETY_RESPONDER → RESOLVED. Statuses: TRIGGERED → CONFIRMED → ACKNOWLEDGED → RESPONDING → SAFE → RESOLVED (plus ESCALATED / CANCELLED). Every action below is permission-checked, status-checked, scoped and audited on the backend; no action ever runs client-side only."
                />
              </div>
              {/* These repeat counts the server already gave us. Deliberately
                  not the length of the loaded feed: the feed is capped at 100
                  events, so counting it here would put a second, smaller number
                  for the same thing directly above the real one. */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] lg:text-right">
                <div className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 px-3 py-2">
                  <p className="text-slate-500 uppercase tracking-wider">Requires attention</p>
                  <p className={`text-lg font-semibold ${counts ? 'text-orange-300' : 'text-slate-600'}`}>
                    {counts ? requiresAttention : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 px-3 py-2">
                  <p className="text-slate-500 uppercase tracking-wider">Active SOS</p>
                  <p className={`text-lg font-semibold ${counts ? 'text-red-300' : 'text-slate-600'}`}>
                    {counts ? counts.activeSos : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 px-3 py-2">
                  <p className="text-slate-500 uppercase tracking-wider">Active journeys</p>
                  <p className={`text-lg font-semibold ${counts ? 'text-emerald-300' : 'text-slate-600'}`}>
                    {counts ? counts.activeJourneys : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-900/20 px-3 py-2">
                  <p className="text-slate-500 uppercase tracking-wider">Counts</p>
                  <p className="text-lg font-semibold text-amber-300">{counts ? 'live' : 'unavailable'}</p>
                </div>
              </div>
            </div>
          </div>

          {errors.main && (
            <div className="mb-6 rounded-2xl border border-red-800/40 bg-red-950/30 p-4 text-center">
              <ExclamationTriangleIcon className="h-6 w-6 text-red-400 mx-auto mb-2" />
              <p className="text-sm text-red-300">{errors.main}</p>
              <button onClick={loadFeed} className="mt-3 inline-flex items-center gap-2 px-4 py-2 text-xs text-red-200 bg-red-900/30 hover:bg-red-800/40 rounded-lg transition-colors">
                <ArrowPathIcon className="h-3.5 w-3.5" /> Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-20"><LoadingSpinner size="lg" /></div>
          ) : (
            <>
              {/* LIVE COUNTS — server-side, refreshed every 30s */}
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <SignalIcon className={`h-3 w-3 ${counts ? 'text-emerald-400' : 'text-slate-600'}`} />
                  {counts ? 'Live counts · server' : 'Live counts unavailable'}
                  {asOf ? ` · as of ${new Date(asOf).toLocaleTimeString()}` : ''}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ArrowPathIcon className="h-3 w-3" />
                  {lastRefresh ? `Board refreshed ${lastRefresh.toLocaleTimeString()}` : 'not yet refreshed'} · auto every 30s
                </span>
              </div>
              {/* Mobile: these are the priority cards, in responder order —
                  SOS, feel unsafe, overdue, active journeys, escalations — and
                  they are tappable so a phone does not have to scroll to find
                  the queue a number refers to. Desktop: the same five cards,
                  denser. One implementation, so the two can never disagree. */}
              <nav aria-label="Safety queue by priority" className="grid grid-cols-1 gap-3 mb-4 sm:grid-cols-3 lg:grid-cols-5">
                {countCards.map((c) => {
                  const Icon = c.icon;
                  const known = typeof c.value === 'number';
                  const ring = known ? c.ring : 'border-slate-200 dark:border-slate-800/60 opacity-60';
                  // A count that could not be fetched is never a link: sending
                  // someone to a queue they cannot see teaches them the number
                  // is meaningless.
                  const inner = (
                    <>
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {c.label}
                      </p>
                      <p className={`text-3xl font-bold mt-1.5 ${known ? c.tone : 'text-slate-600'}`}>
                        {known ? c.value : '—'}
                        {known && <span className="sr-only"> items need attention</span>}
                      </p>
                      <p className="text-[11px] leading-snug text-slate-500 mt-1">
                        {known ? c.sub : 'count not available'}
                      </p>
                    </>
                  );
                  const tap = known && (c.to || c.anchor);
                  if (!tap) {
                    return (
                      <div key={c.key} className={`detectra-glass-card rounded-2xl border px-4 py-4 min-h-[104px] ${ring}`}>
                        {inner}
                      </div>
                    );
                  }
                  const cardClass = `detectra-glass-card rounded-2xl border px-4 py-4 min-h-[104px] w-full text-left transition-colors hover:border-slate-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 ${ring}`;

                  if (c.anchor) {
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(c.anchor);
                          if (el) {
                            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            // Move the keyboard with the view, so the jump is not
                            // a visual-only convenience.
                            el.setAttribute('tabindex', '-1');
                            el.focus({ preventScroll: true });
                          }
                        }}
                        aria-label={`${c.label}: ${c.value}. ${c.sub}. Go to this queue.`}
                        className={cardClass}
                      >
                        {inner}
                      </button>
                    );
                  }

                  return (
                    <Link
                      key={c.key}
                      to={c.to}
                      aria-label={`${c.label}: ${c.value}. ${c.sub}. Go to this queue.`}
                      className={cardClass}
                    >
                      {inner}
                    </Link>
                  );
                })}
              </nav>
              {countsError && (
                <div className="mb-6 rounded-xl border border-amber-800/40 bg-amber-950/20 px-4 py-3 text-xs text-amber-200">
                  {countsError} The five cards above are hidden rather than zero-filled: an unavailable count must not read as “no emergencies”.
                  <button onClick={loadCounts} className="ml-3 inline-flex items-center gap-1 underline hover:text-amber-100">
                    <ArrowPathIcon className="h-3 w-3" /> Retry
                  </button>
                </div>
              )}

              {/* ALL-CLEAR BANNER — calm when normal; only becomes urgent with real events */}
              {active.length === 0 && attention.length === 0 && (
                <div className="mb-6 rounded-2xl border border-emerald-800/40 bg-emerald-950/20 px-4 py-3 text-center">
                  <p className="text-xs text-emerald-300 font-medium">
                    No active safety situations require attention right now.
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    The board reflects request-time data only — refresh to check again.
                  </p>
                </div>
              )}

              {attention.length > 0 && (
                <div className="mb-6 rounded-2xl border border-orange-800/40 bg-orange-950/20 px-4 py-3 flex items-start gap-2">
                  <ExclamationTriangleIcon className="h-4 w-4 text-orange-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-xs text-orange-200">
                    <span className="font-semibold">{attention.length} item{attention.length === 1 ? '' : 's'} require immediate attention.</span>{' '}
                    <span className="text-orange-300/80">Escalated, unconfirmed, or journey-flagged (user feels unsafe) are listed first above the queue.</span>
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* LEFT + CENTRE COLUMN */}
                <div className="lg:col-span-2 space-y-6">
                  {/* OVERDUE JOURNEYS — ORANGE, and deliberately a separate
                      panel from the emergency attention list above. A late
                      journey is not an incident, so it does not sit in the
                      emergency queue, does not borrow its red, and cannot be
                      actioned as though an emergency existed. */}
                  <Panel id="panel-overdue" title="Attention Required — Overdue Journeys" icon={<ClockIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">attention only · not emergencies</span>}>
                    <p className="mb-3 rounded-xl border border-orange-800/30 bg-orange-950/15 px-3 py-2.5 text-[11px] leading-relaxed text-orange-200/90">
                      These journeys are past their expected arrival time. <strong>Being late is not an
                      emergency, not a crime, and does not contact the police.</strong> Your judgement
                      decides whether anything further is needed. No emergency event exists for any of
                      these, so no position and no vehicle registration number is shown.
                    </p>
                    {overdueError && (
                      <p role="alert" className="mb-3 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                        {overdueError}
                      </p>
                    )}
                    {overdueLoading && <p className="text-xs text-slate-500">Loading overdue journeys…</p>}
                    {!overdueLoading && overdue.length === 0 && (
                      <p className="text-xs text-slate-500">No journeys are past their expected arrival time.</p>
                    )}
                    <div className="space-y-2.5">
                      {overdue.map((j) => {
                        const open = overdueOpen === j.journeyId;
                        const busyRow = overdueBusy === j.journeyId;
                        return (
                          <div key={j.journeyId} className="rounded-xl border border-orange-800/30 bg-orange-950/10 p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <ClockIcon className="h-4 w-4 shrink-0 text-orange-300" aria-hidden="true" />
                              <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                                  <UserIcon className="h-3 w-3 shrink-0 text-slate-500" />
                                  {j.womanName || 'Woman'}
                                </p>
                                <p className="flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400 truncate">
                                  <MapIcon className="h-3 w-3 shrink-0 text-slate-500" />
                                  {j.source || 'Origin not set'} → {j.destination || 'Destination not set'}
                                </p>
                                <p className="flex flex-wrap items-center gap-x-2 text-[10px] text-slate-500">
                                  <span className="inline-flex items-center gap-1">
                                    <ClockIcon className="h-3 w-3" />
                                    Expected {fmtTime(j.expectedArrivalAt)} · now {fmtTime(new Date().toISOString())}
                                  </span>
                                  <span className="text-orange-300">
                                    {j.overdueMinutes} min overdue{j.attentionLevel === 'DELAYED' ? ' · past grace period' : ''}
                                  </span>
                                </p>
                                <p className="flex flex-wrap items-center gap-x-2 text-[10px] text-slate-500">
                                  <span className="inline-flex items-center gap-1">
                                    <TruckIcon className="h-3 w-3" />
                                    {label(j.vehicleType || '') || 'Vehicle not set'}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <MapPinIcon className="h-3 w-3" />
                                    Last known location · not shared
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <SignalIcon className="h-3 w-3" />
                                    Status {j.status}
                                  </span>
                                </p>
                              </div>
                              <span className="rounded-full border border-orange-500/50 bg-orange-500/10 px-2 py-0.5 text-[9px] font-bold text-orange-200 whitespace-nowrap">
                                🟠 ATTENTION REQUIRED
                              </span>
                            </div>

                            {/* Exactly the four actions, minus the one that
                                cannot honestly be offered. */}
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setOverdueOpen(open ? '' : j.journeyId)}
                                className="rounded-lg border border-slate-600 px-2.5 py-1.5 text-[10px] font-semibold text-slate-800 dark:text-slate-200 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60"
                              >
                                {open ? 'Hide journey' : 'View Journey'}
                              </button>
                              {/* No outbound channel to the woman exists in this
                                  project — no push, SMS or call. Offered as a
                                  visibly unavailable control rather than a
                                  button that silently does nothing. */}
                              <button
                                type="button"
                                disabled
                                title="No outbound contact channel is configured for this deployment."
                                className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[10px] font-semibold text-slate-500 cursor-not-allowed"
                              >
                                Contact User — unavailable
                              </button>
                              <button
                                type="button"
                                onClick={() => acknowledgeOverdue(j.journeyId)}
                                disabled={busyRow || Boolean(j.attentionAcknowledgedAt)}
                                className="rounded-lg border border-slate-600 px-2.5 py-1.5 text-[10px] font-semibold text-slate-800 dark:text-slate-200 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60 disabled:opacity-50"
                              >
                                {j.attentionAcknowledgedAt ? 'Acknowledged' : busyRow ? 'Working…' : 'Acknowledge'}
                              </button>
                              <button
                                type="button"
                                onClick={() => escalateOverdue(j.journeyId)}
                                disabled={busyRow || Boolean(j.attentionEscalatedAt)}
                                className="rounded-lg border border-orange-500/50 bg-orange-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-orange-200 transition-colors hover:bg-orange-500/20 disabled:opacity-50"
                              >
                                {j.attentionEscalatedAt ? 'Attention raised' : busyRow ? 'Working…' : 'Escalate'}
                              </button>
                            </div>

                            {(j.attentionAcknowledgedAt || j.attentionEscalatedAt || j.attentionNote) && (
                              <p className="mt-2 text-[10px] text-slate-600 dark:text-slate-400">
                                {j.attentionAcknowledgedAt && `Acknowledged ${timeAgo(j.attentionAcknowledgedAt)}. `}
                                {j.attentionEscalatedAt && `Attention raised ${timeAgo(j.attentionEscalatedAt)}.`}
                                {j.attentionNote ? ` Note: ${j.attentionNote}` : ''}
                              </p>
                            )}

                            {open && (
                              <div className="mt-3 space-y-2 border-t border-white/10 pt-3 text-[10px] text-slate-600 dark:text-slate-400">
                                <p>
                                  <span className="text-slate-500">Journey</span>{' '}
                                  {j.status} · started {fmtTime(j.startedAt)} · journey
                                  {j.estimatedDurationMin ? ` of about ${j.estimatedDurationMin} min` : ''}
                                </p>
                                <p>
                                  <span className="text-slate-500">Vehicle</span> {label(j.vehicleType || '')} · registration withheld
                                </p>
                                {j.routeDetails && (
                                  <p>
                                    <span className="text-slate-500">Her route notes</span> {j.routeDetails}
                                  </p>
                                )}
                                <p>
                                  <span className="text-slate-500">Check-ins</span> {j.checkInCount || 0} recorded
                                  {j.lastCheckInAt ? ` · last ${timeAgo(j.lastCheckInAt)}` : ' · none yet'}
                                </p>
                                <p>
                                  <span className="text-slate-500">Position</span> not available — this journey has no
                                  emergency event, so no location is shared
                                </p>
                                <p className="text-slate-500">
                                  Grace period {j.delayThresholdMinutes || 10} min. Raising attention here does not create an
                                  emergency, open a case, or contact the police.
                                </p>
                                <label className="block pt-1">
                                  <span className="text-slate-500">Reason (required to escalate)</span>
                                  <input
                                    type="text"
                                    value={overdueReason[j.journeyId] || ''}
                                    onChange={(e) => setOverdueReason((prev) => ({ ...prev, [j.journeyId]: e.target.value }))}
                                    placeholder="Why does this journey need more attention?"
                                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-900/70 px-2.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 placeholder:text-slate-600"
                                  />
                                </label>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </Panel>

                  {/* REQUIRES ATTENTION — intentionally first so responders see
                      urgent work before the full queue on any screen size */}
                  <Panel title="Requires Immediate Attention" icon={<ExclamationTriangleIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">escalated / unconfirmed / unsafe</span>}>
                    {attention.length === 0 ? <p className="text-xs text-slate-500">No escalated, unconfirmed or user-feels-unsafe events right now.</p> : (
                      <div className="space-y-2">
                        {attention.map((ev) => {
                          const j = (ev.journeys || [])[0];
                          const unsafe = j && j.status === 'USER_FEELS_UNSAFE';
                          // The alert's own position is the best information; the
                          // journey's last known check-in is the fallback. When
                          // neither is present, the wording stays neutral: the
                          // server withholds a position from viewers who are not
                          // cleared for it, so "not available" is the only claim
                          // that is true either way.
                          const where = ev.location
                            ? `${cut(coordsText(ev.location) || ev.location.address || 'location', 34)}${ev.location.accuracy != null ? ` (±${Math.round(ev.location.accuracy)}m)` : ''}`
                            : j && j.lastLocation
                              ? `last known ${cut(coordsText(j.lastLocation) || j.lastLocation.address || 'location', 30)}`
                              : null;
                          return (
                          <Link key={ev.eventId} to={`/safety/emergency/${ev.eventId}`}
                            className="block rounded-xl border border-orange-800/30 bg-orange-950/10 p-3 hover:border-orange-500/50 transition-colors">
                            <div className="flex items-center gap-2">
                              <ExclamationTriangleIcon className="h-4 w-4 text-orange-300 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                                  {ev.reportedBy?.name || 'Woman'} · {label(ev.type)} · {label(ev.status)}
                                </p>
                                <p className="text-[10px] text-slate-500">{timeAgo(ev.createdAt)} · {shortId(ev.eventId)}</p>
                              </div>
                              {unsafe && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-red-500/50 bg-red-500/10 px-2 py-0.5 text-[9px] font-semibold text-red-300 whitespace-nowrap">
                                  <ExclamationTriangleIcon className="h-2.5 w-2.5" /> I FEEL UNSAFE
                                </span>
                              )}
                              {ev.type === 'SOS' && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-red-500/60 bg-red-500/15 px-2 py-0.5 text-[9px] font-bold text-red-200 whitespace-nowrap">
                                  SOS
                                </span>
                              )}
                              <ChevronRightIcon className="h-3.5 w-3.5 text-slate-600" />
                            </div>

                            {/* What a responder needs to act, without opening anything. */}
                            <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-[10px] sm:grid-cols-2">
                              <div className="flex gap-1.5">
                                <span className="shrink-0 text-slate-500">Where</span>
                                <span className={where ? 'truncate text-sky-300' : 'text-slate-600'}>
                                  {where || (ev.privacy?.locationRestricted ? 'Location restricted' : 'Location not available')}
                                </span>
                              </div>
                              {j && (
                                <div className="flex gap-1.5">
                                  <span className="shrink-0 text-slate-500">Going to</span>
                                  <span className="truncate text-slate-700 dark:text-slate-300">{j.destination || 'Not set'}</span>
                                </div>
                              )}
                              {j && j.vehicleType && (
                                <div className="flex gap-1.5">
                                  <span className="shrink-0 text-slate-500">Vehicle</span>
                                  <span className="truncate text-slate-700 dark:text-slate-300">
                                    {label(j.vehicleType)}{j.vehicleNumber ? ` · ${j.vehicleNumber}` : ''}
                                  </span>
                                </div>
                              )}
                              {j && j.expectedArrivalAt && (
                                <div className="flex gap-1.5">
                                  <span className="shrink-0 text-slate-500">Due</span>
                                  <span className="truncate text-slate-700 dark:text-slate-300">{fmtTime(j.expectedArrivalAt)}</span>
                                </div>
                              )}
                              {j && (j.unsafeReasonCategory || j.unsafeReason) && (
                                <div className="flex gap-1.5">
                                  <span className="shrink-0 text-slate-500">Reason</span>
                                  <span className="truncate text-amber-200/90">
                                    {j.unsafeReasonCategory ? label(j.unsafeReasonCategory) : ''}
                                    {j.unsafeReason ? ` · ${j.unsafeReason}` : ''}
                                  </span>
                                </div>
                              )}
                              {ev.description && (
                                <div className="flex gap-1.5 sm:col-span-2">
                                  <span className="shrink-0 text-slate-500">Detail</span>
                                  <span className="truncate text-slate-600 dark:text-slate-400">{cut(ev.description, 150)}</span>
                                </div>
                              )}
                            </div>
                          </Link>
                          );
                        })}
                      </div>
                    )}
                  </Panel>

                  {/* QUEUE */}
                  <Panel
                    title="Emergency Response Queue"
                    right={
                      <div className="flex items-center gap-1 overflow-x-auto">
                        <FunnelIcon className="h-3.5 w-3.5 text-slate-500 shrink-0 mr-1" />
                        {QUEUE_FILTERS.map((f) => (
                          <button key={f.key} onClick={() => applyQueueFilter(f.key)}
                            title={f.hint}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-medium whitespace-nowrap border transition-colors ${queueFilter === f.key ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-100 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700/40 text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                            {f.key}
                          </button>
                        ))}
                      </div>
                    }
                  >
                    {queueLoading ? (
                      <div className="flex justify-center py-8"><LoadingSpinner size="md" /></div>
                    ) : queueEvents.length === 0 ? EMPTY_LINE : (
                      <div className="space-y-2">{queueEvents.map(renderQueuedRow)}</div>
                    )}
                    <p className="mt-3 text-[10px] text-slate-600">{queueEvents.length} events in queue · filters are resolved server-side for status/type, journey-derived for Unsafe / Delayed.</p>
                  </Panel>

                  {/* ACTIVE SOS */}
                  <Panel
                    title="Active SOS"
                    icon={<SignalIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">{counts ? counts.activeSos : '—'} open</span>}
                  >
                    {sosActive.length === 0 ? <p className="text-xs text-slate-500">No active SOS, silent SOS or voice SOS signals.</p> : (
                      <div className="space-y-2">{sosActive.map(renderQueuedRow)}</div>
                    )}
                    <p className="mt-3 text-[9px] text-slate-600">An SOS is shown here only while it is in an active status. Delivery is tracked to the Detectra response centre only — no external dispatch is claimed on this dashboard.</p>
                  </Panel>

                  {/* FEEL UNSAFE */}
                  <Panel
                    title="Feel Unsafe"
                    icon={<ShieldExclamationIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">{counts ? counts.feelUnsafe : '—'} open</span>}
                  >
                    {feelUnsafeActive.length === 0 ? (
                      <p className="text-xs text-slate-500">No open “I feel unsafe” reports.</p>
                    ) : (
                      <div className="space-y-2">{feelUnsafeActive.map(renderUnsafeRow)}</div>
                    )}
                    <p className="mt-3 text-[9px] text-slate-600">
                      Every responder action for these reports — acknowledge, respond, escalate, resolve — is
                      permission-checked, status-checked and audited on the backend. The same four actions are on
                      each row’s detail page; the list itself never mutates an event.
                    </p>
                  </Panel>

                  {/* JOURNEY MONITORING */}
                  <Panel
                    title="Active Journey Monitoring"
                    icon={<MapPinIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">{journeyCount} linked</span>}
                  >
                    {linkedJourneyEvents.length === 0 ? (
                      <p className="text-xs text-slate-500">No journeys are linked to events you can view. Journey visibility flows only through authorized emergency events — there is no direct journey browsing endpoint for responders.</p>
                    ) : (
                      <>
                        <div className="space-y-2">{linkedJourneyEvents.slice(0, 6).map(renderJourneyRow)}</div>
                        <p className="mt-3 text-[9px] text-slate-600">
                          Each journey card shows the single most recent known location (never the history). A <span className="text-amber-300">Delayed</span> journey means a missed timing — not danger — and is never auto-escalated. A <span className="text-red-300">USER FEELS UNSAFE</span> journey is an active safety signal.
                        </p>
                      </>
                    )}
                  </Panel>
                </div>

                {/* RIGHT COLUMN */}
                <div className="space-y-6">
                  {/* RESPONSE ACTIONS */}
                  <Panel title="Response Actions" icon={<BoltIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">audited · server-enforced</span>}>
                    {queueEvents.length === 0 ? EMPTY_LINE : (
                      <>
                        <label className="text-[10px] uppercase tracking-wider text-slate-500 block mb-1">Target event</label>
                        <select value={selected?.eventId || ''} onChange={(e) => setSelectedId(e.target.value)}
                          className="w-full detectra-input rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200">
                          {queueEvents.map((e) => <option key={e.eventId} value={e.eventId}>{label(e.type)} · {label(e.status)} · {e.eventId.slice(0, 8)}</option>)}
                        </select>

                        {selected && (
                          <div className="mt-2 mb-4 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                            <StatusPill status={selected.status} />
                            <PriorityPill priority={selected.priority} />
                            <span className="text-slate-600">{timeAgo(selected.createdAt)}</span>
                          </div>
                        )}

                        {actionMsg && (
                          <div className={`mb-3 rounded-xl border p-3 text-[11px] ${actionMsg.type === 'ok' ? 'border-green-800/40 bg-green-950/30 text-green-300' : 'border-red-800/40 bg-red-950/30 text-red-300'}`}>
                            {actionMsg.text}
                          </div>
                        )}

                        <p className="text-[9px] uppercase tracking-wider text-slate-500 mb-1.5">Core operations</p>
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              disabled={!!acting || !['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'ESCALATED', 'SAFE'].includes(selected?.status)} title="Moves the event to RESPONDING and assigns you"
                              onClick={() => act(() => emergencyService.respond(selected.eventId), 'Start response')}
                              className="px-3 py-2 text-[11px] font-medium text-red-200 bg-red-900/30 hover:bg-red-800/40 border border-red-800/40 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                              Start response
                            </button>
                            <button
                              disabled={!!acting || !['TRIGGERED', 'CONFIRMED'].includes(selected?.status)}
                              onClick={() => act(() => emergencyService.acknowledge(selected.eventId), 'Acknowledge')}
                              className="px-3 py-2 text-[11px] font-medium text-amber-300 bg-amber-900/20 hover:bg-amber-800/30 border border-amber-800/40 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                              Acknowledge
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              disabled={!!acting || !['ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'].includes(selected?.status)}
                              onClick={() => act(() => emergencyService.markSafe(selected.eventId), 'Mark safe')}
                              className="px-3 py-2 text-[11px] font-medium text-emerald-300 bg-emerald-900/20 hover:bg-emerald-800/30 border border-emerald-800/40 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                              Mark safe
                            </button>
                            <button
                              disabled={!!acting || !['SAFE', 'ACKNOWLEDGED', 'RESPONDING'].includes(selected?.status)}
                              onClick={() => act(() => emergencyService.resolve(selected.eventId), 'Resolve')}
                              className="px-3 py-2 text-[11px] font-medium text-green-300 bg-green-900/20 hover:bg-green-800/30 border border-green-800/40 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                              Resolve
                            </button>
                          </div>
                          <div className="flex gap-2">
                            <input value={escalateReason} onChange={(e) => setEscalateReason(e.target.value)} placeholder="Escalation reason (required by the backend)" maxLength={500}
                              className="flex-1 detectra-input rounded-xl px-3 py-2 text-[11px] text-slate-800 dark:text-slate-200 placeholder-slate-600"
                              disabled={!!acting || !RESPONDABLE.includes(selected?.status)} />
                            <button disabled={!!acting || !RESPONDABLE.includes(selected?.status)}
                              onClick={() => act(() => emergencyService.escalate(selected.eventId, escalateReason), 'Escalate')}
                              className="px-3 py-2 text-[11px] font-medium text-orange-300 bg-orange-900/20 hover:bg-orange-800/30 border border-orange-800/40 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                              Escalate
                            </button>
                          </div>
                        </div>

                        <p className="text-[9px] uppercase tracking-wider text-slate-500 mb-1.5 mt-4">Advanced</p>
                        <div className="space-y-2.5">
                          <div className="flex gap-2">
                            <button disabled={!!acting} onClick={() => act(() => emergencyService.generateAdvisory(selected.eventId), 'Advisory')}
                              className="flex-1 px-3 py-2 text-[11px] font-medium text-cyan-300 bg-cyan-900/30 hover:bg-cyan-800/40 border border-cyan-800/40 rounded-xl transition-colors disabled:opacity-50">
                              Generate advisory
                            </button>
                            <button disabled={!!acting} onClick={() => act(() => emergencyService.assignResponder(selected.eventId, user?._id || user?.id), 'Assign me')}
                              className="flex-1 px-3 py-2 text-[11px] font-medium text-indigo-300 bg-indigo-900/30 hover:bg-indigo-800/40 border border-indigo-800/40 rounded-xl transition-colors disabled:opacity-50">
                              Assign me
                            </button>
                          </div>
                          <div className="flex gap-2">
                            <select value={priority} onChange={(e) => setPriority(e.target.value)}
                              className="detectra-input rounded-xl px-2 py-2 text-[11px] text-slate-800 dark:text-slate-200">
                              {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => <option key={p} value={p}>{p}</option>)}
                            </select>
                            <input value={priorityReason} onChange={(e) => setPriorityReason(e.target.value)} placeholder="Reason (optional)" maxLength={500}
                              className="flex-1 detectra-input rounded-xl px-3 py-2 text-[11px] text-slate-800 dark:text-slate-200 placeholder-slate-600"
                              disabled={!!acting} />
                            <button disabled={!!acting || priority === selected?.priority}
                              onClick={() => act(() => emergencyService.priorityOverride(selected.eventId, priority, priorityReason), 'Priority')}
                              className="px-3 py-2 text-[11px] font-medium text-indigo-300 bg-indigo-900/30 hover:bg-indigo-800/40 border border-indigo-800/40 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                              Apply
                            </button>
                          </div>
                          <div className="flex gap-2">
                            <input value={linkCaseId} onChange={(e) => setLinkCaseId(e.target.value)} placeholder="Investigation case ID (optional link)" maxLength={60}
                              className="flex-1 detectra-input rounded-xl px-3 py-2 text-[11px] text-slate-800 dark:text-slate-200 placeholder-slate-600"
                              disabled={!!acting} />
                            <button disabled={!!acting || !linkCaseId.trim()}
                              onClick={() => act(() => emergencyService.linkCase(selected.eventId, linkCaseId.trim()), 'Link case')}
                              className="px-3 py-2 text-[11px] font-medium text-cyan-300 bg-cyan-900/30 hover:bg-cyan-800/40 border border-cyan-800/40 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                              Link case
                            </button>
                          </div>
                        </div>
                        <p className="mt-3 text-[9px] text-slate-600">Buttons are disabled when the current status cannot accept the transition. Triggers are protected against double-clicks while an action runs; on any rejected action the queue is refreshed so stale state never persists.</p>
                      </>
                    )}
                  </Panel>

                  {/* SAFETY ESCALATIONS */}
                  <Panel title="Safety Escalations" icon={<ArrowUpOnSquareIcon className="h-4 w-4" />}
                    right={<Link to="/safety/escalations" className="inline-flex items-center gap-0.5 text-[10px] text-indigo-300 hover:text-indigo-200">Manage <ChevronRightIcon className="h-3 w-3" /></Link>}>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed mb-3">
                      Internal records created from an emergency event for law-enforcement or legal follow-up. Real notification of external agencies is not automated in this build.
                    </p>
                    {selected && (
                      <button onClick={() => { setEscMsg(null); setEscalateTargetOpen(true); }} disabled={!!escBusy}
                        className="mb-3 inline-flex items-center gap-2 rounded-xl border border-indigo-800/40 bg-indigo-950/30 px-3 py-2 text-[11px] font-medium text-indigo-300 hover:bg-indigo-900/40 transition-colors disabled:opacity-50">
                        <ArrowUpOnSquareIcon className="h-3.5 w-3.5" /> New escalation for {selected.eventId.slice(0, 8)}
                      </button>
                    )}
                    {escMsg && (
                      <div className={`mb-3 rounded-xl border p-3 text-[10px] ${escMsg.type === 'ok' ? 'border-green-800/40 bg-green-950/30 text-green-300' : 'border-red-800/40 bg-red-950/30 text-red-300'}`}>
                        {escMsg.text}
                      </div>
                    )}
                    {escalationLoading ? (
                      <p className="text-xs text-slate-500">Loading…</p>
                    ) : escalations.length === 0 ? (
                      <p className="text-xs text-slate-500">No escalations yet. Select an event above and create a follow-up escalation when required.</p>
                    ) : (
                      <div className="space-y-2">
                        {escalations.slice(0, 6).map((esc) => (
                          <div key={esc.escalationId} className="flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3">
                            <div className="flex-1 min-w-0">
                              <p className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                                {esc.target === 'POLICE' ? 'Police' : esc.target === 'LEGAL_OFFICER' ? 'Legal' : 'Police + legal'} · {cut(esc.reason || esc.summary || esc.escalationId, 42)}
                              </p>
                              <p className="text-[10px] text-slate-500">event {esc.sourceEventId.slice(0, 8)} · {timeAgo(esc.createdAt)}</p>
                            </div>
                            <span className={`shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-[9px] font-semibold ${ESCALATION_STATUS_META[esc.status]?.badge || 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300'}`}>
                              {ESCALATION_STATUS_META[esc.status]?.label || label(esc.status)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </Panel>

                  {/* LINKED CASES */}
                  <Panel title="Linked Safety Cases" icon={<DocumentTextIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">emergency-sourced · {cases.length}</span>}>
                    {cases.length === 0 ? <p className="text-xs text-slate-500">No emergency-sourced cases are visible to this role. Responders can view linked cases but never create, update, close or archive them.</p> : (
                      <div className="space-y-2">
                        {cases.slice(0, 6).map((c) => (
                          <div key={c._id} className="flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700/30 bg-slate-100 dark:bg-slate-900/20 p-3">
                            <DocumentTextIcon className="h-4 w-4 text-indigo-400 shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="text-[11px] text-slate-700 dark:text-slate-300 truncate">{c.caseNumber || shortId(c._id)}</p>
                              <p className="text-[10px] text-slate-600">{label(c.status)}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Panel>

                  {/* CONTACTS */}
                  <Panel title="Emergency Contacts" icon={<UsersIcon className="h-4 w-4" />}
                    right={<span className="text-[10px] text-slate-500">self-scoped</span>}>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      Contact lists are per-account: survivors manage their own emergency contacts. A responder account only ever sees its own account contacts (here: {contacts.length}) — never another survivor's list.
                    </p>
                  </Panel>

                  {/* SENSITIVITY + PRIVACY */}
                  <Panel title="Sensitivity & Privacy" icon={<LockClosedIcon className="h-4 w-4" />}>
                    <div className="space-y-1.5 text-[10px] text-slate-500">
                      <p className="flex items-center justify-between"><span>Account clearance</span><span className="text-slate-700 dark:text-slate-300 font-medium">NORMAL</span></p>
                      <p className="flex items-center justify-between"><span>Visible records</span><span className="text-slate-700 dark:text-slate-300 font-medium">NORMAL emergency-sourced</span></p>
                      <p className="flex items-center justify-between"><span>Location surfacing</span><span className={allEvents.some((e) => e.locationShared) ? 'text-green-400' : 'text-slate-600 dark:text-slate-400'}>reporter-controlled sharing</span></p>
                      <p className="flex items-center justify-between"><span>Highly classified</span><span className="text-red-300 font-medium">always withheld</span></p>
                      <p className="flex items-center justify-between"><span>Shared location in view</span><span className="text-slate-700 dark:text-slate-300">{allEvents.filter((e) => e.locationShared).length}/{allEvents.length}</span></p>
                    </div>
                    <p className="mt-3 text-[9px] text-slate-600">Locations are surfaced only while the reporter shares them and for actors authorized on the backend (owner, assigned responder, response managers). Unauthorized view or action attempts are logged.</p>
                  </Panel>
                </div>
              </div>

              {/* FOOTER NOTE */}
              <div className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800/60 bg-slate-50 dark:bg-slate-900/30 p-4 text-[10px] text-slate-600">
                <p className="flex items-center gap-2">
                  <CheckCircleIcon className="h-3.5 w-3.5 text-emerald-400" />
                  All figures are served by the Detectra safety backend (managed scope). This screen shows request-time data and is refreshed only on demand — it is not a live stream. Reports are never auto-converted to investigation cases.
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {escalateTargetOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="escalation-modal-title">
          <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={() => setEscalateTargetOpen(false)} />
          <div className="relative w-full max-w-md detectra-card bg-white/95 dark:bg-slate-900/95 border-purple-500/30 p-6">
            <div className="flex items-start justify-between gap-4">
              <p id="escalation-modal-title" className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                <ScaleIcon className="h-5 w-5 text-purple-400" /> Create safety escalation
              </p>
              <button onClick={() => setEscalateTargetOpen(false)} aria-label="Close dialog" className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"><span className="text-lg leading-none">×</span></button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-4">
              Event {selected.eventId.slice(0, 8)} · This records an internal escalation for follow-up. The source
              event status is not changed, and no external agency is automatically notified.
            </p>
            <form onSubmit={createEscalation} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="esc-target" className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 mb-1">
                    <ArrowUpOnSquareIcon className="h-3 w-3" /> Forward to
                  </label>
                  <select id="esc-target" value={escForm.target} onChange={(e) => setEscForm((f) => ({ ...f, target: e.target.value }))}
                    className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-purple-500">
                    {ESCALATION_TARGETS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="esc-urgency" className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 mb-1">
                    <ExclamationTriangleIcon className="h-3 w-3" /> Priority
                  </label>
                  <select id="esc-urgency" value={escForm.urgency} onChange={(e) => setEscForm((f) => ({ ...f, urgency: e.target.value }))}
                    className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-purple-500">
                    {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="esc-reason" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reason *</label>
                <textarea id="esc-reason" value={escForm.reason} onChange={(e) => setEscForm((f) => ({ ...f, reason: e.target.value }))}
                  required minLength={10} maxLength={3000} rows={3}
                  placeholder="Concise reason for escalation (min 10 characters)"
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-purple-500 placeholder-slate-600" />
              </div>
              <div>
                <label htmlFor="esc-summary" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Summary (optional)</label>
                <input id="esc-summary" value={escForm.summary} onChange={(e) => setEscForm((f) => ({ ...f, summary: e.target.value }))}
                  maxLength={2000} placeholder="Short headline for follow-up teams"
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-purple-500 placeholder-slate-600" />
              </div>
              <div className="flex flex-wrap gap-4 text-[11px] text-slate-700 dark:text-slate-300">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={escForm.includeLocation} onChange={(e) => setEscForm((f) => ({ ...f, includeLocation: e.target.checked }))} className="accent-purple-500" />
                  Include location
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={escForm.includeWomanInfo} onChange={(e) => setEscForm((f) => ({ ...f, includeWomanInfo: e.target.checked }))} className="accent-purple-500" />
                  Include reporter details
                </label>
              </div>
              <p className="text-[10px] text-slate-500">Anonymous reports are never de-anonymized — reporter details stay hidden even when this box is checked.</p>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setEscalateTargetOpen(false)} className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Cancel</button>
                <button type="submit" disabled={escBusy} className="px-4 py-2 text-xs font-medium bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white rounded-xl transition-colors">
                  {escBusy ? 'Saving…' : 'Create escalation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}