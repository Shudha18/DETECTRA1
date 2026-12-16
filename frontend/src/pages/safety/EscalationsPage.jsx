import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpOnSquareIcon, ShieldCheckIcon, BoltIcon, MapPinIcon, ClockIcon, ChevronRightIcon,
  InformationCircleIcon, FolderPlusIcon, ScaleIcon,
} from '@heroicons/react/24/outline';
import WomenSafetyPageShell, { SafetyPanelState } from '../../components/safety/WomenSafetyPageShell';
import escalationService from '../../services/escalation.service';
import useAuth from '../../hooks/useAuth';
import { describeApiError } from '../../utils/requestErrors';

// OPEN is a server-side filter, not a status: it means "every status that is
// still to do", tracked by the backend's own open-status list. Naming the two
// open statuses here would be a second place for a new status to be forgotten,
// and the failure would be a responder looking at an empty queue that is not
// empty. PENDING is still listed, because records created before Part 7 carry
// it and it must remain readable.
const OPEN_STATUSES = ['ESCALATION_RECORDED', 'PENDING'];

const STATUSES = [
  { value: 'ESCALATION_RECORDED', label: 'Recorded for follow-up', tone: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  { value: 'PENDING', label: 'Pending (legacy)', tone: 'border-amber-500/20 bg-amber-500/5 text-amber-300/80' },
  { value: 'COMPLETED', label: 'Completed', tone: 'border-green-500/40 bg-green-500/10 text-green-300' },
  { value: 'CANCELLED', label: 'Cancelled', tone: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' },
];

const STATUS_META = Object.fromEntries(STATUSES.map((s) => [s.value, s]));

const isOpen = (esc) => OPEN_STATUSES.includes(esc.status);

const TARGET_META = {
  POLICE: { label: 'Police follow-up', tone: 'border-sky-500/40 bg-sky-500/10 text-sky-300' },
  LEGAL_OFFICER: { label: 'Legal officer', tone: 'border-purple-500/40 bg-purple-500/10 text-purple-300' },
  BOTH: { label: 'Police + legal', tone: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300' },
};

const URGENCY_META = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

// The three actions that collect a note. Kept in one table so the wording of
// every dialog — including what it refuses to promise — is reviewed together.
const ACTION_COPY = {
  resolve: {
    title: 'Mark escalation resolved',
    sub: 'This will be recorded in the audit trail with your identity.',
    label: 'Note (optional)',
    placeholder: 'Outcome / follow-up taken',
    confirm: 'Mark resolved',
    tone: 'bg-green-600 hover:bg-green-500',
  },
  cancel: {
    title: 'Cancel escalation',
    sub: 'This will be recorded in the audit trail with your identity.',
    label: 'Note (required to record why)',
    placeholder: 'Reason for cancelling',
    confirm: 'Cancel escalation',
    tone: 'bg-red-600 hover:bg-red-500',
  },
  legal: {
    title: 'Request legal review',
    sub: 'On the case linked to this escalation · recorded in the audit trail with your identity.',
    label: 'What question should the Legal Officer assess? (required)',
    placeholder: 'e.g. Whether this repeated-contact pattern meets the legal threshold',
    confirm: 'Request review',
    tone: 'bg-purple-600 hover:bg-purple-500',
  },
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

export default function EscalationsPage() {
  const { isSafetyResponder, isLegal, isAdmin } = useAuth();
  const canCancel = isSafetyResponder();
  const [escalations, setEscalations] = useState([]);
  const [total, setTotal] = useState(0);
  // The forward queue, not one status: what a responder opens this page for.
  const [status, setStatus] = useState('OPEN');
  const [target, setTarget] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState('');
  const [actionTarget, setActionTarget] = useState(null);
  const [note, setNote] = useState('');
  const [action, setAction] = useState('resolve');
  const [caseForm, setCaseForm] = useState(null);
  const [caseFormFields, setCaseFormFields] = useState({ title: '', description: '', priority: 'HIGH' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await escalationService.listEscalations({
        status: status || undefined,
        target: target || undefined,
        page: 1,
        limit: 100,
      });
      setEscalations(res?.data?.data?.escalations || []);
      setTotal(res?.data?.data?.total || 0);
    } catch (err) {
      setError(describeApiError(err, 'Unable to load escalations.'));
    } finally {
      setLoading(false);
    }
  }, [status, target]);

  useEffect(() => { load(); }, [load]);

  const runAction = async (e) => {
    e.preventDefault();
    if (!actionTarget || busy) return;
    setBusy(actionTarget.escalationId);
    setToast(null);
    try {
      if (action === 'resolve') {
        await escalationService.resolveEscalation(actionTarget.escalationId, note.trim());
        setToast({ type: 'ok', msg: 'Escalation resolved and recorded in the audit trail.' });
      } else if (action === 'cancel') {
        await escalationService.cancelEscalation(actionTarget.escalationId, note.trim());
        setToast({ type: 'ok', msg: 'Escalation cancelled and recorded in the audit trail.' });
      } else {
        // The message deliberately says a request was made. The assessment, and
        // any conclusion, belong to the Legal Officer — this page has not made
        // one and must not read as though it had.
        await escalationService.requestLegalReview(actionTarget.escalationId, note.trim());
        setToast({ type: 'ok', msg: 'Legal review requested on the linked case. No conclusion has been recorded — the Legal Officer makes the assessment.' });
      }
      setActionTarget(null);
      setNote('');
      await load();
    } catch (err) {
      setToast({ type: 'err', msg: describeApiError(err, 'That escalation action could not be completed.') });
    } finally {
      setBusy('');
    }
  };

  const openCaseForm = (esc) => {
    setCaseForm(esc);
    setCaseFormFields({
      title: (esc.summary || esc.reason || 'Safety escalation follow-up').slice(0, 200),
      description: `Opened from safety escalation ${esc.escalationId} (event ${esc.sourceEventId}).\n\n${esc.reason || ''}`.trim(),
      priority: esc.urgency || 'HIGH',
    });
  };

  const submitCase = async (e) => {
    e.preventDefault();
    if (!caseForm || busy) return;
    setBusy(caseForm.escalationId);
    setToast(null);
    try {
      const res = await escalationService.createCaseFromEscalation(caseForm.escalationId, {
        title: caseFormFields.title.trim(),
        description: caseFormFields.description.trim() || undefined,
        priority: caseFormFields.priority,
      });
      const caseNumber = res?.data?.data?.case?.caseNumber;
      setToast({ type: 'ok', msg: `Case ${caseNumber || ''} created and linked. The safety record was referenced, not copied.`.trim() });
      setCaseForm(null);
      await load();
    } catch (err) {
      setToast({ type: 'err', msg: describeApiError(err, 'The investigation case could not be created.') });
    } finally {
      setBusy('');
    }
  };

  const openAction = (esc, kind) => {
    setAction(kind);
    setActionTarget(esc);
    setNote('');
  };

  const womanLabel = (esc) => {
    if (!esc.womanSnapshot) return 'Reported anonymously';
    return esc.womanSnapshot.name || (esc.womanSnapshot.phone ? `Phone ${esc.womanSnapshot.phone}` : 'Woman user');
  };

  return (
    <WomenSafetyPageShell
      title={<span className="flex items-center gap-2"><ArrowUpOnSquareIcon className="h-6 w-6 text-indigo-400" /> Safety Escalations</span>}
      badge={isLegal() ? 'Legal Officer' : 'Safety Operations'}
      description="Internal escalation records created by safety responders for law-enforcement or legal follow-up"
      crumb="Escalations"
    >
      <p className="mb-5 rounded-xl border border-slate-200 dark:border-slate-800/70 bg-slate-50 dark:bg-slate-900/30 p-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
        Escalations are internal Detectra records created from an emergency event. Recording, completing or handing off one does
        <span className="text-amber-300"> not</span> send a live notification to police or legal offices — follow-up happens
        through the official channels of your organisation. Every escalation action (create / view / open case / request legal
        review / resolve / cancel) is written to the tamper-evident audit chain.
      </p>

      {toast && (
        <div role="status" aria-live="polite" className={`mb-5 rounded-xl p-4 text-sm ${toast.type === 'ok' ? 'bg-green-950/30 border border-green-800/40 text-green-300' : 'bg-red-950/30 border border-red-800/40 text-red-300'}`}>
          {toast.msg}
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}
            className="bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500">
            <option value="">All</option>
            <option value="OPEN">Needs follow-up (open)</option>
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        {!isLegal() && (
          <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            Target
            <select value={target} onChange={(e) => setTarget(e.target.value)}
              className="bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500">
              <option value="">All targets</option>
              {Object.entries(TARGET_META).map(([value, m]) => <option key={value} value={value}>{m.label}</option>)}
            </select>
          </label>
        )}
        {isLegal() && (
          <span className="text-[11px] text-slate-500">Legal officers only see escalations targeted at legal follow-up.</span>
        )}
        <span className="ml-auto text-[11px] text-slate-500">{total} escalation{total === 1 ? '' : 's'}</span>
      </div>

      <SafetyPanelState loading={loading} error={error} onRetry={load} empty={!loading && !error && escalations.length === 0} emptyMessage="No escalations match these filters.">
        <>
          <div className="space-y-3">
            {escalations.map((esc) => (
              <div key={esc.escalationId} className="detectra-card p-5">
                <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border ${TARGET_META[esc.target]?.tone || 'border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'}`}>
                        {TARGET_META[esc.target]?.label || esc.target}
                      </span>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border ${STATUS_META[esc.status]?.tone || 'border-slate-300 dark:border-slate-700/40 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'}`}>
                        {STATUS_META[esc.status]?.label || esc.status}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-orange-700/40 bg-orange-950/30 text-orange-300">
                        <BoltIcon className="h-3 w-3" /> {URGENCY_META[esc.urgency] || esc.urgency || 'High'}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">{esc.summary || 'Escalation'}</p>
                    {esc.reason && <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">{esc.reason}</p>}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1"><ShieldCheckIcon className="h-3.5 w-3.5" /> {womanLabel(esc)}</span>
                      <span className="inline-flex items-center gap-1"><MapPinIcon className="h-3.5 w-3.5" />
                        {esc.location && (esc.location.lat != null || esc.location.address) ? (esc.location.address ? cut(esc.location.address, 40) : `${esc.location.lat.toFixed(5)}, ${esc.location.lng.toFixed(5)}`) : 'No location shared'}
                      </span>
                      <span className="inline-flex items-center gap-1"><ClockIcon className="h-3.5 w-3.5" /> {fmtTime(esc.createdAt)} ({timeAgo(esc.createdAt)})</span>
                      <span className="text-slate-600">event {shortId(esc.sourceEventId)}</span>
                      {esc.linkedCaseId && <span className="text-indigo-300">linked case {shortId(esc.linkedCaseId)}</span>}
                      {esc.resolvedAt && <span className="text-green-300/80">resolved {timeAgo(esc.resolvedAt)}</span>}
                      {esc.cancelledAt && <span>cancelled {timeAgo(esc.cancelledAt)}</span>}
                    </div>
                    {/* The delivery truth, stated per record. It comes from the
                        server rather than being composed here, so the page cannot
                        imply a notification the backend did not send. */}
                    {esc.externalNotification && !esc.externalNotification.sent && (
                      <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                        <InformationCircleIcon className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{esc.externalNotification.statement}</span>
                      </p>
                    )}

                    {isOpen(esc) && (
                      <div className="mt-3 flex flex-wrap gap-2 items-center">
                        <button onClick={() => openAction(esc, 'resolve')} disabled={!!busy}
                          className="px-3 py-2 min-h-[40px] text-[11px] font-medium bg-green-900/30 hover:bg-green-800/40 border border-green-800/40 text-green-300 rounded-xl transition-colors disabled:opacity-50">
                          Mark resolved
                        </button>
                        {canCancel && (
                          <button onClick={() => openAction(esc, 'cancel')} disabled={!!busy}
                            className="px-3 py-2 min-h-[40px] text-[11px] font-medium bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 text-slate-700 dark:text-slate-300 rounded-xl transition-colors disabled:opacity-50">
                            Cancel escalation
                          </button>
                        )}

                        {/* Part 7 actions, offered strictly on what the server said
                            this caller may do. A control that exists and then fails
                            teaches users to distrust the page, so an unavailable
                            action is stated and not rendered as a button. */}
                        {esc.capabilities?.canOpenCase && (
                          <button onClick={() => openCaseForm(esc)} disabled={!!busy}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-[11px] font-medium bg-indigo-900/30 hover:bg-indigo-800/40 border border-indigo-800/40 text-indigo-300 rounded-xl transition-colors disabled:opacity-50">
                            <FolderPlusIcon className="h-3.5 w-3.5" /> Open investigation case
                          </button>
                        )}
                        {esc.linkedCaseId && esc.capabilities?.canRequestLegalReview && (
                          <button onClick={() => openAction(esc, 'legal')} disabled={!!busy}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-[11px] font-medium bg-purple-900/30 hover:bg-purple-800/40 border border-purple-800/40 text-purple-300 rounded-xl transition-colors disabled:opacity-50">
                            <ScaleIcon className="h-3.5 w-3.5" /> Request legal review
                          </button>
                        )}

                        {/* Why the follow-on step is missing, when it is missing for
                            this caller. Silence would read as "already handled". */}
                        {!esc.linkedCaseId && esc.capabilities?.caseCreationUnavailableReason && (
                          <span className="text-[11px] text-slate-500 self-center">
                            No case yet — {esc.capabilities.caseCreationUnavailableReason}
                          </span>
                        )}
                        {esc.linkedCaseId && !esc.capabilities?.canRequestLegalReview
                          && esc.capabilities?.legalReviewUnavailableReason && (
                          <span className="text-[11px] text-slate-500 self-center">
                            {esc.capabilities.legalReviewUnavailableReason}
                          </span>
                        )}

                        {isAdmin() && (
                          <a href={`/safety/emergency/${esc.sourceEventId}`} className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-[11px] font-medium text-indigo-300 hover:text-indigo-200">
                            View source event <ChevronRightIcon className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      </SafetyPanelState>

      {actionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="esc-action-title">
          <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={() => setActionTarget(null)} />
          <div className="relative w-full max-w-sm detectra-card bg-white/95 dark:bg-slate-900/95 p-6">
            <p id="esc-action-title" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {ACTION_COPY[action]?.title}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-4">
              Event {shortId(actionTarget.sourceEventId)} · {ACTION_COPY[action]?.sub}
            </p>
            <form onSubmit={runAction} className="space-y-3">
              <div>
                <label htmlFor="esc-note" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">{ACTION_COPY[action]?.label}</label>
                <textarea
                  id="esc-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={action === 'legal' ? 3000 : 1000}
                  rows={3}
                  placeholder={ACTION_COPY[action]?.placeholder}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600"
                />
              </div>
              {action === 'legal' && (
                <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                  <InformationCircleIcon className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>This records a request for assessment. The Legal Officer makes the assessment, and no legal conclusion is created here.</span>
                </p>
              )}
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setActionTarget(null)} className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Close</button>
                <button type="submit" disabled={!!busy || (action === 'legal' && !note.trim())}
                  className={`px-4 py-2 text-xs font-medium disabled:opacity-50 text-slate-900 dark:text-white rounded-xl transition-colors ${ACTION_COPY[action]?.tone}`}>
                  {busy ? 'Saving…' : ACTION_COPY[action]?.confirm}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {caseForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="esc-case-title">
          <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={() => setCaseForm(null)} />
          <div className="relative w-full max-w-md detectra-card bg-white/95 dark:bg-slate-900/95 p-6">
            <p id="esc-case-title" className="text-sm font-semibold text-slate-800 dark:text-slate-200">Open investigation case</p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-4">
              Event {shortId(caseForm.sourceEventId)} · recorded under your identity in the audit trail.
            </p>
            <form onSubmit={submitCase} className="space-y-3">
              <div>
                <label htmlFor="esc-case-name" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Case title</label>
                <input
                  id="esc-case-name"
                  value={caseFormFields.title}
                  onChange={(e) => setCaseFormFields((f) => ({ ...f, title: e.target.value }))}
                  minLength={5}
                  maxLength={200}
                  required
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label htmlFor="esc-case-desc" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">What needs investigating</label>
                <textarea
                  id="esc-case-desc"
                  value={caseFormFields.description}
                  onChange={(e) => setCaseFormFields((f) => ({ ...f, description: e.target.value }))}
                  maxLength={4000}
                  rows={3}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 placeholder-slate-600"
                />
              </div>
              <div>
                <label htmlFor="esc-case-priority" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Priority</label>
                <select
                  id="esc-case-priority"
                  value={caseFormFields.priority}
                  onChange={(e) => setCaseFormFields((f) => ({ ...f, priority: e.target.value }))}
                  className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500"
                >
                  {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => <option key={p} value={p}>{URGENCY_META[p]}</option>)}
                </select>
              </div>
              <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
                <InformationCircleIcon className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>The case will reference this safety event and escalation. The woman's name, number and location are not copied into the case record.</span>
              </p>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setCaseForm(null)} className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Close</button>
                <button type="submit" disabled={!!busy || caseFormFields.title.trim().length < 5}
                  className="px-4 py-2 text-xs font-medium disabled:opacity-50 text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-colors">
                  {busy ? 'Creating…' : 'Create case'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </WomenSafetyPageShell>
  );
}

function cut(s, n) { return s && s.length > n ? s.slice(0, n) + '…' : s || ''; }
function shortId(id) { return id ? (typeof id === 'string' ? id.slice(0, 8) : String(id._id || id).slice(0, 8)) : '—'; }