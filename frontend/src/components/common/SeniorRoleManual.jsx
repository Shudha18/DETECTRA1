import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';
import { nextStageAfterApproval, latestRound, aggregateNextLogin } from '../../utils/caseFlow';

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
        highlight ? 'ring-1 ring-indigo-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-indigo-300">[YOU]</span>}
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
  'Open the Supervisory Approval Queue',
  'Review the investigation report',
  'Review supporting documents',
  'Review supporting evidence',
  'Review relevant timeline / case information',
  'Review AI advisory information where authorized',
  'Approve',
  'Send Back',
  'Reject',
];

const MY_ACCESS = [
  { group: 'Cases', items: 'view · update · assign · status · priority · close · notes' },
  { group: 'Documents', items: 'view · upload · update · approve · reject · download · verify · archive · sensitivity · integrity · version · share' },
  { group: 'Workflow', items: 'view · create · submit · forward · approve · reject · send back · cancel · delegate' },
  { group: 'Evidence', items: 'view · create · update · download · accept · release · examine · seal · unseal · archive · verify integrity · verify chain' },
  { group: 'Forensic', items: 'create · view · assign requests (does not work them)' },
  { group: 'Reviews', items: 'senior approve/send-back/reject · legal view/request · super view/request · court view/request/assign' },
  { group: 'Emergency & Safety', items: 'view · manage · analyze' },
  { group: 'Clearance', items: 'NORMAL + CONFIDENTIAL cases (CLEARANCE 1)' },
];

const MY_LIMITATIONS = [
  'Cannot create cases',
  'Cannot set case sensitivity (SUPER_ADMIN only)',
  'Cannot archive or delete cases',
  'Cannot work forensic examination requests (no forensic.request.work)',
  'Cannot decide legal review (view/request only)',
  'Cannot decide higher-command (super) review (view/request only)',
  'Cannot respond to court-side review (court.review.respond is COURT_USER)',
  'Cannot manage users / roles or view the audit log (admin / users.* / audit.view)',
  'Cannot trigger or respond to emergency events as a responder',
];

export default function SeniorRoleManual({ casesItems = [], srItems = [], forensicActiveByCase }) {
  const eligiblePending = (srItems || [])
    .map((item) => {
      const full = (casesItems || []).find((c) => String(c._id) === String(item._id));
      return full ? { item, full } : null;
    })
    .filter((x) => x && x.item.eligible)
    .sort((a, b) => new Date(a.item.submittedAt || 0) - new Date(b.item.submittedAt || 0));

  const pendingCase = eligiblePending.length ? eligiblePending[0] : null;

  const afterApproval = pendingCase
    ? nextStageAfterApproval(pendingCase.full, forensicActiveByCase)
    : null;

  const conditionalFlags = pendingCase
    ? [
        pendingCase.full.legalReviewRequired && { role: 'LEGAL_OFFICER', status: latestRound(pendingCase.full.legalReviews)?.status || 'REQUESTED' },
        pendingCase.full.superOfficerReviewRequired && { role: 'SUPER_OFFICER', status: latestRound(pendingCase.full.superReviews)?.status || 'REQUESTED' },
        pendingCase.full.courtReviewRequired && { role: 'COURT_USER', status: latestRound(pendingCase.full.courtReviews)?.status || 'REQUESTED' },
      ].filter(Boolean)
    : [];

  const forensicActiveCount = (forensicActiveByCase || new Map()).size || 0;

  const nextLogin = aggregateNextLogin(casesItems, forensicActiveByCase);

  return (
    <section
      className="detectra-glass-card rounded-xl p-5 mb-6"
      aria-label="Role manual — Senior Officer"
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Senior Officer</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Your position, your actions, and what really happens in the pipeline — derived from the live case state.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">MANDATORY REVIEW</span>
          <span className="inline-flex items-center rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">SUPERVISORY REVIEW</span>
          <span className="inline-flex items-center rounded-full border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[10px] font-semibold text-purple-300">CONDITIONAL NEXT STEP</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* WHO / WHY / MAIN JOB */}
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-indigo-300">Senior Officer</span> — team oversight. You perform the mandatory supervisory review of submitted investigations.
            </p>
          </Block>
          <Block title="Who comes before me?">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Normally the <span className="text-cyan-300">Investigation Officer</span> submits the Investigation Report.
            </p>
            <div className="mt-1.5">
              <Flow steps={['Investigation Officer', 'submits report', 'PENDING_REVIEW']} />
            </div>
          </Block>
          <Block title="Why am I involved?">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Every submission opens a review round automatically. You review the investigation package and decide the outcome.
            </p>
          </Block>
          <Block title="My Main Job">
            <ol className="grid grid-cols-1 gap-0.5">
              {MAIN_JOB.map((step, i) => (
                <li key={step} className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-indigo-500/15 text-[10px] font-semibold text-indigo-300">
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
              <RolePill role="SENIOR_OFFICER" highlight />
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
              Senior approval is <span className="text-indigo-300 font-medium">supervisory review</span>. It is not a declaration of guilt, authenticity, or a legal verdict. Approval moves the case to <span className="text-emerald-300">APPROVED</span> — it never closes, never archives, and never records a verdict.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">Mandatory — auto-opened on every submission</span>
            </div>
          </Block>

          <Block title="Who acts after me?">
            {!pendingCase ? (
              <p className="text-[11px] text-slate-500">
                No investigation is currently pending your approval — the next responsible role is shown as soon as a submission awaits review.
              </p>
            ) : afterApproval && afterApproval.role === 'CLOSING_OFFICER' ? (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role="SENIOR_OFFICER" highlight />
                  <span className="text-slate-500">→</span>
                  <RolePill role="CLOSING_OFFICER" />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  No further specialist review is required. The next authorized stage is the readiness-gated final decision and closure by a closing officer (Senior or Super Officer).
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role="SENIOR_OFFICER" highlight />
                  <span className="text-slate-500">→</span>
                  {afterApproval && <RolePill role={afterApproval.role} />}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="text-slate-700 dark:text-slate-300 font-medium">Next responsible role:</span> {afterApproval ? (ROLE_LABELS[afterApproval.role] || afterApproval.role) : ''}
                </p>
                <p className="text-[11px] text-slate-500">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Why:</span> {afterApproval?.why}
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

          <Block title="What happens if I send back?">
            <Flow steps={['Senior Officer', 'Investigation Officer', 'Further Investigation', 'Resubmit', 'Senior Officer']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-amber-300">SENT_BACK</span> and the case returns to <span className="text-amber-300">UNDER_INVESTIGATION</span>. A meaningful comment (10–3000 chars) is required. On resubmission a new review round is opened for you.
            </p>
          </Block>

          <Block title="What happens if I reject?">
            <Flow steps={['Senior Officer', 'case REJECTED']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              The round becomes <span className="text-rose-300">REJECTED</span> and the case is marked <span className="text-rose-300">REJECTED</span> (submission declined; reason 10–3000 chars required). A Senior or Super Officer may reopen it with a recorded reason before a new investigation can be submitted. Rejection never closes or archives the case.
            </p>
          </Block>
        </div>

        {/* WHO SHOULD LOGIN NEXT / ACCESS / LIMITATIONS */}
        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-cyan-300">
            {!nextLogin ? (
              <p className="text-[11px] text-slate-500">
                All cases within scope are up to date — nothing is waiting for a logged-in role right now.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <RolePill role={nextLogin.role} highlight={nextLogin.role === 'SENIOR_OFFICER'} />
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {nextLogin.role === 'SENIOR_OFFICER' ? '(you)' : ''} · {nextLogin.count} case(s)
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">{nextLogin.why}</p>
                {nextLogin.cases.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-1.5">
                    {nextLogin.cases.map((c) => (
                      <li key={String(c._id)} className="text-[11px] text-slate-500 truncate" title={c.title}>
                        <span className="text-cyan-400">{c.caseNumber || c._id}</span> · {c.title}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <p className="mt-1.5 text-[10px] text-slate-600">
              {forensicActiveCount > 0
                ? `Including ${forensicActiveCount} active forensic examination request(s) across the case scope.`
                : 'No active forensic examination requests detected across the case scope.'}
            </p>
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
        </div>
      </div>
    </section>
  );
}