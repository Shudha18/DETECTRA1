import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ShieldCheckIcon, MapPinIcon, ArrowLeftIcon } from '@heroicons/react/24/outline';
import emergencyService from '../../services/emergency.service';
import useAuth from '../../hooks/useAuth';
import StatusBadge from '../../components/common/StatusBadge';
import WomenSafetyPageShell, { SafetyPanelState } from '../../components/safety/WomenSafetyPageShell';
import { describeApiError } from '../../utils/requestErrors';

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

const OPEN = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'];
const RESPONDABLE = OPEN.concat(['SAFE']);

export default function EmergencyDetailPage() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionLoading, setActionLoading] = useState('');
  const [toast, setToast] = useState('');
  const [escalateReason, setEscalateReason] = useState('');
  const [priorityForm, setPriorityForm] = useState({ priority: 'HIGH', reason: '' });
  const [locForm, setLocForm] = useState({ lat: '', lng: '', address: '' });

  const isOwner = event && user && String(event.reportedBy?._id || event.reportedBy?.id || event.reportedBy) === String(user._id || user.id);
  const isManage = hasPermission?.('safety.emergency_manage') || hasPermission?.('safety.emergency_respond');
  const isOpen = event && OPEN.includes(event.status);
  const isRespondable = event && RESPONDABLE.includes(event.status);
  const isClosed = event && ['RESOLVED', 'CANCELLED'].includes(event.status);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const res = await emergencyService.getEvent(eventId);
      setEvent(res?.data?.data || res?.data);
    } catch (err) {
      setError(describeApiError(err, 'Unable to load emergency event.'));
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn, label) => {
    setActionLoading(label); setToast('');
    try { await fn(); await load(); setToast({ type: 'ok', msg: `${label} completed.` }); }
      catch (err) { setToast({ type: 'err', msg: describeApiError(err, `${label} failed.`) }); }
    finally { setActionLoading(''); }
  };

  if (loading) return (
    <WomenSafetyPageShell title="Emergency Report" crumb="Emergency Feed">
      <SafetyPanelState loading />
    </WomenSafetyPageShell>
  );
  if (error) return (
    <WomenSafetyPageShell title="Emergency Report" crumb="Emergency Feed">
      <SafetyPanelState error={error} onRetry={load} />
      <div className="mt-4 text-center">
        <button onClick={() => navigate('/safety/emergency')} className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">Back to feed</button>
      </div>
    </WomenSafetyPageShell>
  );

  return (
    <WomenSafetyPageShell
      title="Emergency Report"
      badge={event?.eventId}
      description={event ? `${event.type?.replace(/_/g, ' ')} · ${event.status?.replace(/_/g, ' ')}` : undefined}
      crumb="Emergency Feed"
    >
      <button onClick={() => navigate('/safety/emergency')} className="inline-flex items-center gap-2 text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 mb-6 transition-colors">
        <ArrowLeftIcon className="h-3.5 w-3.5" /> Back to feed
      </button>

        {toast && (
          <div className={`mb-6 rounded-xl p-4 text-sm ${toast.type === 'ok' ? 'bg-green-950/30 border border-green-800/40 text-green-300' : 'bg-red-950/30 border border-red-800/40 text-red-300'}`}>
            {toast.msg}
          </div>
        )}

        <div className="detectra-card p-6 sm:p-8 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-5">
            <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wide">{event.type?.replace(/_/g, ' ')}</span>
            <StatusBadge status={event.status} />
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${PRIORITY_COLORS[event.priority] || PRIORITY_COLORS.MEDIUM}`}>{event.priority}</span>
            <span className="text-[11px] text-slate-500 ml-auto">{timeAgo(event.createdAt)}</span>
          </div>
          {event.description && <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{event.description}</p>}
          <div className="flex flex-wrap gap-3 mt-4 text-[11px] text-slate-500">
            {event.source && <span>Source: {event.source}</span>}
            {event.reportedBy && <span>Reported by: {event.reportedBy.name || event.reportedBy.email || 'Unknown'}</span>}
            {event.anonymous && <span className="text-slate-500">Anonymous report</span>}
          </div>
        </div>

        {event.location && (event.locationShared || event.location?.lat) && (
          <div className="detectra-card p-5 mb-6">
            <div className="flex items-center gap-2 mb-2">
              <MapPinIcon className="h-4 w-4 text-indigo-400" />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">Location</p>
              {!event.locationShared && <span className="text-[10px] text-slate-500 ml-auto">Location sharing stopped</span>}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">{event.location.address || `${event.location.lat?.toFixed(5)}, ${event.location.lng?.toFixed(5)}`}</p>
            <p className="text-[11px] text-slate-600 mt-1">Location may be approximate and time-limited.</p>
          </div>
        )}

        {event.aiAdvisory ? (
          <div className="detectra-card p-5 mb-6 bg-gradient-to-br from-indigo-950/10 to-slate-900/50 border-indigo-800/30">
            <div className="flex items-center gap-2 mb-3">
              <ShieldCheckIcon className="h-4 w-4 text-indigo-400" />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">AI Safety Advisory</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3 text-[11px]">
              <div><span className="text-slate-500">Model</span><p className="text-slate-700 dark:text-slate-300 mt-0.5">{event.aiAdvisory.model}</p></div>
              <div><span className="text-slate-500">Confidence</span><p className="text-slate-700 dark:text-slate-300 mt-0.5">{Math.round((event.aiAdvisory.confidence || 0) * 100)}%</p></div>
              <div><span className="text-slate-500">Recommended</span><p className="mt-0.5"><span className={`text-[10px] px-2 py-0.5 rounded-full border ${PRIORITY_COLORS[event.aiAdvisory.recommendedPriority] || PRIORITY_COLORS.MEDIUM}`}>{event.aiAdvisory.recommendedPriority}</span></p></div>
              <div><span className="text-slate-500">Generated</span><p className="text-slate-700 dark:text-slate-300 mt-0.5">{timeAgo(event.aiAdvisory.generatedAt)}</p></div>
            </div>
            {event.aiAdvisory.analysis && <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap">{event.aiAdvisory.analysis}</p>}
            {event.aiAdvisory.indicators?.length > 0 && (
              <ul className="mt-3 space-y-1">
                {event.aiAdvisory.indicators.map((ind, i) => <li key={i} className="text-[11px] text-slate-600 dark:text-slate-400">· {ind}</li>)}
              </ul>
            )}
            <p className="mt-3 text-[10px] text-slate-600 italic">This guidance is rule-based and does not replace human judgement.</p>
          </div>
        ) : (
          <div className="detectra-card p-5 mb-6 bg-slate-50 dark:bg-slate-900/30">
            <p className="text-xs text-slate-500">AI safety advisory is currently unavailable.</p>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="detectra-card p-5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-4">Timeline</p>
              {event.statusHistory?.length > 0 ? (
                <div className="space-y-3">
                  {[...event.statusHistory].reverse().map((h, i) => (
                    <div key={i} className="flex items-start gap-3 text-xs">
                      <StatusBadge status={h.status} />
                      <div className="flex-1">
                        <p className="text-slate-600 dark:text-slate-400">{h.note || 'Status updated'}</p>
                        {h.changedBy && <p className="text-slate-600 mt-0.5">by {typeof h.changedBy === 'object' ? (h.changedBy.name || h.changedBy.email) : 'system'}</p>}
                      </div>
                      <span className="text-slate-600 whitespace-nowrap">{timeAgo(h.at)}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="text-xs text-slate-600">No timeline events recorded.</p>}
            </div>

            <div className="detectra-card p-5">
              <div className="flex items-center gap-2 mb-4">
                <MapPinIcon className="h-4 w-4 text-indigo-400" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">Linked Journeys</p>
                <span className="ml-auto text-[10px] text-slate-500">{(event.journeys || []).length} linked</span>
              </div>
              {(event.journeys || []).length === 0 ? (
                <p className="text-xs text-slate-600">No safe journeys are linked to this event.</p>
              ) : (
                <div className="space-y-3">
                  {(event.journeys || []).map((j) => (
                    <div key={j.journeyId || String(j._id || '')} className="rounded-xl border border-slate-300 dark:border-slate-700/40 bg-slate-50 dark:bg-slate-900/30 p-3 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{j.journeyId || 'journey'}</span>
                        <StatusBadge status={j.status} />
                        <span className="text-slate-500">mode · {j.locationMode ? j.locationMode.replace(/_/g, ' ').toLowerCase() : '—'}</span>
                        {j.expectedArrivalAt && <span className="ml-auto text-slate-500">expected {new Date(j.expectedArrivalAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[10px] text-slate-500">
                        {j.destination ? <span className="text-slate-600 dark:text-slate-400">going to {j.destination}</span> : null}
                        {j.vehicleType ? <span className="text-slate-600 dark:text-slate-400">{j.vehicleType.replace(/_/g, ' ').toLowerCase()}{j.vehicleNumber ? ` · ${j.vehicleNumber}` : ''}</span> : null}
                        {j.lastLocation ? (
                          <span className="inline-flex items-center gap-1 text-sky-300"><MapPinIcon className="h-3 w-3" /> last known {(j.lastLocation.address || `${Number(j.lastLocation.lat).toFixed(4)}, ${Number(j.lastLocation.lng).toFixed(4)}`)}{j.lastLocation.accuracy != null ? ` (±${Math.round(j.lastLocation.accuracy)}m)` : ''}{j.lastLocation.capturedAt ? ` · ${timeAgo(j.lastLocation.capturedAt)}` : ''}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1"><MapPinIcon className="h-3 w-3" /> Location unavailable.</span>
                        )}
                        {j.unsafeReasonCategory ? <span className="text-amber-300/90">reason · {j.unsafeReasonCategory.replace(/_/g, ' ').toLowerCase()}</span> : null}
                        {j.unsafeReason ? <span className="text-amber-200/80">{j.unsafeReason}</span> : null}
                        {j.unsafeDetails ? <span className="basis-full text-slate-600 dark:text-slate-400">{j.unsafeDetails}</span> : null}
                        {j.checkInCount ? <span>{j.checkInCount} check-in{j.checkInCount === 1 ? '' : 's'}</span> : null}
                        {j.lastCheckInAt && <span>last check-in {timeAgo(j.lastCheckInAt)}</span>}
                        {j.delayMinutes ? <span className="text-amber-300">delayed {j.delayMinutes} min · not auto-escalated</span> : null}
                      </div>
                    </div>
                  ))}
                  <p className="text-[9px] text-slate-600">Journeys reach responders only through events they are authorized to view; each card shows the most recent known location, never the check-in history.</p>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-5">
            {isOpen && isOwner && (
              <div className="detectra-card p-5">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-3">Are you safe?</p>
                <div className="flex gap-2">
                  <button onClick={() => act(() => emergencyService.areYouSafe(event.eventId, 'SAFE'), 'Safe confirmation')} disabled={!!actionLoading} className="flex-1 px-3 py-2 text-xs font-medium bg-green-900/30 hover:bg-green-800/40 text-green-300 border border-green-800/40 rounded-xl transition-colors disabled:opacity-50">
                    I am safe
                  </button>
                  <button onClick={() => act(() => emergencyService.areYouSafe(event.eventId, 'NEED_HELP'), 'Need help')} disabled={!!actionLoading} className="flex-1 px-3 py-2 text-xs font-medium bg-red-900/30 hover:bg-red-800/40 text-red-300 border border-red-800/40 rounded-xl transition-colors disabled:opacity-50">
                    I need help
                  </button>
                </div>
              </div>
            )}

            {isRespondable && isManage && (
              <>
                <div className="detectra-card p-5 space-y-3">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">Responder actions</p>
                  {['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'ESCALATED', 'SAFE'].includes(event.status) && (
                    <button onClick={() => act(() => emergencyService.respond(event.eventId), 'Start response')} disabled={!!actionLoading} className="w-full px-3 py-2 text-xs font-medium bg-red-900/30 hover:bg-red-800/40 text-red-300 border border-red-800/40 rounded-xl transition-colors disabled:opacity-50">
                      Start response
                    </button>
                  )}
                  {['TRIGGERED', 'CONFIRMED'].includes(event.status) && (
                    <button onClick={() => act(() => emergencyService.acknowledge(event.eventId), 'Acknowledge')} disabled={!!actionLoading} className="w-full px-3 py-2 text-xs font-medium bg-indigo-900/30 hover:bg-indigo-800/40 text-indigo-300 border border-indigo-800/40 rounded-xl transition-colors disabled:opacity-50">
                      Acknowledge
                    </button>
                  )}
                  {['ACKNOWLEDGED', 'RESPONDING'].includes(event.status) && (
                    <button onClick={() => act(() => emergencyService.markSafe(event.eventId), 'Mark safe')} disabled={!!actionLoading} className="w-full px-3 py-2 text-xs font-medium bg-green-900/30 hover:bg-green-800/40 text-green-300 border border-green-800/40 rounded-xl transition-colors disabled:opacity-50">
                      Mark Safe
                    </button>
                  )}
                  {['SAFE', 'ACKNOWLEDGED', 'RESPONDING'].includes(event.status) && (
                    <button onClick={() => act(() => emergencyService.resolve(event.eventId), 'Resolve')} disabled={!!actionLoading} className="w-full px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50">
                      Resolve
                    </button>
                  )}
                  <div className="flex gap-2">
                    <input value={escalateReason} onChange={(e) => setEscalateReason(e.target.value)} placeholder="Escalation reason (optional)" maxLength={500} className="flex-1 px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent placeholder-slate-600" />
                    <button onClick={() => act(() => emergencyService.escalate(event.eventId, escalateReason), 'Escalate')} disabled={!!actionLoading} className="px-3 py-2 text-xs font-medium bg-orange-900/30 hover:bg-orange-800/40 text-orange-300 border border-orange-800/40 rounded-xl transition-colors disabled:opacity-50">
                      Escalate
                    </button>
                  </div>
                  {/* "Escalate" here raises the event's status inside Detectra and
                      logs it. It notifies nobody, and a responder using this
                      control must not believe that it did. */}
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Escalate raises this event to <span className="text-slate-600 dark:text-slate-400">ESCALATED</span> inside Detectra and records it in
                    the audit trail. It sends no notification to police or any outside party. To route an event to law
                    enforcement or the legal office, record a safety escalation from this page.
                  </p>
                </div>

                <div className="detectra-card p-5 space-y-3">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">Priority override</p>
                  <select value={priorityForm.priority} onChange={(e) => setPriorityForm((f) => ({ ...f, priority: e.target.value }))} className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500">
                    {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  <input value={priorityForm.reason} onChange={(e) => setPriorityForm((f) => ({ ...f, reason: e.target.value }))} placeholder="Reason (optional)" maxLength={500} className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
                  <button onClick={() => act(() => emergencyService.priorityOverride(event.eventId, priorityForm.priority, priorityForm.reason), 'Priority updated')} disabled={!!actionLoading || priorityForm.priority === event.priority} className="w-full px-3 py-2 text-xs font-medium bg-indigo-900/30 hover:bg-indigo-800/40 text-indigo-300 border border-indigo-800/40 rounded-xl transition-colors disabled:opacity-50">
                    Apply priority
                  </button>
                </div>
              </>
            )}

            {isOpen && isOwner && !event.locationShared && !event.privacy?.locationRestricted && (
              <div className="detectra-card p-5 space-y-3">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">Share location</p>
                <input value={locForm.lat} onChange={(e) => setLocForm((f) => ({ ...f, lat: e.target.value }))} placeholder="Latitude" type="number" step="any" className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
                <input value={locForm.lng} onChange={(e) => setLocForm((f) => ({ ...f, lng: e.target.value }))} placeholder="Longitude" type="number" step="any" className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
                <input value={locForm.address} onChange={(e) => setLocForm((f) => ({ ...f, address: e.target.value }))} placeholder="Address (optional)" maxLength={300} className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600" />
                <button onClick={() => act(() => emergencyService.shareLocation(event.eventId, { lat: Number(locForm.lat), lng: Number(locForm.lng), address: locForm.address || undefined }), 'Location shared')} disabled={!!actionLoading || !locForm.lat || !locForm.lng} className="w-full px-3 py-2 text-xs font-medium bg-indigo-900/30 hover:bg-indigo-800/40 text-indigo-300 border border-indigo-800/40 rounded-xl transition-colors disabled:opacity-50">
                  Share location
                </button>
              </div>
            )}

            {isOpen && isOwner && event.locationShared && (
              <div className="detectra-card p-5">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-3">Location shared</p>
                <button onClick={() => act(() => emergencyService.stopLocationShare(event.eventId), 'Location sharing stopped')} disabled={!!actionLoading} className="w-full px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50">
                  Stop sharing location
                </button>
</div>
            )}

            {isOpen && isOwner && !isClosed && (
              <div className="detectra-card p-5">
                <button onClick={() => act(() => emergencyService.cancel(event.eventId, 'Cancelled by reporter'), 'Cancelled')} disabled={!!actionLoading} className="w-full px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50">
                  Cancel event
                </button>
              </div>
            )}
          </div>
        </div>
    </WomenSafetyPageShell>
  );
}