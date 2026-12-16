import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ShieldExclamationIcon, FunnelIcon, ArrowPathIcon, MapPinIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import emergencyService from '../../services/emergency.service';
import useAuth from '../../hooks/useAuth';
import StatusBadge from '../../components/common/StatusBadge';
import WomenSafetyPageShell, { SafetyPanelState } from '../../components/safety/WomenSafetyPageShell';
import { describeApiError } from '../../utils/requestErrors';

const FILTER_LABEL = 'All';

const STATUS_OPTIONS = [
  FILTER_LABEL, 'TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING',
  'SAFE', 'RESOLVED', 'CANCELLED', 'ESCALATED',
];

const TYPE_OPTIONS = [
  FILTER_LABEL, 'SOS', 'SILENT_SOS', 'VOICE_SOS', 'TIMER_EXPIRED',
  'MISSED_CHECK_IN', 'THREAT_REPORT', 'HARASSMENT_REPORT', 'OTHER',
];

const PRIORITY_COLORS = {
  CRITICAL: 'bg-red-900/40 text-red-300 border-red-800/40',
  HIGH: 'bg-orange-900/40 text-orange-300 border-orange-800/40',
  MEDIUM: 'bg-amber-900/30 text-amber-300 border-amber-800/40',
  LOW: 'bg-slate-100 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700/40',
};

function timeAgo(date) {
  if (!date) return '';
  const s = Math.floor((Date.now() - new Date(date)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function EmergencyFeedPage() {
  const { hasPermission } = useAuth();

  const [request, setRequest] = useState({ page: 1, status: FILTER_LABEL, type: FILTER_LABEL });
  const [events, setEvents] = useState([]);
  const [patterns, setPatterns] = useState(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);

  const seqRef = useRef(0);
  const canManage = hasPermission?.('safety.emergency_manage') || hasPermission?.('safety.emergency_respond');

  const load = useCallback(async (req) => {
    const seq = ++seqRef.current;
    if (hasLoaded) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      const params = {
        page: req.page,
        limit: 50,
        status: req.status === FILTER_LABEL ? undefined : req.status,
        type: req.type === FILTER_LABEL ? undefined : req.type,
      };
      const [evRes, pRes] = await Promise.all([
        emergencyService.listEvents(params),
        emergencyService.patterns().catch(() => null),
      ]);
      if (seq !== seqRef.current) return;
      setEvents(evRes?.data?.data?.events || []);
      setTotal(evRes?.data?.data?.pagination?.total || 0);
      setTotalPages(evRes?.data?.data?.pagination?.pages || 1);
      setPatterns(pRes?.data?.data || null);
      setHasLoaded(true);
      setUpdatedAt(new Date());
    } catch (err) {
      if (seq === seqRef.current) {
        setError(describeApiError(err, 'Unable to load emergency events.'));
      }
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [hasLoaded]);

  useEffect(() => { load(request); }, [load, request]);

  const changeFilter = (kind, value) => {
    setRequest((r) => ({ ...r, [kind]: value, page: 1 }));
  };

  const goToPage = (p) => setRequest((r) => ({ ...r, page: p }));

  const clearFilters = () => setRequest((r) => ({ ...r, status: FILTER_LABEL, type: FILTER_LABEL, page: 1 }));

  const handleEvaluate = async () => {
    setEvaluating(true);
    try { await emergencyService.evaluateTimers(); } catch { /* lazy eval - best effort */ } finally { setEvaluating(false); load(request); }
  };

  const filtersActive = request.status !== FILTER_LABEL || request.type !== FILTER_LABEL;
  const scopeLabel =
    patterns?.scope === 'own' ? 'your reports'
      : patterns?.scope ? 'authorized reports'
        : null;

  return (
    <WomenSafetyPageShell
      title={<span className="flex items-center gap-2"><ShieldExclamationIcon className="h-6 w-6 text-indigo-400" /> Emergency Feed</span>}
      badge="Women Safety"
      description={
        patterns
          ? `${total} reports · scope: ${scopeLabel || 'authorized'}`
          : 'All authorized emergency reports'
      }
      crumb="Emergency Feed"
      actions={
        <div className="flex items-center gap-3">
          {updatedAt && (
            <span className="text-[11px] text-slate-500 hidden sm:inline">
              Updated {timeAgo(updatedAt.toISOString())}
            </span>
          )}
          <button
            type="button"
            onClick={() => load(request)}
            disabled={loading || refreshing}
            aria-label={refreshing ? 'Refreshing emergency feed' : 'Refresh emergency feed'}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50"
          >
            <ArrowPathIcon className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          {canManage && (
            <button
              type="button"
              onClick={handleEvaluate}
              disabled={evaluating}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50"
            >
              <ArrowPathIcon className={`h-4 w-4 ${evaluating ? 'animate-spin' : ''}`} />
              {evaluating ? 'Evaluating...' : 'Evaluate timers'}
            </button>
          )}
        </div>
      }
    >
      {/* Backend-driven filters: sent to GET /emergency as status & type query params */}
      <div className="flex flex-col sm:flex-row sm:items-end gap-3 mb-5">
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <FunnelIcon className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
          <select
            value={request.status}
            onChange={(e) => changeFilter('status', e.target.value)}
            aria-label="Filter by status"
            className="px-3 py-2 rounded-lg text-xs bg-slate-100 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700/40"
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{s === FILTER_LABEL ? 'All statuses' : s}</option>
            ))}
          </select>
        </label>
        <select
          value={request.type}
          onChange={(e) => changeFilter('type', e.target.value)}
          aria-label="Filter by type"
          className="px-3 py-2 rounded-lg text-xs bg-slate-100 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700/40"
        >
          {TYPE_OPTIONS.map((t) => (
            <option key={t} value={t}>{t === FILTER_LABEL ? 'All types' : t.replace(/_/g, ' ')}</option>
          ))}
        </select>
        <span className="text-[11px] text-slate-600">
          {total} event{total === 1 ? '' : 's'}
        </span>
        {filtersActive && (
          <button
            type="button"
            onClick={clearFilters}
            className="text-[11px] text-indigo-300 hover:text-indigo-200 underline underline-offset-2"
          >
            Clear filters
          </button>
        )}
      </div>

      {loading && !hasLoaded ? (
        <SafetyPanelState loading />
      ) : error && !hasLoaded && events.length === 0 ? (
        <SafetyPanelState error={error} onRetry={() => load(request)} />
      ) : (
        <>
          {error && (
            <div role="alert" className="flex items-center gap-2 mb-4 bg-red-950/40 border border-red-800/40 rounded-xl px-4 py-3 text-xs text-red-300">
              <ExclamationTriangleIcon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => load(request)} className="font-semibold hover:underline">Retry</button>
            </div>
          )}

          {events.length === 0 ? (
            filtersActive ? (
              <SafetyPanelState
                empty
                emptyMessage="No emergency events match the selected filters."
              />
            ) : (
              <SafetyPanelState empty emptyMessage="No emergency events yet. SOS alerts and safety reports will appear here." />
            )
          ) : (
            <>
              <div className="space-y-3">
                {events.map((ev) => (
                  <Link
                    key={ev._id || ev.eventId}
                    to={`/safety/emergency/${ev.eventId}`}
                    className="block detectra-card p-5 hover:border-indigo-500/30 transition-colors"
                    aria-label={`${ev.type?.replace(/_/g, ' ')} event, status ${ev.status}`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wide">{ev.type?.replace(/_/g, ' ')}</span>
                          <StatusBadge status={ev.status} />
                          {ev.priority && (
                            <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${PRIORITY_COLORS[ev.priority] || PRIORITY_COLORS.MEDIUM}`}>{ev.priority}</span>
                          )}
                          {ev.anonymous && <span className="text-[10px] text-slate-500 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 rounded-full">Anonymous</span>}
                          {ev.locationShared && <span className="text-[10px] text-green-400">● Location shared</span>}
                        </div>
                        {ev.description && <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{ev.description}</p>}
                        {ev.location?.address && (
                          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                            <MapPinIcon className="h-3.5 w-3.5" />
                            {ev.location?.address}
                          </p>
                        )}
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          {ev.status === 'ESCALATED'
                            ? 'Escalated for response'
                            : ev.status === 'RESPONDING'
                              ? 'Responder on the way'
                              : ev.status === 'ACKNOWLEDGED'
                                ? 'Acknowledged — response in progress'
                                : ev.responder
                                  ? 'Responder assigned'
                                  : 'Awaiting response'}
                        </p>
                      </div>
                      <div className="text-[11px] text-slate-500 whitespace-nowrap">{timeAgo(ev.createdAt)}</div>
                    </div>
                  </Link>
                ))}
              </div>
              {totalPages > 1 && (
                <div className="flex justify-center gap-2 mt-6">
                  <button
                    type="button"
                    disabled={request.page <= 1}
                    onClick={() => goToPage(request.page - 1)}
                    className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700/40 rounded-lg disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="px-3 py-1.5 text-xs text-slate-500">
                    Page {request.page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={request.page >= totalPages}
                    onClick={() => goToPage(request.page + 1)}
                    className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700/40 rounded-lg disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </WomenSafetyPageShell>
  );
}