import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircleIcon, ExclamationTriangleIcon, MapPinIcon } from '@heroicons/react/24/outline';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import StatusBadge from '../../components/common/StatusBadge';
import SafetyPrivacyNotice from '../../components/safety/SafetyPrivacyNotice';
import emergencyService from '../../services/emergency.service';

/**
 * Safety History — HER OWN past journeys and safety events, as a timeline.
 *
 * Built from two owner-scoped endpoints that already exist:
 *   - GET /safe-journeys          (listJourneys, her journeys)
 *   - GET /emergency/mine         (listMyEvents, her events — added because the
 *                                   responder feed is a different, internal API)
 *
 * Neither can return another woman's records: ownership comes from the verified
 * token on the server, not from anything in this component.
 *
 * What is deliberately NOT here: responder notes, assignments, case links,
 * internal severity labels, audit entries, or anything about how the safety team
 * handled her event. A survivor's history is her own record of what happened to
 * her, not the internal operations view of it.
 */

const ACTIVE_STATUSES = ['ACTIVE', 'ON_TRACK', 'CHECKED_IN', 'DELAYED', 'USER_FEELS_UNSAFE'];

const fmt = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/** "Today" / "Yesterday" / a date, so the timeline reads like a diary. */
const dayLabel = (value) => {
  if (!value) return 'Earlier';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((startOfToday - day) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { month: 'long', day: 'numeric' });
};

const eventPresentation = (type) => {
  switch (type) {
    case 'SOS':
      return {
        icon: ExclamationTriangleIcon,
        tone: 'text-red-300',
        dot: 'bg-red-500',
        title: 'SOS emergency alert',
      };
    case 'UNSAFE':
    case 'I_FEEL_UNSAFE':
      return {
        icon: ExclamationTriangleIcon,
        tone: 'text-amber-300',
        dot: 'bg-amber-500',
        title: 'I felt unsafe',
      };
    default:
      return {
        icon: ExclamationTriangleIcon,
        tone: 'text-slate-700 dark:text-slate-300',
        dot: 'bg-slate-500',
        title: 'Safety alert',
      };
  }
};

const journeyPresentation = (status) => {
  if (status === 'COMPLETED') {
    return {
      icon: CheckCircleIcon,
      tone: 'text-emerald-300',
      dot: 'bg-emerald-500',
      title: 'Journey completed safely',
    };
  }
  if (status === 'ABORTED' || status === 'CANCELLED') {
    return {
      icon: MapPinIcon,
      tone: 'text-slate-700 dark:text-slate-300',
      dot: 'bg-slate-500',
      title: 'Journey ended early',
    };
  }
  return {
    icon: MapPinIcon,
    tone: 'text-slate-700 dark:text-slate-300',
    dot: 'bg-slate-500',
    title: 'Journey',
  };
};

export default function WomenSafetyHistoryPage() {
  const [journeys, setJourneys] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [partialError, setPartialError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    setPartialError(null);

    // Two independent reads. A failure in one must not blank the whole history,
    // and neither may silently produce an empty timeline that looks like
    // "nothing has ever happened".
    const [journeysResult, eventsResult] = await Promise.allSettled([
      emergencyService.listJourneys({ page: 1, limit: 50 }),
      emergencyService.listMyEvents({ page: 1, limit: 50 }),
    ]);

    const failures = [];
    if (journeysResult.status === 'fulfilled') {
      const payload = journeysResult.value?.data?.data || {};
      setJourneys(Array.isArray(payload.journeys) ? payload.journeys : []);
    } else {
      setJourneys([]);
      failures.push('journeys');
    }

    if (eventsResult.status === 'fulfilled') {
      const payload = eventsResult.value?.data?.data || {};
      setEvents(Array.isArray(payload.events) ? payload.events : []);
    } else {
      setEvents([]);
      failures.push('safety alerts');
    }

    if (failures.length === 2) {
      // Nothing could be loaded, so there is nothing to show.
      setError(`We could not load your ${failures.join(' and ')}. Please try again.`);
    } else if (failures.length === 1) {
      // One source failed while the other succeeded. Showing the timeline that
      // DID load, with an honest note about the gap, is better than blanking the
      // screen — and silently dropping the failure would be worse still, because
      // a missing SOS alert would look like "nothing happened".
      setPartialError(`We could not load your ${failures[0]}.`);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // One merged timeline, newest first. Only her own records are ever present.
  const timeline = useMemo(() => {
    const journeyItems = journeys.map((j) => ({
      key: `j-${j.journeyId}`,
      at: j.startedAt,
      presentation: journeyPresentation(j.status),
      subtitle: j.destination || 'No destination given',
      badge: j.status,
      active: ACTIVE_STATUSES.includes(j.status),
    }));

    const eventItems = events.map((e) => ({
      key: `e-${e.eventId || e._id}`,
      at: e.createdAt,
      presentation: eventPresentation(e.eventType || e.type),
      subtitle: e.status || null,
      badge: null,
      active: ['ACTIVE', 'ACKNOWLEDGED', 'RESPONDED', 'ESCALATED'].includes(e.status),
    }));

    return [...journeyItems, ...eventItems].sort(
      (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime()
    );
  }, [journeys, events]);

  // Group by day label, preserving order.
  const groups = useMemo(() => {
    const out = [];
    for (const item of timeline) {
      const label = dayLabel(item.at);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  }, [timeline]);

  return (
    <WomenSafetyPageShell
      title="Safety History"
      description="Your journeys and safety alerts, most recent first."
      crumb="Safety History"
    >
      {loading ? (
        <div className="detectra-glass-card rounded-2xl p-6">
          <p className="text-sm text-slate-600 dark:text-slate-400">Loading your history…</p>
        </div>
      ) : error && timeline.length === 0 ? (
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
      ) : timeline.length === 0 ? (
        <div className="detectra-glass-card rounded-2xl p-6 sm:p-7">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Nothing here yet</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            When you start a journey or raise an alert, it will appear here so you can look back on
            it later.
          </p>
          <Link
            to="/women-safety/journey"
            className="detectra-btn-primary mt-6 inline-flex min-h-[52px] w-full items-center justify-center rounded-xl px-6 text-sm font-semibold text-white"
          >
            Start a Journey
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {partialError && (
            <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
              {partialError} Some of your history may be missing from this list.
            </p>
          )}

          {groups.map((group) => (
            <section key={group.label}>
              <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                {group.label}
              </h2>
              <ul className="space-y-2">
                {group.items.map((item) => {
                  const Icon = item.presentation.icon;
                  return (
                    <li
                      key={item.key}
                      className="flex items-start gap-3.5 rounded-xl border border-white/5 bg-white/60 dark:bg-slate-900/40 px-4 py-3.5"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/60"
                      >
                        <Icon className={`h-4 w-4 ${item.presentation.tone}`} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold ${item.presentation.tone}`}>
                          {item.presentation.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400">{item.subtitle}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{fmt(item.at)}</p>
                      </div>
                      {item.badge && (
                        <span className="shrink-0">
                          <StatusBadge status={item.badge} />
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <SafetyPrivacyNotice className="mt-6" />
    </WomenSafetyPageShell>
  );
}