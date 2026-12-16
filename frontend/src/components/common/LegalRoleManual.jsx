import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';
import { latestRound, nextStageAfterApproval, aggregateNextLogin } from '../../utils/caseFlow';

const ROLE_PILL = {
  INVESTIGATION_OFFICER: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  SENIOR_OFFICER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  SUPER_OFFICER: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  FORENSIC_OFFICER: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  LEGAL_OFFICER: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  COURT_USER: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  CLOSING_OFFICER: 'border-slate-500/40 bg-slate-500/10 text-slate-800 dark:text-slate-200',
};

function RolePill({ role, highlight }) {
  const cls = ROLE_PILL[role] || 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300';
  const label = role === 'CLOSING_OFFICER' ? 'Authorized Closing Officer' : ROLE_LABELS[role] || role;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${cls} ${
        highlight ? 'ring-1 ring-amber-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-amber-300">[YOU]</span>}
      {label}
    </span>
  );
}

function Flow({ steps }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      {steps.map((s, i) => (
        <React.Fragment key={`${s}-${i}`}>
          {i > 0 && <span className="text-slate-500" aria-hidden="true">→</span>}
          <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">
            {s}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

function Block({ title, children, tone = 'text-slate-900 dark:text-slate-100' }) {
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5">
      <p className={`text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5 ${tone}`}>{title}</p>
      {children}
    </div>
  );
}

const MAIN_JOB = [
  'Open the Legal Review Queue',
  'Review the escalation reason',
  'Review the investigation report',
  'Review supporting documents',
  'Review supporting evidence and chains of custody',
  'Review relevant workflow / case information',
  'Approve',
  'Send Back',
  'Reject',
];

const MY_ACCESS = [
  { group: 'Cases', items: 'view' },
  { group: 'Documents', items: 'view · download · approve · reject · integrity' },
  { group: 'Workflow', items: 'view · approve · reject · send back' },
  { group: 'Evidence', items: 'view · download · verify integrity · verify chain' },
  { group: 'Legal Review', items: 'view · request · approve · send back · reject' },
  { group: 'Court Referral', items: 'view · request · assign (court-side review)' },
  { group: 'Clearance', items: 'NORMAL + CONFIDENTIAL cases (CLEARANCE 1)' },
];

const MY_LIMITATIONS = [
  'Cannot create, update, assign, close, archive or delete cases or set sensitivity',
  'Cannot upload, version, share or archive documents (review-only document access)',
  'Cannot create, update, seal, unseal, archive or examine evidence',
  'Cannot work forensic examination requests (no forensic permissions)',
  'Cannot decide senior review or higher-command (super) review',
  'Cannot respond to court-side review (court.review.respond is COURT_USER)',
  'Cannot manage users / roles or view the audit log (admin / users.* / audit.view)',
];

export default function LegalRoleManual({ casesItems = [], legalItems = [] }) {
  const pendingItem = (legalItems || [])[0] || null;
  const requester = pendingItem?.legalReviewRequestedBy || null;

  const fullCase = pendingItem && Array.isArray(casesItems)
    ? casesItems.find((c) => String(c._id) === String(pendingItem._id) || String(c._id) === String(pendingItem.caseId))
    : null;

  const afterApproval = fullCase
    ? nextStageAfterApproval(
        {
          ...fullCase,
          legalReviews: [{ status: 'APPROVED', submittedAt: new Date().toISOString() }],
        },
        new Map()
      )
    : null;

  const conditionalFlags = fullCase
    ? [
        fullCase.superOfficerReviewRequired && { role: 'SUPER_OFFICER', status: latestRound(fullCase.superReviews)?.status || 'REQUESTED' },
        fullCase.courtReviewRequired && { role: 'COURT_USER', status: latestRound(fullCase.courtReviews)?.status || 'REQUESTED' },
      ].filter(Boolean)
    : [];

  const nextLogin = aggregateNextLogin(casesItems, new Map());

  return (
    <section
      className="detectra-glass-card rounded-xl p-5 mb-6"
      aria-label="Role manual — Legal Officer"
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Legal Officer</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Your position, your actions, and what really happens in the legal pipeline — derived from the live review queue and case state.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">CONDITIONAL REVIEW</span>
          <span className="inline-flex items-center rounded-full border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[10px] font-semibold text-purple-300">EXPLICIT REQUEST ONLY</span>
          <span className="inline-flex items-center rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">PACKAGE EVALUATION</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* WHO / WHY / MAIN JOB */}
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-amber-300">Legal Officer</span> — you review the case package for legal sufficiency only when an authorized officer explicitly escalates it. You record approve, send back, or reject.
            </p>
          </Block>
          <Block title="Who comes before me?">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              An <span className="text-cyan-300">Investigation Officer</span>, <span className="text-indigo-300">Senior Officer</span>, or <span className="text-purple-300">Super Officer</span> flags the case with <span className="text-slate-900 dark:text-slate-100 font-medium">legalReviewRequired</span> and a written reason. Sensitivity, document type, or AI signals never route a case to you.
            </p>
            <div className="mt-1.5">
              <Flow steps={['Authorized Officer', 'legal review requested', 'PENDING']} />
            </div>
          </Block>
          {pendingItem && (
            <Block title="Who sent this to me?">
              <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                <p>
                  <span className="text-slate-500 font-medium">Case:</span>{' '}
                  <span className="font-mono text-amber-300">{pendingItem.caseNumber || pendingItem._id}</span>
                  {' '}· <span className="text-slate-600 dark:text-slate-400">{pendingItem.title || ''}</span>
                </p>
                {requester && (
                  <p>
                    <span className="text-slate-500 font-medium">Requested by:</span> {requester.name || requester.email || '—'}
                    {requester.role ? ` (${ROLE_LABELS[requester.role] || requester.role})` : ''}
                  </p>
                )}
                <p>
                  <span className="text-slate-500 font-medium">Round:</span> {pendingItem.round} · {pendingItem.roundStatus}
                  {' · case '}<span className="text-slate-600 dark:text-slate-400">{pendingItem.status}</span>
                </p>
                {pendingItem.legalReviewReason && (
                  <p className="text-slate-600 dark:text-slate-400"><span className="text-slate-500 font-medium">Why:</span> {pendingItem.legalReviewReason}</p>
                )}
              </div>
            </Block>
          )}
          <Block title="My Main Job">
            <ol className="grid grid-cols-1 gap-0.5">
              {MAIN_JOB.map((step, i) => (
                <li key={step} className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-amber-500/15 text-[10px] font-semibold text-amber-300">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </Block>
        </div>

        {/* CASE FLOW */}
        <div className="space-y-4">
          <Block title="Case flow">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <RolePill role="INVESTIGATION_OFFICER" />
              <span className="text-slate-500">↓</span>
              <RolePill role="SENIOR_OFFICER" />
              <span className="text-slate-500">↓</span>
              <RolePill role="LEGAL_OFFICER" highlight />
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[11px] font-semibold text-purple-300">
                Conditional Next Stage
              </span>
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">
                Close / Archive
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Legal review is <span className="text-purple-300 font-medium">conditional</span> — it opens only when an officer explicitly sets <span className="text-amber-300">legalReviewRequired</span>. Approval is an evaluation of the package only: it moves the case to <span className="text-emerald-300">APPROVED</span> and never closes, archives, or records a guilt finding.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">requiresLegalReview is derived only from the case flag — never sensitivity, document type, or AI</span>
            </div>
          </Block>

          <Block title="Who acts after me?">
            {!afterApproval ? (
              <p className="text-[11px] text-slate-500">
                No legal review round is currently pending — the next responsible role is shown as soon as a case is escalated to you.
              </p>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role="LEGAL_OFFICER" highlight />
                  <span className="text-slate-500">→</span>
                  <RolePill role={afterApproval.role} />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  After my approval the round becomes <span className="text-emerald-300">APPROVED</span> and the case moves to its next authorized stage.
                </p>
                <p className="text-[11px] text-slate-500">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Next responsible role:</span> {ROLE_LABELS[afterApproval.role] || afterApproval.role} · {afterApproval.why}
                </p>
                {conditionalFlags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {conditionalFlags.map((f) => (
                      <span key={f.role} className="inline-flex items-center gap-1 rounded-md border border-purple-500/30 bg-purple-500/10 px-1.5 py-0.5 text-[10px] text-purple-300">
                        {ROLE_LABELS[f.role]} · {f.status}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Block>

          <Block title="What happens if I approve?">
            <Flow steps={['Legal Officer', 'round APPROVED', 'case APPROVED']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-emerald-300">APPROVED</span> and <span className="text-emerald-300">case.status = APPROVED</span>. This is a package evaluation, not a verdict — the case is never closed, archived, or declared guilty.
            </p>
          </Block>

          <Block title="What happens if I send back?">
            <Flow steps={['Legal Officer', 'Investigation Officer', 'Further Investigation', 'Resubmit', 'Legal Officer']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-amber-300">SENT_BACK</span> and the case returns to <span className="text-amber-300">UNDER_INVESTIGATION</span>. A meaningful comment (10–3000 chars) is required. On resubmission a fresh legal round is opened for you.
            </p>
          </Block>

          <Block title="What happens if I reject?">
            <Flow steps={['Legal Officer', 'case REJECTED']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-rose-300">REJECTED</span> and the case is marked <span className="text-rose-300">REJECTED</span> (declined package; reason 10–3000 chars required). Rejection never closes or archives the case.
            </p>
          </Block>
        </div>

        {/* WHO SHOULD LOGIN NEXT / ACCESS / LIMITATIONS */}
        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-amber-300">
            {!nextLogin ? (
              <p className="text-[11px] text-slate-500">
                All cases within scope are up to date — nothing is waiting for a logged-in role right now.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <RolePill role={nextLogin.role} highlight={nextLogin.role === 'LEGAL_OFFICER'} />
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {nextLogin.role === 'LEGAL_OFFICER' ? '(you)' : ''} · {nextLogin.count} case(s)
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">{nextLogin.why}</p>
                {nextLogin.cases.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-1.5">
                    {nextLogin.cases.map((c) => (
                      <li key={String(c._id)} className="text-[11px] text-slate-500 truncate" title={c.title}>
                        <span className="text-amber-400">{c.caseNumber || c._id}</span> · {c.title}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Block>

          <Block title="My Access">
            <ul className="space-y-1">
              {MY_ACCESS.map((a) => (
                <li key={a.group} className="text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="text-emerald-400">✓</span> <span className="text-slate-700 dark:text-slate-300 font-medium">{a.group}:</span>{' '}
                  {a.items}
                </li>
              ))}
            </ul>
          </Block>

          <Block title="My Limitations">
            <ul className="space-y-1">
              {MY_LIMITATIONS.map((l) => (
                <li key={l} className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="text-rose-400 shrink-0">✕</span>
                  <span>{l}</span>
                </li>
              ))}
            </ul>
          </Block>

          <Block title="What I must not do">
            <ul className="space-y-1.5">
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I do not automatically receive every case — legal review opens only when an officer explicitly sets legalReviewRequired with a reason.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>HIGHLY_CLASSIFIED sensitivity, document types, or AI signals never route work to me — requiresLegalReview reflects only the case flag.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>Approving never closes or archives the case and never declares guilt or a verdict.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I never investigate on the officer's behalf — Send Back returns the case to the Investigation Officer.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I never decide a case I requested (separation of duties).</span>
              </li>
            </ul>
          </Block>
        </div>
      </div>
    </section>
  );
}