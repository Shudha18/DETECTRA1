import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';
import { nextStageAfterApproval, aggregateNextLogin } from '../../utils/caseFlow';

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
        highlight ? 'ring-1 ring-purple-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-purple-300">[YOU]</span>}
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
  'Open the Higher-Command Review Queue',
  'Review the escalation reason',
  'Review the investigation report',
  'Review senior and legal review outcomes',
  'Review supporting documents and evidence',
  'Review forensic findings and AI advisory signals (read-only)',
  'Approve',
  'Send Back',
  'Reject',
];

const MY_ACCESS = [
  { group: 'Cases', items: 'view · update · assign · status · priority · close · notes' },
  { group: 'Documents', items: 'view · upload · update · approve · reject · download · verify · archive · sensitivity · integrity · version · share' },
  { group: 'Workflow', items: 'view · create · submit · forward · approve · reject · send back · cancel · delegate' },
  { group: 'Evidence', items: 'view · create · update · download · transfer · accept · release · examine · seal · unseal · archive · verify integrity · verify chain' },
  { group: 'Forensic', items: 'create · view · assign requests (does not work them)' },
  { group: 'Reviews', items: 'senior approve/send-back/reject · legal view/request · super approve/send-back/reject · court view/request/assign' },
  { group: 'Clearance', items: 'NORMAL + CONFIDENTIAL + SENSITIVE cases (CLEARANCE 2)' },
];

const MY_LIMITATIONS = [
  'Cannot create cases',
  'Cannot set case sensitivity (SUPER_ADMIN only)',
  'Cannot archive or delete cases',
  'Cannot work forensic examination requests (no forensic.request.work)',
  'Cannot decide legal review (view/request only)',
  'Cannot respond to court-side review (court.review.respond is COURT_USER)',
  'Cannot manage users / roles or view the audit log (admin / users.* / audit.view)',
  'No access to HIGHLY_CLASSIFIED cases (CLEARANCE 2 of 3)',
];

export default function SuperRoleManual({ casesItems = [], srItems = [] }) {
  const pendingItem = (srItems || [])[0] || null;
  const requester = pendingItem?.superOfficerReviewRequestedBy || null;

  const fullCase = pendingItem && Array.isArray(casesItems)
    ? casesItems.find((c) => String(c._id) === String(pendingItem._id) || String(c._id) === String(pendingItem.caseId))
    : null;

  const afterApproval = fullCase
    ? nextStageAfterApproval(
        {
          ...fullCase,
          superReviews: [{ status: 'APPROVED', submittedAt: new Date().toISOString() }],
        },
        new Map()
      )
    : null;

  const nextLogin = aggregateNextLogin(casesItems, new Map());

  return (
    <section
      className="detectra-glass-card rounded-xl p-5 mb-6"
      aria-label="Role manual — Super Officer"
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Super Officer</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Your position, your actions, and what really happens in the higher-command pipeline — derived from the live review queue and case state.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[10px] font-semibold text-purple-300">HIGHER-COMMAND REVIEW</span>
          <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">EXPLICIT ESCALATION</span>
          <span className="inline-flex items-center rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">READ-ONLY SURFACE</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* WHO / WHY / MAIN JOB */}
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-purple-300">Super Officer</span> — higher-command reviewer for escalated packages. You review read-only and record approve, send back, or reject. You are not the court and you are not a verdict.
            </p>
          </Block>
          <Block title="Who comes before me?">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              A <span className="text-indigo-300">Senior Officer</span> (after approval) or a <span className="text-purple-300">Super Officer</span> escalates the case with <span className="text-slate-900 dark:text-slate-100 font-medium">superOfficerReviewRequired</span> and a reason. Sensitivity, document type, or AI signals never route work to you.
            </p>
            <div className="mt-1.5">
              <Flow steps={['Senior Officer', 'approves', 'escalates to higher command', 'PENDING']} />
            </div>
          </Block>
          {pendingItem && (
            <Block title="Who escalated this to me?">
              <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                <p>
                  <span className="text-slate-500 font-medium">Case:</span>{' '}
                  <span className="font-mono text-purple-300">{pendingItem.caseNumber || pendingItem._id}</span>
                  {' '}· <span className="text-slate-600 dark:text-slate-400">{pendingItem.title || ''}</span>
                </p>
                {requester && (
                  <p>
                    <span className="text-slate-500 font-medium">Escalated by:</span> {requester.name || requester.email || '—'}
                    {requester.role ? ` (${ROLE_LABELS[requester.role] || requester.role})` : ''}
                  </p>
                )}
                <p>
                  <span className="text-slate-500 font-medium">Round:</span> {pendingItem.round} · {pendingItem.roundStatus}
                  {' · case '}<span className="text-slate-600 dark:text-slate-400">{pendingItem.status}</span>
                </p>
                {(pendingItem.seniorReviewStatus || pendingItem.legalReviewStatus) && (
                  <p>
                    <span className="text-slate-500 font-medium">Already reviewed by:</span>{' '}
                    {pendingItem.seniorReviewStatus && `Senior (${pendingItem.seniorReviewStatus})`}
                    {pendingItem.legalReviewStatus && ` · Legal (${pendingItem.legalReviewStatus})`}
                  </p>
                )}
                {pendingItem.superOfficerReviewReason && (
                  <p className="text-slate-600 dark:text-slate-400"><span className="text-slate-500 font-medium">Why:</span> {pendingItem.superOfficerReviewReason}</p>
                )}
              </div>
            </Block>
          )}
          <Block title="My Main Job">
            <ol className="grid grid-cols-1 gap-0.5">
              {MAIN_JOB.map((step, i) => (
                <li key={step} className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-purple-500/15 text-[10px] font-semibold text-purple-300">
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
              <RolePill role="SUPER_OFFICER" highlight />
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
              Higher-command review is <span className="text-purple-300 font-medium">conditional</span> — it opens only by explicit escalation. Approval is <span className="text-indigo-300 font-medium">supervisory / command approval of the package</span>: it moves the case to <span className="text-emerald-300">APPROVED</span> and never closes, archives, makes a legal or guilt finding, or acts as a court decision.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-purple-500/30 bg-purple-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">requiresSuperReview is derived only from the case flag — never sensitivity, document type, or AI</span>
            </div>
          </Block>

          <Block title="Who acts after me?">
            {!afterApproval ? (
              <p className="text-[11px] text-slate-500">
                No higher-command review round is currently pending — the next responsible role is shown as soon as a case is escalated to you.
              </p>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role="SUPER_OFFICER" highlight />
                  <span className="text-slate-500">→</span>
                  <RolePill role={afterApproval.role} />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  After my approval the round becomes <span className="text-emerald-300">APPROVED</span> and the case moves to its next authorized stage.
                </p>
                <p className="text-[11px] text-slate-500">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Next responsible role:</span> {ROLE_LABELS[afterApproval.role] || afterApproval.role} · {afterApproval.why}
                </p>
              </div>
            )}
          </Block>

          <Block title="What happens if I approve?">
            <Flow steps={['Super Officer', 'round APPROVED', 'case APPROVED']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-emerald-300">APPROVED</span> and <span className="text-emerald-300">case.status = APPROVED</span>. This is supervisory approval of the package, not a legal verdict, not a guilt finding, and not a court decision — the case is never closed or archived by it.
            </p>
          </Block>

          <Block title="What happens if I send back?">
            <Flow steps={['Super Officer', 'Investigation Officer', 'Further Investigation', 'Resubmit', 'Senior Officer', 'Super Officer']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-amber-300">SENT_BACK</span> and the case returns to <span className="text-amber-300">UNDER_INVESTIGATION</span>. A meaningful comment (10–3000 chars) is required. The package is reworked, resubmitted through the senior chain, and a fresh round re-opens for you.
            </p>
          </Block>

          <Block title="What happens if I reject?">
            <Flow steps={['Super Officer', 'case REJECTED']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-rose-300">REJECTED</span> and the case is marked <span className="text-rose-300">REJECTED</span> (declined package; reason 10–3000 chars required). Rejection never closes or archives the case.
            </p>
          </Block>
        </div>

        {/* WHO SHOULD LOGIN NEXT / ACCESS / LIMITATIONS */}
        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-purple-300">
            {!nextLogin ? (
              <p className="text-[11px] text-slate-500">
                All cases within scope are up to date — nothing is waiting for a logged-in role right now.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <RolePill role={nextLogin.role} highlight={nextLogin.role === 'SUPER_OFFICER'} />
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {nextLogin.role === 'SUPER_OFFICER' ? '(you)' : ''} · {nextLogin.count} case(s)
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">{nextLogin.why}</p>
                {nextLogin.cases.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-1.5">
                    {nextLogin.cases.map((c) => (
                      <li key={String(c._id)} className="text-[11px] text-slate-500 truncate" title={c.title}>
                        <span className="text-purple-400">{c.caseNumber || c._id}</span> · {c.title}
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
                <span>I only act when higher-command review is explicitly required — requiresSuperReview reflects only the case flag.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>Approving never closes or archives the case and is never a legal or guilt finding — and it is not a court decision.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>My review surface is read-only — I never write documents, evidence, or chain of custody records.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>Send Back returns the package to the Investigation Officer — I do not run the investigation.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>Court review is not mine to decide — it is a later, separate conditional stage assigned to Court Users.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I never decide a case I escalated (separation of duties).</span>
              </li>
            </ul>
          </Block>
        </div>
      </div>
    </section>
  );
}