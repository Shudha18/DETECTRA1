import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import superReviewService from '../../services/superReview.service';
import { formatDateTime, personName } from '../../utils/caseOptions';

const inputClass =
  'detectra-input w-full rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const btnPrimary =
  'detectra-btn-primary px-4 py-2 text-sm rounded-md text-white disabled:opacity-60 disabled:cursor-not-allowed';
const btnSecondary =
  'px-4 py-2 text-sm border border-slate-600 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed';
const CASE_GLASS = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900/70 backdrop-blur-sm';

const ROUND_META = {
  PENDING: { label: 'Awaiting Decision', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  APPROVED: { label: 'Approved', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  SENT_BACK: { label: 'Sent Back for Correction', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-300' },
  REJECTED: { label: 'Rejected', cls: 'border-red-500/30 bg-red-500/10 text-red-300' },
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
          {round.reviewer && round.reviewedAt && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Decided by {personName(round.reviewer)} · {formatDateTime(round.reviewedAt)}
            </p>
          )}
        </div>
      </div>
      {round.requestReason && (
        <p className="mt-3 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
          <span className="text-slate-500">Request reason: </span>{round.requestReason}
        </p>
      )}
      {round.comment && (
        <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
          <span className="text-slate-500">Decision note: </span>{round.comment}
        </p>
      )}
      {round.status === 'PENDING' && (
        <p className="mt-3 text-[11px] text-slate-500">
          This round is open. Once decided, rounds are immutable and preserved for audit.
        </p>
      )}
    </div>
  );
}

export default function SuperReviewPanel({ caseId }) {
  const { hasPermission } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [approveComment, setApproveComment] = useState('');
  const [backComment, setBackComment] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [requestReason, setRequestReason] = useState('');

  const canView = hasPermission('super.review.view');

  const fetchContext = useCallback(async () => {
    try {
      const resp = await superReviewService.getContext(caseId);
      setCtx(resp.data.data || resp.data);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load super officer review');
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

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner message="Loading higher-command review data..." />
      </div>
    );
  }

  if (!canView) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>You do not have access to super officer review data.</div>;
  }

  if (!ctx) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>Case not found or you do not have access.</div>;
  }

  const ps = ctx.packageSummary || {};
  const forensicItems = ps.forensic?.items || [];
  const pendingRound = ctx.latestRound && ctx.latestRound.status === 'PENDING' ? ctx.latestRound : null;
  const awaitingDecision = Boolean(pendingRound) && Boolean(ctx.canDecide);
  const showRequestForm = Boolean(ctx.canRequest) && !pendingRound;

  const finish = async (actionPromise, successMessage) => {
    setBusy(true);
    try {
      await actionPromise();
      toast.success(successMessage);
      setApproveComment('');
      setBackComment('');
      setRejectReason('');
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
      toast.error('A meaningful reason (10-3000 characters) is required when requesting super officer review.');
      return;
    }
    if (!window.confirm('Explicitly request higher-command (super officer) review for this case with the reason above? This is an audited action and super review is never triggered automatically.')) {
      return;
    }
    finish(() => superReviewService.request(caseId, { reason }), 'Higher-command review requested');
  };

  const approve = () => {
    const comment = approveComment.trim();
    if (comment && comment.length > 3000) {
      toast.error('Comment must be at most 3000 characters.');
      return;
    }
    if (!window.confirm('Approve this package at higher-command level? This is supervisory/command approval of the package only — it never closes or archives the case, and is not a legal or guilt determination.')) {
      return;
    }
    finish(() => superReviewService.approve(caseId, { comment: comment || null }), 'Higher-command approval granted');
  };

  const sendBack = () => {
    const comment = backComment.trim();
    if (comment.length < 10) {
      toast.error('A meaningful comment (10-3000 characters) is required when sending a package back for correction.');
      return;
    }
    finish(() => superReviewService.sendBack(caseId, { comment }), 'Package sent back for correction');
  };

  const reject = () => {
    const reason = rejectReason.trim();
    if (reason.length < 10) {
      toast.error('A meaningful reason (10-3000 characters) is required when rejecting a super officer review.');
      return;
    }
    finish(() => superReviewService.reject(caseId, { reason }), 'Higher-command package rejected');
  };

  return (
    <div className="space-y-5">
      <div className={`${CASE_GLASS} p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Conditional Super Officer (Higher-Command) Review</h3>
        <p className="text-xs text-slate-500 mt-1">
          Super Officer review is <span className="text-slate-700 dark:text-slate-300">conditional</span> — it is not mandatory for every case.
          It runs only when higher-command oversight is explicitly required by a documented business rule (Senior review
          escalation, case complexity, case type, a policy threshold, or a higher-command request). It is never triggered
          automatically by sensitivity, document type, or AI signals. A Super Officer can approve the package (a
          supervisory/command approval — never closing or archiving the case, never a legal or guilt determination),
          send it back for correction, or reject it. Every round is immutable and every action audited.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-600 dark:text-slate-400">Higher-command review required:</span>
          {ctx.superOfficerReviewRequired ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              Yes · {personName(ctx.superOfficerReviewRequestedBy)}
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300">
              No
            </span>
          )}
          {ctx.superOfficerReviewReason && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 w-full mt-1">
              <span className="text-slate-500">Reason: </span>
              <span className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{ctx.superOfficerReviewReason}</span>
            </p>
          )}
        </div>
        {(ctx.seniorReview || ctx.legalReview) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {ctx.seniorReview && <ReviewResultPill label="Senior review" status={ctx.seniorReview.status} />}
            {ctx.legalReview && ctx.legalReview.legalReviewRequired && <ReviewResultPill label="Legal review" status={ctx.legalReview.status} />}
          </div>
        )}
      </div>

      {showRequestForm && (
        <div className={`${CASE_GLASS} p-5 space-y-4`}>
          <h4 className="text-sm font-semibold text-purple-300">Request Higher-Command Review</h4>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reason — required (10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="Which documented rule requires higher-command oversight of this case?"
              value={requestReason}
              onChange={(e) => setRequestReason(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-[11px] text-slate-500">
              Only officers with super review request permission (Senior or Super Officer) can flag this case. This does
              not auto-route work — a Super Officer acts on it from the queue.
            </p>
            <button className={btnPrimary} onClick={requestReview} disabled={busy}>
              {busy ? 'Working...' : 'Request Higher-Command Review'}
            </button>
          </div>
        </div>
      )}

      {awaitingDecision && (
        <div className={`${CASE_GLASS} p-5 space-y-5`}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h4 className="text-sm font-semibold text-purple-300">Awaiting Your Decision — Round {pendingRound.round}</h4>
          </div>

          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4">
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Approval Note (optional)</label>
            <textarea
              rows={2}
              className={inputClass}
              placeholder="Optional note recorded against the approval..."
              value={approveComment}
              onChange={(e) => setApproveComment(e.target.value)}
            />
            <div className="flex justify-end mt-2">
              <button className={btnPrimary} onClick={approve} disabled={busy}>
                {busy ? 'Working...' : 'Approve at Higher-Command'}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-violet-500/25 bg-violet-500/5 p-4">
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Send Back for Correction — comment (required, 10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="What must be corrected before resubmission?"
              value={backComment}
              onChange={(e) => setBackComment(e.target.value)}
            />
            <div className="flex justify-end mt-2">
              <button className={btnSecondary} onClick={sendBack} disabled={busy}>
                {busy ? 'Working...' : 'Send Back for Correction'}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-red-500/25 bg-red-500/5 p-4">
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reject Package — reason (required, 10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="Why is this package declined?"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
            <div className="flex justify-end mt-2">
              <button
                className="px-4 py-2 text-sm border border-red-500/60 text-red-300 rounded-md hover:bg-red-500/10 disabled:opacity-60 disabled:cursor-not-allowed"
                onClick={reject}
                disabled={busy}
              >
                {busy ? 'Working...' : 'Reject Package'}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Separation of duties is enforced server-side: the officer who requested this review cannot decide it (except
            SUPER_ADMIN). Approval never closes or archives the case.
          </p>
        </div>
      )}

      {pendingRound && !awaitingDecision && (
        <div className={`${CASE_GLASS} p-5`}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This case has a pending higher-command review round, but your role cannot decide it (separation of duties or
            role permissions). A Super Officer with review authority must act on it.
          </p>
        </div>
      )}

      <div className={`${CASE_GLASS} p-5`}>
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Package Summary</h4>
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
        <p className="mt-3 text-[11px] text-slate-500">
          Read-only package information surfaced to the decision-maker. AI signals are advisory only — they never
          auto-route or approve a super review. No document or evidence record is modified here.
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
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-purple-300">{f.requestNumber}</td>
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
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Review History ({ctx.superReviews?.length || 0})</h4>
        {(ctx.superReviews || []).length === 0 && (
          <div className={`${CASE_GLASS} text-center py-8 text-slate-600 dark:text-slate-400`}>
            No higher-command review rounds recorded for this case. Super review is only opened after an explicit request.
          </div>
        )}
        {(ctx.superReviews || []).map((r) => (
          <RoundCard key={`${r.round}-${r._id || r.requestedAt}`} round={r} />
        ))}
      </div>
    </div>
  );
}