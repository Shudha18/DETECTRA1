import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import seniorReviewService from '../../services/seniorReview.service';
import { formatDateTime, personName } from '../../utils/caseOptions';

const inputClass =
  'detectra-input w-full rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const btnPrimary =
  'detectra-btn-primary px-4 py-2 text-sm rounded-md text-white disabled:opacity-60 disabled:cursor-not-allowed';
const btnSecondary =
  'px-4 py-2 text-sm border border-slate-600 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed';
const CASE_GLASS = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900/70 backdrop-blur-sm';

const ROUND_META = {
  PENDING: { label: 'Awaiting Review', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  APPROVED: { label: 'Approved', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  SENT_BACK: { label: 'Sent Back for Correction', cls: 'border-orange-500/30 bg-orange-500/10 text-orange-300' },
  REJECTED: { label: 'Rejected', cls: 'border-red-500/30 bg-red-500/10 text-red-300' },
};

function RoundPill({ status }) {
  const meta = ROUND_META[status] || { label: status, cls: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${meta.cls}`}>{meta.label}</span>;
}

function RoundCard({ round }) {
  const submittedBy = round.submittedBy;
  const reviewer = round.reviewer;
  return (
    <div className={`${CASE_GLASS} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Round {round.round}</p>
          <RoundPill status={round.status} />
          <span className="text-[11px] text-slate-500">Report version {round.reportVersion || 1}</span>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Submitted by {personName(submittedBy)} · {formatDateTime(round.submittedAt)}
          </p>
          {round.reviewer && round.reviewedAt && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Decided by {personName(reviewer)} · {formatDateTime(round.reviewedAt)}
            </p>
          )}
        </div>
      </div>
      {round.comment && (
        <p className="mt-3 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{round.comment}</p>
      )}
      {round.status === 'PENDING' && (
        <p className="mt-3 text-[11px] text-slate-500">
          This round is open. Once decided, rounds are immutable and preserved for audit.
        </p>
      )}
    </div>
  );
}

export default function SeniorReviewPanel({ caseId }) {
  const { hasPermission } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [approveComment, setApproveComment] = useState('');
  const [backComment, setBackComment] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const canView = hasPermission('senior.review.view');

  const fetchContext = useCallback(async () => {
    try {
      const resp = await seniorReviewService.getContext(caseId);
      setCtx(resp.data.data || resp.data);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load senior review');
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
        <LoadingSpinner message="Loading senior review data..." />
      </div>
    );
  }

  if (!canView) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>You do not have access to senior review data.</div>;
  }

  if (!ctx) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>Case not found or you do not have access.</div>;
  }

  const report = ctx.investigationReport || {};
  const pendingRound = ctx.latestRound && ctx.latestRound.status === 'PENDING' ? ctx.latestRound : null;
  const awaitingDecision = ctx.status === 'PENDING_REVIEW' && pendingRound && ctx.canDecide;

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

  const approve = () => {
    const comment = approveComment.trim();
    if (comment && comment.length > 3000) {
      toast.error('Comment must be at most 3000 characters.');
      return;
    }
    if (!window.confirm('Supervisory approval of this investigation package — this is supervisory approval, not a final legal or guilt determination. Continue?')) {
      return;
    }
    finish(() => seniorReviewService.approve(caseId, { comment: comment || null }), 'Investigation approved');
  };

  const sendBack = () => {
    const comment = backComment.trim();
    if (comment.length < 10) {
      toast.error('A meaningful comment (10-3000 characters) is required when sending an investigation back for correction.');
      return;
    }
    finish(() => seniorReviewService.sendBack(caseId, { comment }), 'Investigation sent back for correction');
  };

  const reject = () => {
    const reason = rejectReason.trim();
    if (reason.length < 10) {
      toast.error('A meaningful reason (10-3000 characters) is required when rejecting a review.');
      return;
    }
    finish(() => seniorReviewService.reject(caseId, { reason }), 'Investigation submission rejected');
  };

  return (
    <div className="space-y-5">
      <div className={`${CASE_GLASS} p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Senior Officer Review</h3>
        <p className="text-xs text-slate-500 mt-1">
          A Senior Officer reviews the investigation package once it is submitted for review (PENDING_REVIEW).
          Approval is <span className="text-slate-700 dark:text-slate-300">supervisory approval of the investigation package</span> — it is
          not a final legal or guilt determination. Sending a case back returns it to the investigator for correction; a
          rejection declines the current submission. Every decision is recorded on an immutable round and audited.
        </p>
      </div>

      {report.summary && (
        <div className={`${CASE_GLASS} p-5`}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-sm font-semibold text-cyan-300">Investigation Submission</p>
            <span className="text-[11px] text-slate-500">
              Version {report.version || 1} · Submitted by {personName(report.submittedBy)} · {formatDateTime(report.submittedAt)}
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{report.summary}</p>
        </div>
      )}

      {awaitingDecision && (
        <div className={`${CASE_GLASS} p-5 space-y-5`}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h4 className="text-sm font-semibold text-amber-300">Awaiting Your Decision — Round {pendingRound.round}</h4>
            <span className="text-[11px] text-slate-500">Report version {pendingRound.reportVersion || 1}</span>
          </div>

          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4">
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Approval Comment (optional)</label>
            <textarea
              rows={2}
              className={inputClass}
              placeholder="Optional note recorded against the approval..."
              value={approveComment}
              onChange={(e) => setApproveComment(e.target.value)}
            />
            <div className="flex justify-end mt-2">
              <button className={btnPrimary} onClick={approve} disabled={busy}>
                {busy ? 'Working...' : 'Approve Investigation'}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-orange-500/25 bg-orange-500/5 p-4">
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Send Back for Correction — comment (required, 10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="What must the investigator correct before resubmission?"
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
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reject Submission — reason (required, 10-3000 characters)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="Why is this submission declined?"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
            <div className="flex justify-end mt-2">
              <button
                className="px-4 py-2 text-sm border border-red-500/60 text-red-300 rounded-md hover:bg-red-500/10 disabled:opacity-60 disabled:cursor-not-allowed"
                onClick={reject}
                disabled={busy}
              >
                {busy ? 'Working...' : 'Reject Submission'}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Separation of duties is enforced server-side: you cannot review an investigation you submitted or a case you
            created. Approval never closes or archives the case.
          </p>
        </div>
      )}

      {ctx.status === 'PENDING_REVIEW' && !awaitingDecision && (
        <div className={`${CASE_GLASS} p-5`}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This case is awaiting Senior Officer review, but your role cannot decide it (separation of duties or role
            permissions). A Senior or Super Officer with review authority must act on it.
          </p>
        </div>
      )}

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Review History ({ctx.seniorReviews?.length || 0})</h4>
        {(ctx.seniorReviews || []).length === 0 && (
          <div className={`${CASE_GLASS} text-center py-8 text-slate-600 dark:text-slate-400`}>No senior review rounds recorded for this case.</div>
        )}
        {(ctx.seniorReviews || []).map((r) => (
          <RoundCard key={`${r.round}-${r.submittedAt}`} round={r} />
        ))}
      </div>
    </div>
  );
}