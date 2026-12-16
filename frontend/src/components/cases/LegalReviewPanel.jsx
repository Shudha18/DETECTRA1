import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import legalReviewService from '../../services/legalReview.service';
import courtReviewService from '../../services/courtReview.service';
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

function RoundCard({ round }) {
  const requester = round.requester;
  const reviewer = round.reviewer;
  return (
    <div className={`${CASE_GLASS} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Round {round.round}</p>
          <RoundPill status={round.status} />
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Requested by {personName(requester)} · {formatDateTime(round.requestedAt)}
          </p>
          {round.reviewer && round.reviewedAt && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Decided by {personName(reviewer)} · {formatDateTime(round.reviewedAt)}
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

export default function LegalReviewPanel({ caseId }) {
  const { hasPermission } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [approveComment, setApproveComment] = useState('');
  const [backComment, setBackComment] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [requestReason, setRequestReason] = useState('');
  const [courtCtx, setCourtCtx] = useState(null);

  const canView = hasPermission('legal.review.view');

  const fetchContext = useCallback(async () => {
    try {
      const resp = await legalReviewService.getContext(caseId);
      setCtx(resp.data.data || resp.data);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load legal review');
    }
  }, [caseId]);

  const fetchCourtContext = useCallback(async () => {
    try {
      const resp = await courtReviewService.getContext(caseId);
      setCourtCtx(resp.data.data || resp.data);
    } catch {
      setCourtCtx(null);
    }
  }, [caseId]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await Promise.all([fetchContext(), fetchCourtContext()]);
      setLoading(false);
    };
    load();
  }, [fetchContext, fetchCourtContext]);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner message="Loading legal review data..." />
      </div>
    );
  }

  if (!canView) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>You do not have access to legal review data.</div>;
  }

  if (!ctx) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>Case not found or you do not have access.</div>;
  }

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
      toast.error('A meaningful reason (10-3000 characters) is required when requesting legal review.');
      return;
    }
    if (!window.confirm('Explicitly request conditional legal review for this case with the reason above? This is an audited action and legal review is never triggered automatically.')) {
      return;
    }
    finish(() => legalReviewService.request(caseId, { reason }), 'Legal review requested');
  };

  const approve = () => {
    const comment = approveComment.trim();
    if (comment && comment.length > 3000) {
      toast.error('Comment must be at most 3000 characters.');
      return;
    }
    if (!window.confirm('Approve this package legally? This is an evaluation of the package only — it never closes or archives the case and is not a guilt finding.')) {
      return;
    }
    finish(() => legalReviewService.approve(caseId, { comment: comment || null }), 'Legal approval granted');
  };

  const sendBack = () => {
    const comment = backComment.trim();
    if (comment.length < 10) {
      toast.error('A meaningful comment (10-3000 characters) is required when sending a package back for correction.');
      return;
    }
    finish(() => legalReviewService.sendBack(caseId, { comment }), 'Package sent back for correction');
  };

  const reject = () => {
    const reason = rejectReason.trim();
    if (reason.length < 10) {
      toast.error('A meaningful reason (10-3000 characters) is required when rejecting a legal review.');
      return;
    }
    finish(() => legalReviewService.reject(caseId, { reason }), 'Legal package rejected');
  };

  return (
    <div className="space-y-5">
      <div className={`${CASE_GLASS} p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Conditional Legal Review</h3>
        <p className="text-xs text-slate-500 mt-1">
          Legal review is <span className="text-slate-700 dark:text-slate-300">conditional</span> — it happens only after an officer explicitly
          requests it with a reason. It is never triggered automatically by sensitivity, document type, or AI signals.
          A Legal Officer can approve a requested package (an evaluation of the package — never closing or archiving the
          case), send it back for correction, or reject it. Every round is immutable and every action audited.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-600 dark:text-slate-400">Requested:</span>
          {ctx.legalReviewRequired ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              Yes · {personName(ctx.legalReviewRequestedBy)}
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300">
              No
            </span>
          )}
          {ctx.legalReviewReason && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 w-full mt-1">
              <span className="text-slate-500">Reason: </span>
              <span className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{ctx.legalReviewReason}</span>
            </p>
          )}
        </div>
        {(courtCtx || null) && (
          <div className="mt-3 rounded-lg border border-violet-500/25 bg-violet-500/5 p-3">
            <p className="text-[11px] font-semibold text-violet-300 uppercase tracking-wide">Legal → Court handoff</p>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
              <span className="text-slate-600 dark:text-slate-400">Conditional court-side review:</span>
              {courtCtx.courtReviewRequired ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                  Requested · {personName(courtCtx.courtReviewRequestedBy)}
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300">
                  Not requested
                </span>
              )}
              {courtCtx.latestRound && (() => {
                const meta = {
                  REQUESTED: { label: 'Awaiting Assignment', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
                  ASSIGNED: { label: 'Assigned', cls: 'border-blue-500/30 bg-blue-500/10 text-blue-300' },
                  ACCESSED: { label: 'Accessed', cls: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300' },
                  RESPONSE_RECORDED: { label: 'Response Recorded', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-300' },
                  COMPLETED: { label: 'Completed', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
                }[courtCtx.latestRound.status] || { label: courtCtx.latestRound.status, cls: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' };
                return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${meta.cls}`}>Round {courtCtx.latestRound.round}: {meta.label}</span>;
              })()}
            </div>
            {courtCtx.courtReviewReason && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1.5 whitespace-pre-wrap">
                <span className="text-slate-500">Reason: </span>{courtCtx.courtReviewReason}
              </p>
            )}
            <p className="text-[10px] text-slate-500 mt-1.5">
              If an actual court referral, filing, or authorized legal process applies, request/enable court review from
              the Court Review tab. A completion never closes or archives the case and is not a verdict.
            </p>
          </div>
        )}
      </div>

      {showRequestForm && (
        <div className={`${CASE_GLASS} p-5 space-y-4`}>
          <h4 className="text-sm font-semibold text-amber-300">Request Conditional Legal Review</h4>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reason — required (10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="Why does this case need legal review?"
              value={requestReason}
              onChange={(e) => setRequestReason(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-[11px] text-slate-500">
              Only officers with legal review request permission can flag this case. This does not auto-route work — a
              Legal Officer acts on it from the queue.
            </p>
            <button className={btnPrimary} onClick={requestReview} disabled={busy}>
              {busy ? 'Working...' : 'Request Legal Review'}
            </button>
          </div>
        </div>
      )}

      {awaitingDecision && (
        <div className={`${CASE_GLASS} p-5 space-y-5`}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h4 className="text-sm font-semibold text-amber-300">Awaiting Your Decision — Round {pendingRound.round}</h4>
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
                {busy ? 'Working...' : 'Approve Legally'}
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
            Separation of duties is enforced server-side: the officer who requested this review cannot decide it, and
            approval never closes or archives the case.
          </p>
        </div>
      )}

      {pendingRound && !awaitingDecision && (
        <div className={`${CASE_GLASS} p-5`}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This case has a pending legal review round, but your role cannot decide it (separation of duties or role
            permissions). A Legal Officer with review authority must act on it.
          </p>
        </div>
      )}

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Review History ({ctx.legalReviews?.length || 0})</h4>
        {(ctx.legalReviews || []).length === 0 && (
          <div className={`${CASE_GLASS} text-center py-8 text-slate-600 dark:text-slate-400`}>
            No legal review rounds recorded for this case. Legal review is only opened after an explicit request.
          </div>
        )}
        {(ctx.legalReviews || []).map((r) => (
          <RoundCard key={`${r.round}-${r._id || r.requestedAt}`} round={r} />
        ))}
      </div>
    </div>
  );
}