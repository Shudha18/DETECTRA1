import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ShieldCheckIcon, BellAlertIcon, PhoneIcon, MapPinIcon,
  ArrowPathIcon, CheckCircleIcon, ExclamationTriangleIcon,
  ArrowRightIcon, ChevronRightIcon,
} from '@heroicons/react/24/outline';
import emergencyService from '../../services/emergency.service';
import useAuth from '../../hooks/useAuth';
import StatusBadge from '../../components/common/StatusBadge';
import WomenSafetyPageShell, { SafetyPanelState } from '../../components/safety/WomenSafetyPageShell';
import { describeApiError } from '../../utils/requestErrors';

const ACTIVE_STATUSES = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'];
const SOS_TYPES = ['SOS', 'SILENT_SOS', 'VOICE_SOS'];
const ACTIVE_JOURNEY_STATUSES = ['ACTIVE', 'ON_TRACK', 'DELAYED', 'CHECKED_IN'];
const ATTENTION_JOURNEY_STATUSES = ['USER_FEELS_UNSAFE', 'MISSED_CHECK_IN'];
const RESPONSE_IN_PROGRESS_STATUSES = ['ACKNOWLEDGED', 'RESPONDING'];

function timeAgo(date) {
  if (!date) return '';
  const s = Math.floor((Date.now() - new Date(date)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function formatTime(date) {
  if (!date) return '';
  const d = new Date(date);
  return d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const quickActions = [
  { label: 'Emergency Feed', desc: 'All authorized emergency reports', to: '/safety/emergency', Icon: ShieldCheckIcon, permission: 'safety.emergency_view' },
  { label: 'Raise SOS', desc: 'Trigger an emergency alert now', to: '/safety/sos', Icon: BellAlertIcon, permission: 'safety.emergency_trigger', accent: true },
  { label: 'Emergency Contacts', desc: 'Manage your safety contacts', to: '/safety/contacts', Icon: PhoneIcon, permission: 'safety.emergency_contacts' },
  { label: 'Safe Journeys', desc: 'Track and manage your journeys', to: '/safety/journeys', Icon: MapPinIcon, permission: 'safety.journey_track' },
];

const STATUS_META = {
  SOS_ACTIVE: {
    label: 'SOS ACTIVE',
    message: 'An SOS alert is open and requires attention right now.',
    classes: 'border-red-500/40 bg-red-950/40 text-red-200',
    Icon: ExclamationTriangleIcon,
  },
  ATTENTION: {
    label: 'ATTENTION REQUIRED',
    message: 'There are open safety events waiting for a response.',
    classes: 'border-amber-500/40 bg-amber-950/30 text-amber-200',
    Icon: ExclamationTriangleIcon,
  },
  RESPONDING: {
    label: 'RESPONSE IN PROGRESS',
    message: 'Response teams are actively working on your open events.',
    classes: 'border-indigo-500/40 bg-indigo-950/40 text-indigo-200',
    Icon: ShieldCheckIcon,
  },
  JOURNEY: {
    label: 'ACTIVE SAFE JOURNEY',
    message: 'A safety journey is currently in progress.',
    classes: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200',
    Icon: MapPinIcon,
  },
  SAFE: {
    label: 'YOU ARE SAFE',
    message: 'No open safety events. Your safety account is active.',
    classes: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200',
    Icon: CheckCircleIcon,
  },
};

function deriveSafetyStatus(events, journeys) {
  const activeEvents = events.filter((e) => ACTIVE_STATUSES.includes(e.status));
  const sosEvents = activeEvents.filter((e) => SOS_TYPES.includes(e.type));
  const needAttention = activeEvents.filter((e) => !RESPONSE_IN_PROGRESS_STATUSES.includes(e.status));
  const hasAttentionJourney = journeys.some((j) => ATTENTION_JOURNEY_STATUSES.includes(j.status));
  const activeJourneys = journeys.filter((j) => ACTIVE_JOURNEY_STATUSES.includes(j.status));

  let key = 'SAFE';
  if (sosEvents.length > 0) key = 'SOS_ACTIVE';
  else if (needAttention.length > 0 || hasAttentionJourney) key = 'ATTENTION';
  else if (activeEvents.length > 0) key = 'RESPONDING';
  else if (activeJourneys.length > 0) key = 'JOURNEY';

  return { key, activeEvents, sosEvents, activeJourneys, hasAttentionJourney };
}

export default function SafetyDashboard() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);

  const seqRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    setError('');

    const settled = await Promise.allSettled([
      emergencyService.listEvents({ page: 1, limit: 50 }),
      emergencyService.patterns(),
      emergencyService.listJourneys({ page: 1, limit: 10 }),
      emergencyService.listContacts(),
    ]);
    if (seq !== seqRef.current) return;

    const [ev, p, jr, ct] = settled;
    if (ev.status === 'rejected') {
      setData(null);
      setError(describeApiError(ev.reason, 'Unable to load your safety overview.'));
    } else {
      const evData = ev.value?.data?.data || {};
      setData({
        events: evData.events || [],
        totalEvents: evData.pagination?.total ?? (evData.events ? evData.events.length : 0),
        patterns: p.status === 'fulfilled' ? p.value?.data?.data : null,
        journeys: jr.status === 'fulfilled' ? jr.value?.data?.data?.journeys || [] : [],
        contacts: ct.status === 'fulfilled' ? ct.value?.data?.data || [] : [],
      });
      hasLoadedRef.current = true;
      setUpdatedAt(new Date());
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const derived = useMemo(
    () => (data ? deriveSafetyStatus(data.events, data.journeys) : null),
    [data],
  );

  const canTriggerSos = hasPermission?.('safety.emergency_trigger');
  const canTrackJourneys = hasPermission?.('safety.journey_track');
  const canManageContacts = hasPermission?.('safety.emergency_contacts');

  const mostRecentActive = derived?.activeEvents?.[0] || null;
  const mostRecentJourney = derived?.activeJourneys?.[0] || null;
  const recentEvents = data?.events?.slice(0, 5) || [];
  const primaryContact = data?.contacts?.find((c) => c.isPrimary) || data?.contacts?.[0] || null;

  const scopeLabel =
    data?.patterns?.scope === 'own' ? 'your reports'
      : data?.patterns?.scope ? 'authorized reports'
        : null;

  const refDate = updatedAt ? new Date(updatedAt) : null;

  return (
    <WomenSafetyPageShell
      title="SAFETY HOME"
      badge="Module 9"
      description={
        scopeLabel
          ? `Secure Assistance · Audited · 24/7 Response · Showing ${scopeLabel}`
          : 'Secure Assistance · Audited · 24/7 Response'
      }
      crumb="Safety Home"
      actions={
        <button
          type="button"
          onClick={load}
          disabled={loading || refreshing}
          aria-label={refreshing ? 'Refreshing safety overview' : 'Refresh safety overview'}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50"
        >
          <ArrowPathIcon className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      }
    >
      {loading ? (
        <SafetyPanelState loading />
      ) : error ? (
        <SafetyPanelState error={error} onRetry={load} />
      ) : data && derived ? (
        <>
          <div className="space-y-8">
            {/* Safety Status */}
            <StatusBanner status={derived} />

            {/* Active Emergency + Active Journey */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <ActiveEmergencyCard
                event={mostRecentActive}
                sosCount={derived.sosEvents.length}
                onRaiseSos={() => navigate('/safety/sos')}
                canRaiseSos={canTriggerSos}
              />
              <ActiveJourneyCard
                journey={mostRecentJourney}
                onStartJourney={() => navigate('/safety/journeys')}
                canTrack={canTrackJourneys}
              />
            </div>

            {/* Quick safety actions — placed before recent history so the
                most useful next actions (feed / SOS / contacts / journey)
                are reachable first on a phone. */}
            <div>
              <p className="text-[11px] text-slate-500 uppercase tracking-wider mb-3">Quick Safety Actions</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {quickActions
                  .filter((a) => !a.permission || hasPermission?.(a.permission))
                  .map((a) => (
                    <button
                      key={a.to}
                      type="button"
                      onClick={() => navigate(a.to)}
                      className={`detectra-card p-5 sm:p-6 text-left transition-all hover:border-indigo-500/40 ${
                        a.accent
                          ? 'border-red-500/30 bg-gradient-to-br from-red-950/20 to-slate-900/50'
                          : 'bg-white/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800/80'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className={`p-3 rounded-xl shrink-0 ${a.accent ? 'bg-red-900/30' : 'bg-indigo-900/30'}`}>
                          <a.Icon className={`h-6 w-6 ${a.accent ? 'text-red-400' : 'text-indigo-400'}`} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{a.label}</p>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{a.desc}</p>
                        </div>
                        <ChevronRightIcon className="h-5 w-5 text-slate-600 ml-auto shrink-0" />
                      </div>
                    </button>
                  ))}
              </div>
            </div>

            {/* Recent events + contacts */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <RecentEvents events={recentEvents} total={data.totalEvents} />
              <ContactsCard
                contacts={data.contacts}
                primary={primaryContact}
                onManage={() => navigate('/safety/contacts')}
                canManage={canManageContacts}
              />
            </div>

            {refDate && (
              <p className="text-center text-[11px] text-slate-600">
                Last refreshed {refDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>
        </>
      ) : null}

      <p className="mt-10 text-center text-[11px] text-slate-600">
        Safety + HELP IN EMERGENCY: Contact local emergency services or your designated safety responder for any emergency.
      </p>
    </WomenSafetyPageShell>
  );
}

function StatusBanner({ status }) {
  const meta = STATUS_META[status.key];
  const Icon = meta.Icon;
  return (
    <div
      role="status"
      className={`flex items-start gap-3 rounded-2xl border px-5 py-4 ${meta.classes}`}
    >
      <Icon className="h-6 w-6 shrink-0 mt-0.5" />
      <div>
        <p className="text-sm font-bold tracking-wide">{meta.label}</p>
        <p className="text-xs mt-1 opacity-90">{meta.message}</p>
        {status.sosEvents.length > 0 && (
          <p className="text-[11px] mt-1 opacity-80">
            {status.sosEvents.length} open SOS {status.sosEvents.length === 1 ? 'alert' : 'alerts'}:
            {status.sosEvents.map((e) => ` ${e.type.replace(/_/g, ' ').toLowerCase()}`).join(',')}
          </p>
        )}
      </div>
    </div>
  );
}

function Card({ title, icon: Icon, tone = 'indigo', children }) {
  const toneBorder = {
    red: 'border-red-500/30',
    amber: 'border-amber-500/30',
    green: 'border-emerald-500/30',
    indigo: 'border-indigo-500/30',
  }[tone] || 'border-indigo-500/30';
  const toneIcon = {
    red: 'bg-red-900/30 text-red-400',
    amber: 'bg-amber-900/30 text-amber-400',
    green: 'bg-emerald-900/30 text-emerald-400',
    indigo: 'bg-indigo-900/30 text-indigo-400',
  }[tone] || 'bg-indigo-900/30 text-indigo-400';

  return (
    <section className={`detectra-card bg-white/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800/80 ${toneBorder} p-5`}>
      <div className="flex items-center gap-2.5 mb-4">
        <span className={`p-2 rounded-lg ${toneIcon}`}>
          <Icon className="h-5 w-5" />
        </span>
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function ActiveEmergencyCard({ event, sosCount, onRaiseSos, canRaiseSos }) {
  const tone = event && sosCount > 0 ? 'red' : event ? 'amber' : 'green';
  const Icon = event ? ExclamationTriangleIcon : CheckCircleIcon;

  if (!event) {
    return (
      <Card title="Active Emergency" icon={Icon} tone={tone}>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          No active emergency. All authorized safety events are clear.
        </p>
        {canRaiseSos && (
          <button
            type="button"
            onClick={onRaiseSos}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-600 rounded-xl transition-colors"
          >
            <BellAlertIcon className="h-4 w-4" />
            Raise SOS
          </button>
        )}
      </Card>
    );
  }

  const locationText = event.location?.address || '';
  const responseStatus =
    event.status === 'ESCALATED' ? 'Escalated for response'
      : event.status === 'RESPONDING' ? 'Responder on the way'
        : event.status === 'ACKNOWLEDGED' ? 'Acknowledged — response in progress'
          : event.responder ? 'Responder assigned'
            : 'Awaiting response';

  return (
    <Card title={sosCount > 0 ? 'Active SOS' : 'Active Emergency'} icon={Icon} tone={tone}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wide">
          {event.type?.replace(/_/g, ' ')}
        </span>
        <StatusBadge status={event.status} />
        {event.priority && (
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700/40">
            {event.priority} priority
          </span>
        )}
        {event.locationShared && <span className="text-[10px] text-green-400">● Location shared</span>}
      </div>

      <dl className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
        {locationText && (
          <div className="flex items-start gap-1.5">
            <dt className="sr-only">Location</dt>
            <MapPinIcon className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
            <dd>{locationText}</dd>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">Reported</dt>
          <dd>{timeAgo(event.createdAt)}</dd>
        </div>
        {event.timer?.expiresAt && (
          <div className="flex items-center gap-1.5">
            <dt>Timer expires:</dt>
            <dd>{formatTime(event.timer?.expiresAt)}</dd>
          </div>
        )}
      </dl>

      <p className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-amber-300">
        <ShieldCheckIcon className="h-4 w-4" />
        {responseStatus}
      </p>

      <Link
        to={`/safety/emergency/${event.eventId}`}
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200"
      >
        View details <ArrowRightIcon className="h-3.5 w-3.5" />
      </Link>
    </Card>
  );
}

function ActiveJourneyCard({ journey, onStartJourney, canTrack }) {
  if (!canTrack) return null;

  if (!journey) {
    return (
      <Card title="Active Safe Journey" icon={MapPinIcon} tone="indigo">
        <p className="text-sm text-slate-600 dark:text-slate-400">No active journey right now.</p>
        <button
          type="button"
          onClick={onStartJourney}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-colors"
        >
          <MapPinIcon className="h-4 w-4" />
          Start a Safe Journey
        </button>
      </Card>
    );
  }

  const destination = journey.destinationLocation?.address || journey.destination || 'Destination';
  const isLive = journey.locationMode === 'LIVE_LOCATION';

  return (
    <Card title="Active Safe Journey" icon={MapPinIcon} tone="green">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-emerald-300">{destination}</span>
        <StatusBadge status={journey.status} />
      </div>

      <dl className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
        {(journey.transportMode || journey.vehicleType) && (
          <div className="flex items-center gap-1.5">
            <dt>Mode:</dt>
            <dd>{journey.transportMode || journey.vehicleType}</dd>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <dt>Started:</dt>
          <dd>{timeAgo(journey.startedAt)}</dd>
        </div>
        {journey.expectedArrivalAt && (
          <div className="flex items-center gap-1.5">
            <dt>Expected arrival:</dt>
            <dd>{formatTime(journey.expectedArrivalAt)}</dd>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">Tracking mode</dt>
          <dd className={isLive ? 'text-green-400' : 'text-slate-500'}>
            {isLive ? '● Live location tracking active' : '○ Manual destination — no live tracking'}
          </dd>
        </div>
      </dl>

      <Link
        to="/safety/journeys"
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200"
      >
        Manage journey <ArrowRightIcon className="h-3.5 w-3.5" />
      </Link>
    </Card>
  );
}

function RecentEvents({ events, total }) {
  return (
    <Card title="Recent Safety Events" icon={ShieldCheckIcon} tone="indigo">
      {events.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          No safety events yet. Events from SOS, safety journeys and threat reports will appear here.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {events.map((ev) => (
            <li key={ev._id || ev.eventId}>
              <Link
                to={`/safety/emergency/${ev.eventId}`}
                className="flex items-center gap-2.5 text-xs hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/40 rounded-lg px-2 py-1.5 -mx-2 transition-colors"
                aria-label={`${ev.type.replace(/_/g, ' ')} event, ${ev.status}`}
              >
                <StatusBadge status={ev.status} />
                <span className="text-slate-700 dark:text-slate-300 font-medium">{ev.type?.replace(/_/g, ' ')}</span>
                <span className="ml-auto text-slate-500 whitespace-nowrap">{timeAgo(ev.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {events.length > 0 && (
        <Link
          to="/safety/emergency"
          className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200"
        >
          View all ({total}) <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      )}
    </Card>
  );
}

function ContactsCard({ contacts, primary, onManage, canManage }) {
  if (!canManage) return null;

  return (
    <Card title="Emergency Contacts" icon={PhoneIcon} tone="indigo">
      {primary ? (
        <div className="space-y-1.5 text-xs">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{primary.name}</p>
          {primary.phone && <p className="text-slate-600 dark:text-slate-400">{primary.phone}</p>}
          {primary.relationship && <p className="text-slate-500">{primary.relationship}</p>}
          <p className="text-slate-500">
            {contacts.length} contact{contacts.length === 1 ? '' : 's'} configured
          </p>
        </div>
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">No emergency contacts configured yet.</p>
      )}
      <button
        type="button"
        onClick={onManage}
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200"
      >
        Manage contacts <ArrowRightIcon className="h-3.5 w-3.5" />
      </button>
    </Card>
  );
}