import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import courtReviewService from '../../services/courtReview.service';
import userService from '../../services/user.service';
import { formatDateTime, personName } from '../../utils/caseOptions';

const inputClass =
  'detectra-input w-full rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const btnPrimary =
  'detectra-btn-primary px-4 py-2 text-sm rounded-md text-white disabled:opacity-60 disabled:cursor-not-allowed';
const CASE_GLASS = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900/70 backdrop-blur-sm';

const ROUND_META = {
  REQUESTED: { label: 'Awaiting Assignment', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  ASSIGNED: { label: 'Assigned', cls: 'border-blue-500/30 bg-blue-500/10 text-blue-300' },
  ACCESSED: { label: 'Accessed', cls: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300' },
  RESPONSE_RECORDED: { label: 'Response Recorded', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-300' },
  COMPLETED: { label: 'Completed', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
};

function RoundPill({ status }) {
  const meta = ROUND_META[status] || { label: status, cls: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${meta.cls}`}>{meta.label}</span>;
}

function ReviewResultPill({ label, status }) {
  const meta = ROUND_META[status] || { label: status || 'Not requested', cls: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' };
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700/60 bg-white/70 dark:bg-slate-900/50 px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-300">
      {label}:
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.cls}`}>{meta.label}</span>
    </span>
  );
}

function RoundCard({ round }) {
  return (
    <div className={`${CASE_GLASS} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Round {round.round}</p>
          <RoundPill status={round.status} />
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Requested by {personName(round.requester)} · {formatDateTime(round.requestedAt)}
          </p>
          {round.assignedAt && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Assigned to {personName(round.assignedTo)} · {formatDateTime(round.assignedAt)}
            </p>
          )}
          {round.accessedAt && (
            <p className="text-xs text-slate-600 dark:text-slate-400">Accessed · {formatDateTime(round.accessedAt)}</p>
          )}
          {(round.respondedAt || round.completedAt) && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Responded {round.respondedAt ? `· ${formatDateTime(round.respondedAt)}` : ''}
              {round.completedAt ? ` · Completed ${formatDateTime(round.completedAt)}` : ''}
            </p>
          )}
        </div>
      </div>
      {round.requestReason && (
        <p className="mt-3 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
          <span className="text-slate-500">Review reason: </span>{round.requestReason}
        </p>
      )}
      {round.response && (
        <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
          <span className="text-slate-500">Court-side response: </span>{round.response}
        </p>
      )}
      {round.accessedAt && !round.response && round.status !== 'COMPLETED' && (
        <p className="mt-3 text-[11px] text-slate-500">
          Assignment is active — the scoped court user holds controlled read access until the round completes.
        </p>
      )}
    </div>
  );
}

export default function CourtReviewPanel({ caseId }) {
  const { hasPermission } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [requestReason, setRequestReason] = useState('');
  const [assignTo, setAssignTo] = useState('');
  const [courtUsers, setCourtUsers] = useState([]);
  const [response, setResponse] = useState('');

  const canView = hasPermission('court.review.view');

  const fetchContext = useCallback(async () => {
    try {
      const resp = await courtReviewService.getContext(caseId);
      setCtx(resp.data.data || resp.data);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load court review');
    }
  }, [caseId]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await fetchContext();
      setLoading(false);
    };
    load();
  }, [fetchContext]);

  useEffect(() => {
    const loadCourtUsers = async () => {
      try {
        const resp = await userService.getAssignable();
        const users = Array.isArray(resp.data.data.users) ? resp.data.data.users : [];
        setCourtUsers(users.filter((u) => u.role === 'COURT_USER'));
      } catch {
        setCourtUsers([]);
      }
    };
    if (canView) loadCourtUsers();
  }, [canView]);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner message="Loading court review data..." />
      </div>
    );
  }

  if (!canView) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>You do not have access to court review data.</div>;
  }

  if (!ctx) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>Case not found or you do not have access.</div>;
  }

  const ps = ctx.packageSummary || {};
  const forensicItems = ps.forensic?.items || [];
  const latestRound = ctx.latestRound || null;
  const activeRound = latestRound && latestRound.status !== 'COMPLETED' ? latestRound : null;
  const showRequestForm = Boolean(ctx.canRequest) && !activeRound;
  const showAssignForm = Boolean(ctx.canAssign) && latestRound && latestRound.status === 'REQUESTED';
  const showRespondForm = Boolean(ctx.canRespond) && latestRound && latestRound.status === 'ACCESSED';
  const showCompleteForm = Boolean(ctx.canRespond) && latestRound && latestRound.status === 'RESPONSE_RECORDED';

  const finish = async (actionPromise, successMessage) => {
    setBusy(true);
    try {
      await actionPromise();
      toast.success(successMessage);
      setRequestReason('');
      setAssignTo('');
      setResponse('');
      await fetchContext();
    } catch (error) {
      toast.error(error?.response?.data?.message || successMessage + ' failed');
    } finally {
      setBusy(false);
    }
  };

  const requestReview = () => {
    const reason = requestReason.trim();
    if (reason.length < 10) {
      toast.error('A meaningful reason (10-3000 characters) is required when requesting court review.');
      return;
    }
    if (!window.confirm('Explicitly request a conditional court-side review for this case with the reason above? Court review is never triggered automatically.')) {
      return;
    }
    finish(() => courtReviewService.request(caseId, { reason }), 'Court-side review requested');
  };

  const assignReview = () => {
    if (!assignTo) {
      toast.error('Select a COURT_USER to assign the court review to.');
      return;
    }
    finish(() => courtReviewService.assign(caseId, { assignedTo: assignTo }), 'Court-side review assigned');
  };

  const respondReview = () => {
    const text = response.trim();
    if (text.length < 10) {
      toast.error('A meaningful response (10-3000 characters) is required when recording a court review response.');
      return;
    }
    if (!window.confirm('Record this court-side response on the reviewed package? This is a court-side response record only — it does not close or archive the case and is not a guilt or verdict determination.')) {
      return;
    }
    finish(() => courtReviewService.respond(caseId, { response: text }), 'Court-side response recorded');
  };

  const completeReview = () => {
    if (!window.confirm('Complete this court-side review round? Completion revokes the assigned court user\'s access and NEVER closes or archives the case — it is not a court order, verdict, or guilt determination.')) {
      return;
    }
    finish(() => courtReviewService.complete(caseId), 'Court-side review completed');
  };

  return (
    <div className="space-y-5">
      <div className={`${CASE_GLASS} p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Conditional Court Review (Controlled Court-Side Access)</h3>
        <p className="text-xs text-slate-500 mt-1">
          Court review is <span className="text-slate-700 dark:text-slate-300">conditional</span> — it is not mandatory for every case.
          A round exists only when an authorized officer (Legal, Super, Senior, or an authorized Investigation Officer)
          explicitly requests it for an actual court-related requirement (court referral, filing, legal process, or
          authorized court review of the package). It is never triggered automatically by sensitivity, document type,
          or AI signals. <span className="text-orange-300">COURT_USER is a controlled court-side access/review role and is
          not a replacement for the Legal Officer, Senior Officer, Super Officer, or SUPER_ADMIN.</span> The court side
          records a response and completes the round; it never closes or archives the case.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-600 dark:text-slate-400">Court review required:</span>
          {ctx.courtReviewRequired ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              Yes · requested by {personName(ctx.courtReviewRequestedBy)}
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300">
              No
            </span>
          )}
          {ctx.courtReviewReason && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 w-full mt-1">
              <span className="text-slate-500">Reason: </span>
              <span className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{ctx.courtReviewReason}</span>
            </p>
          )}
        </div>
        {(ctx.seniorReview || ctx.legalReview || ctx.superReview) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {ctx.seniorReview && <ReviewResultPill label="Senior review" status={ctx.seniorReview.status} />}
            {ctx.legalReview && <ReviewResultPill label="Legal review" status={ctx.legalReview.status} />}
            {ctx.superReview && <ReviewResultPill label="Super review" status={ctx.superReview.status} />}
          </div>
        )}
      </div>

      {showRequestForm && (
        <div className={`${CASE_GLASS} p-5 space-y-4`}>
          <h4 className="text-sm font-semibold text-orange-300">Request Court-Side Review</h4>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reason — required (10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="Which court-related requirement (referral, filing, legal process, authorized court review) applies to this case?"
              value={requestReason}
              onChange={(e) => setRequestReason(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-[11px] text-slate-500">
              Only officers with court review request permission (Investigation / Senior / Legal / Super Officer) can
              flag a case for court review. This does not auto-route work — a COURT_USER acts on it once assigned.
            </p>
            <button className={btnPrimary} onClick={requestReview} disabled={busy}>
              {busy ? 'Working...' : 'Request Court-Side Review'}
            </button>
          </div>
        </div>
      )}

      {showAssignForm && (
        <div className={`${CASE_GLASS} p-5 space-y-3`}>
          <h4 className="text-sm font-semibold text-orange-300">Assign Court-Side Review — Round {latestRound.round}</h4>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Court User assignee</label>
            <div className="flex gap-2">
              <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className={inputClass}>
                <option value="">Select a COURT_USER...</option>
                {courtUsers.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </select>
              <button className={btnPrimary} onClick={assignReview} disabled={busy}>
                {busy ? 'Working...' : 'Assign'}
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Assignment is the control gate: it scopes the assigned COURT_USER&apos;s case access to this active round.
            Completing the round later revokes that access.
          </p>
        </div>
      )}

      {activeRound && !showAssignForm && !showRequestForm && (
        <div className={`${CASE_GLASS} p-5`}>
          {ctx.canRespond
            ? <p className="text-sm text-slate-700 dark:text-slate-300">You are the assigned court reviewer on round {activeRound.round}. Review the sealed package below and record your court-side response, then complete the review.</p>
            : <p className="text-sm text-slate-600 dark:text-slate-400">
                This case has an active court review round (round {activeRound.round}), but your role cannot record its
                response. Only the assigned COURT_USER (or SUPER_ADMIN acting for any role) records the response and
                completes the round. Senior review, legal review, and higher-command review decisions are read-only here.
              </p>}
        </div>
      )}

      {showRespondForm && (
        <div className={`${CASE_GLASS} p-5 space-y-3`}>
          <h4 className="text-sm font-semibold text-cyan-300">Record Court-Side Response — Round {latestRound.round}</h4>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Response — required (10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="Record the court-side review response on the sealed package..."
              value={response}
              onChange={(e) => setResponse(e.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <button className={btnPrimary} onClick={respondReview} disabled={busy}>
              {busy ? 'Working...' : 'Record Response'}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Recording a response never modifies documents, evidence, hashes, or the chain of custody, and never closes or
            archives the case.
          </p>
        </div>
      )}

      {showCompleteForm && (
        <div className={`${CASE_GLASS} p-5 space-y-3`}>
          <h4 className="text-sm font-semibold text-emerald-300">Complete Court-Side Review — Round {latestRound.round}</h4>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Completing the round records that the court-side review concluded and revokes the assigned court user&apos;s
            access to the case. It never closes or archives the case and is not a guilt or verdict determination.
          </p>
          <div className="flex justify-end">
            <button className={btnPrimary} onClick={completeReview} disabled={busy}>
              {busy ? 'Working...' : 'Complete Court Review'}
            </button>
          </div>
        </div>
      )}

      <div className={`${CASE_GLASS} p-5`}>
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Case Package (Court-Side View)</h4>
        <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
            <p className="text-base font-bold text-slate-900 dark:text-slate-100">{ps.documentCount ?? '—'}</p>
            <p className="text-[10px] text-slate-500">Documents in case</p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
            <p className="text-base font-bold text-slate-900 dark:text-slate-100">{ps.evidenceCount ?? '—'}</p>
            <p className="text-[10px] text-slate-500">Evidence items</p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
            <p className="text-base font-bold text-slate-900 dark:text-slate-100">{ps.forensic?.totalRequests ?? '—'}</p>
            <p className="text-[10px] text-slate-500">Forensic requests</p>
          </div>
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2" title="AI signals are advisory only">
            <p className="text-base font-bold text-amber-300">{ps.aiAdvisory?.highRiskDocuments ?? '—'}</p>
            <p className="text-[10px] text-slate-500">AI high-risk docs (advisory)</p>
          </div>
        </div>
        {ctx.investigationReport && (
          <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
            <span className="text-slate-500">Investigation report summary: </span>
            <span className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{ctx.investigationReport.summary}</span>
          </p>
        )}
        <p className="mt-3 text-[11px] text-slate-500">
          Read-only sealed package surfaced to the court side. AI signals are advisory only — they never produce a court
          finding and never auto-route a court review. No document or evidence record is modified here.
        </p>
        {forensicItems.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                  <th className="pb-2 pr-3">Forensic Request</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2 pr-3">Conclusion</th>
                  <th className="pb-2">Completed</th>
                </tr>
              </thead>
              <tbody>
                {forensicItems.map((f) => (
                  <tr key={f._id || f.requestNumber} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-orange-300">{f.requestNumber}</td>
                    <td className="py-2.5 pr-3">{f.status}</td>
                    <td className="py-2.5 pr-3 text-[11px] text-slate-600 dark:text-slate-400">{f.conclusion || f.findings || '—'}</td>
                    <td className="py-2.5">{formatDateTime(f.completedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Review History ({ctx.courtReviews?.length || 0})</h4>
        {(ctx.courtReviews || []).length === 0 && (
          <div className={`${CASE_GLASS} text-center py-8 text-slate-600 dark:text-slate-400`}>
            No court review rounds recorded for this case. Court review is only opened after an explicit authorized request.
          </div>
        )}
        {(ctx.courtReviews || []).map((r) => (
          <RoundCard key={`${r.round}-${r._id || r.requestedAt}`} round={r} />
        ))}
      </div>
    </div>
  );
}