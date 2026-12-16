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
        highlight ? 'ring-1 ring-violet-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-violet-300">[YOU]</span>}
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
  'Open the assigned Court Review round',
  'Open the case context (scoped, audited access)',
  'Review the sealed package read-only',
  'Review senior / legal / super outcomes and forensic findings',
  'Record the response',
  'Complete the round',
  'Hand the case back to the pipeline',
];

const MY_ACCESS = [
  { group: 'Cases', items: 'view — only cases you are assigned to as the active court reviewer (APPROVED / CLOSED / ARCHIVED)' },
  { group: 'Documents', items: 'view · download' },
  { group: 'Workflow', items: 'view' },
  { group: 'Court Review', items: 'view · respond (assignment-scoped)' },
  { group: 'Clearance', items: 'NORMAL cases only (CLEARANCE 0)' },
];

const MY_LIMITATIONS = [
  'No approve / send back / reject — you hold none of those permissions',
  'Cannot create, update, assign, change status, close, archive or delete cases',
  'Cannot modify documents (no upload / update / approve / reject / integrity writes)',
  'No evidence permissions at all (read or write)',
  'No workflow actions (view-only workflow tracking)',
  'No forensic, senior, legal, or higher-command review actions',
  'Case browsing is assignment-scoped — you never see all court-ready cases, and completing the round revokes your access',
  'No access to CONFIDENTIAL and higher sensitivity cases, or HIGHLY_CLASSIFIED records (CLEARANCE 0)',
];

export default function CourtRoleManual({ casesItems = [], crItems = [] }) {
  const pendingItem = (crItems || [])[0] || null;
  const requester = pendingItem?.courtReviewRequestedBy || null;
  const assigned = pendingItem?.assignedTo || null;

  const fullCase = pendingItem && Array.isArray(casesItems)
    ? casesItems.find((c) => String(c._id) === String(pendingItem._id) || String(c._id) === String(pendingItem.caseId))
    : null;

  const afterCompletion = fullCase
    ? nextStageAfterApproval(
        {
          ...fullCase,
          courtReviews: [{ status: 'COMPLETED', requestedAt: new Date().toISOString() }],
        },
        new Map()
      )
    : null;

  const nextLogin = aggregateNextLogin(casesItems, new Map());

  return (
    <section
      className="detectra-glass-card rounded-xl p-5 mb-6"
      aria-label="Role manual — Court User"
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Court User</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Your position, your actions, and what really happens in the court pipeline — derived from the live court review rounds and case state.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-300">READ-ONLY REVIEW</span>
          <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">ASSIGNMENT-SCOPED ACCESS</span>
          <span className="inline-flex items-center rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300">COURT REVIEW ≠ VERDICT</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* WHO / WHY / MAIN JOB */}
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-violet-300">Court User</span> — controlled, read-only court-facing reviewer. You work only the court review rounds assigned to you and you never modify the record.
            </p>
          </Block>
          <Block title="Who comes before me?">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              An authorized officer requests court review with a reason — <span className="text-amber-300">Legal Officer</span>, <span className="text-purple-300">Super Officer</span>, <span className="text-indigo-300">Senior Officer</span>, or an authorized <span className="text-cyan-300">Investigation Officer</span>. The flag alone never routes work: only an <span className="text-slate-900 dark:text-slate-100 font-medium">assigner</span> scopes the round to you.
            </p>
            <div className="mt-1.5">
              <Flow steps={['Authorized Officer', 'court review requested', 'REQUESTED', 'assigned to you', 'ASSIGNED']} />
            </div>
          </Block>
          {pendingItem && (
            <Block title="Who sent and assigned this?">
              <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                <p>
                  <span className="text-slate-500 font-medium">Case:</span>{' '}
                  <span className="font-mono text-violet-300">{pendingItem.caseNumber || pendingItem._id}</span>
                  {' '}· <span className="text-slate-600 dark:text-slate-400">{pendingItem.title || ''}</span>
                </p>
                {requester && (
                  <p>
                    <span className="text-slate-500 font-medium">Requested by:</span> {requester.name || requester.email || '—'}
                    {requester.role ? ` (${ROLE_LABELS[requester.role] || requester.role})` : ''}
                  </p>
                )}
                <p>
                  <span className="text-slate-500 font-medium">Round:</span> {pendingItem.round} ·{' '}
                  <span className="text-violet-300">{pendingItem.roundStatus}</span>
                  {' · case '}<span className="text-slate-600 dark:text-slate-400">{pendingItem.status}</span>
                </p>
                <p>
                  <span className="text-slate-500 font-medium">Assigned to:</span>{' '}
                  {assigned ? (assigned.name || assigned.email || 'you') : '— (not yet assigned)'}
                </p>
                {pendingItem.courtReviewReason && (
                  <p className="text-slate-600 dark:text-slate-400"><span className="text-slate-500 font-medium">Why:</span> {pendingItem.courtReviewReason}</p>
                )}
              </div>
            </Block>
          )}
          <Block title="My Main Job">
            <ol className="grid grid-cols-1 gap-0.5">
              {MAIN_JOB.map((step, i) => (
                <li key={step} className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-violet-500/15 text-[10px] font-semibold text-violet-300">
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
              <RolePill role="LEGAL_OFFICER" />
              <span className="text-slate-500">↓</span>
              <RolePill role="COURT_USER" highlight />
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">
                Close / Archive
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Court review is <span className="text-violet-300 font-medium">conditional and read-only</span>. Your round follows a linear lifecycle:
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">REQUESTED → ASSIGNED → ACCESSED → RESPONSE_RECORDED → COMPLETED</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">Completing a round leaves case.status untouched — completion is not a court order, not a verdict, and never closes or archives the case</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-purple-500/30 bg-purple-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">requiresCourtReview is derived only from the case flag — never sensitivity, COURT_DOCUMENT type, or AI</span>
            </div>
          </Block>

          <Block title="Who acts after me?">
            {!afterCompletion ? (
              <p className="text-[11px] text-slate-500">
                No court review round is currently in scope — the next responsible role is shown as soon as a round is assigned to you.
              </p>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role="COURT_USER" highlight />
                  <span className="text-slate-500">→</span>
                  <RolePill role={afterCompletion.role} />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  After my round completes, access is revoked and the case continues by its real state.
                </p>
                <p className="text-[11px] text-slate-500">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Next responsible role:</span> {ROLE_LABELS[afterCompletion.role] || afterCompletion.role} · {afterCompletion.why}
                </p>
              </div>
            )}
          </Block>

          <Block title="What happens when I open the context?">
            <Flow steps={['ASSIGNED', 'open context', 'ACCESSED']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Opening a freshly <span className="text-blue-300">ASSIGNED</span> round advances it to <span className="text-cyan-300">ACCESSED</span> and the access is audited — this is the controlled, scoped court-side access step.
            </p>
          </Block>

          <Block title="What happens when I record a response?">
            <Flow steps={['ACCESSED', 'record response', 'RESPONSE_RECORDED']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-violet-300">RESPONSE_RECORDED</span>. The case record is not changed — you are only appending your read-only response to the round.
            </p>
          </Block>

          <Block title="What happens when I complete the round?">
            <Flow steps={['RESPONSE_RECORDED', 'COMPLETED', 'access revoked', 'case continues']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-emerald-300">COMPLETED</span>, your scoped access to the case is revoked, and the case continues under the normal pipeline — completion never closes, archives, or decides the case.
            </p>
          </Block>
        </div>

        {/* WHO SHOULD LOGIN NEXT / ACCESS / LIMITATIONS */}
        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-violet-300">
            {!nextLogin ? (
              <p className="text-[11px] text-slate-500">
                All cases within scope are up to date — nothing is waiting for a logged-in role right now.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <RolePill role={nextLogin.role} highlight={nextLogin.role === 'COURT_USER'} />
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {nextLogin.role === 'COURT_USER' ? '(you)' : ''} · {nextLogin.count} case(s)
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">{nextLogin.why}</p>
                {nextLogin.cases.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-1.5">
                    {nextLogin.cases.map((c) => (
                      <li key={String(c._id)} className="text-[11px] text-slate-500 truncate" title={c.title}>
                        <span className="text-violet-400">{c.caseNumber || c._id}</span> · {c.title}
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
                <span>Court review is not a verdict and does not automatically close the case — my completion leaves case.status untouched.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I never trigger a review — court review opens only by an explicit, audited officer request, then assignment.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I act only on rounds assigned to me — being court-ready (APPROVED / CLOSED / ARCHIVED) alone does not entitle me to a case.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I never approve, reject, or send back the investigation, and I never modify documents, evidence, or the chain of custody.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I am not the final decision authority — closure and final decisions belong to Senior / Super command after an authorized decision.</span>
              </li>
            </ul>
          </Block>
        </div>
      </div>
    </section>
  );
}