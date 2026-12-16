import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';
import { ACTIVE_FORENSIC_STATUSES, currentOwner, aggregateNextLogin } from '../../utils/caseFlow';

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
        highlight ? 'ring-1 ring-emerald-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-emerald-300">[YOU]</span>}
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
  'Open the Forensic Examination Request',
  'Accept the request (self-assign) if it is unassigned',
  'Start the examination',
  'Examine the authorized evidence and documents',
  'Record findings',
  'Complete the examination',
  'Return to the case pipeline',
];

const MY_ACCESS = [
  { group: 'Cases', items: 'view (assignment-scoped to request case)' },
  { group: 'Documents', items: 'view · upload · verify · download · integrity' },
  { group: 'Workflow', items: 'view · create · submit · forward' },
  { group: 'Evidence', items: 'view · create · update · download · transfer · accept · release · examine · verify integrity · verify chain' },
  { group: 'Forensic', items: 'view · work requests (accept / start / findings / complete) — not create / assign' },
  { group: 'Clearance', items: 'NORMAL cases only (CLEARANCE 0)' },
];

const MY_LIMITATIONS = [
  'Cannot create or assign forensic requests (forensic.request.create / assign are IO / Senior / Super)',
  'Only works requests assigned to you — or unassigned requests you accept',
  'Cannot approve, reject, send back or close the case (no case decision permissions)',
  'Cannot approve / reject / archive / share documents or set sensitivity',
  'Cannot seal, unseal or archive evidence',
  'Cannot decide senior / legal / higher-command / court review rounds',
  'Cannot manage users / roles or view the audit log (admin / users.* / audit.view)',
  'No access to CONFIDENTIAL and higher sensitivity cases (CLEARANCE 0)',
];

export default function ForensicRoleManual({ casesItems = [], frItems = [] }) {
  const activeByCase = new Map();
  (frItems || []).forEach((r) => {
    if (r && ACTIVE_FORENSIC_STATUSES.includes(r.status) && r.caseId) {
      activeByCase.set(String(r.caseId), true);
    }
  });

  const activeItem = (frItems || []).find((r) => ACTIVE_FORENSIC_STATUSES.includes(r.status)) || null;
  const requester = activeItem?.requestedBy || null;
  const assignedTo = activeItem?.assignedTo || null;

  const fullCase = activeItem && Array.isArray(casesItems)
    ? casesItems.find((c) => String(c._id) === String(activeItem.caseId) || String(c.caseId) === String(activeItem.caseId))
    : null;

  const restActive = new Map(activeByCase);
  if (activeItem && activeItem.caseId) restActive.delete(String(activeItem.caseId));

  const currentOwnerNow = fullCase ? currentOwner(fullCase, activeByCase) : null;
  const afterMe = fullCase ? currentOwner(fullCase, restActive) : null;

  const nextLogin = aggregateNextLogin(casesItems, activeByCase);

  return (
    <section
      className="detectra-glass-card rounded-xl p-5 mb-6"
      aria-label="Role manual — Forensic Officer"
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Forensic Officer</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Your position, your actions, and what really happens in the forensic pipeline — derived from the live request and case state.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">FORENSIC EXAMINATION</span>
          <span className="inline-flex items-center rounded-full border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[10px] font-semibold text-purple-300">CONDITIONAL REQUEST</span>
          <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">CONSENT-SCOPED ACCESS</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* WHO / WHY / MAIN JOB */}
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-emerald-300">Forensic Officer</span> — controlled evidence and document examiner. You work the Forensic Examination Requests that another authorized officer raises for you; you never create or assign your own work.
            </p>
          </Block>
          <Block title="Who comes before me?">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              An authorized requestor creates the request with a reason: the <span className="text-cyan-300">Investigation Officer</span>, <span className="text-indigo-300">Senior Officer</span>, or <span className="text-purple-300">Super Officer</span> (forensic.request.create / assign). AI never creates these requests.
            </p>
            <div className="mt-1.5">
              <Flow steps={['Authorized Officer', 'creates request', 'REQUESTED']} />
            </div>
          </Block>
          {activeItem && (
            <Block title="Who sent this request?">
              <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                <p>
                  <span className="text-slate-500 font-medium">Request:</span>{' '}
                  <span className="font-mono text-emerald-300">{activeItem.requestNumber || activeItem._id}</span>
                  {' '}· Case <span className="font-mono">{activeItem.caseNumber || activeItem.caseId}</span>
                </p>
                {requester && (
                  <p>
                    <span className="text-slate-500 font-medium">Raised by:</span> {requester.name || requester.email || '—'}
                    {requester.role ? ` (${ROLE_LABELS[requester.role] || requester.role})` : ''}
                  </p>
                )}
                <p>
                  <span className="text-slate-500 font-medium">Status:</span> {activeItem.status}
                  {assignedTo ? ` · assigned to ${assignedTo.name || assignedTo.email || 'you'}` : ' · not yet assigned'}
                </p>
                {activeItem.reason && (
                  <p className="text-slate-600 dark:text-slate-400"><span className="text-slate-500 font-medium">Why:</span> {typeof activeItem.reason === 'string' ? activeItem.reason : activeItem.reason?.text || '—'}</p>
                )}
              </div>
            </Block>
          )}
          <Block title="My Main Job">
            <ol className="grid grid-cols-1 gap-0.5">
              {MAIN_JOB.map((step, i) => (
                <li key={step} className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-emerald-500/15 text-[10px] font-semibold text-emerald-300">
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
              <RolePill role="FORENSIC_OFFICER" highlight />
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
              Forensic review is <span className="text-purple-300 font-medium">conditional and human-initiated</span>. Completing an examination sets the request to <span className="text-emerald-300">COMPLETED</span> — it never closes, archives, or decides the case, and you never approve or reject the case itself.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">Lifecycle: REQUESTED → ASSIGNED → IN_EXAMINATION → FINDINGS_RECORDED → COMPLETED</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">AI high-risk opens a workflow review step — it never creates a Forensic Examination Request here</span>
            </div>
          </Block>

          <Block title="Who is the owner right now?">
            {!currentOwnerNow ? (
              <p className="text-[11px] text-slate-500">
                No active forensic request is in scope — the case pipeline is not currently owned by forensic work.
              </p>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role={currentOwnerNow.role} highlight={currentOwnerNow.role === 'FORENSIC_OFFICER'} />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">{currentOwnerNow.why}</p>
              </div>
            )}
          </Block>

          <Block title="Who acts after me?">
            {!afterMe ? (
              <p className="text-[11px] text-slate-500">
                No forensic request is active — the next responsible role is shown as soon as an active request exists.
              </p>
            ) : afterMe.role === 'FORENSIC_OFFICER' ? (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role="FORENSIC_OFFICER" highlight />
                  <span className="text-slate-500">→</span>
                  <RolePill role="FORENSIC_OFFICER" />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Another forensic request is still active for this case — forensic examination continues to own the case until the remaining requests complete.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center flex-wrap gap-2">
                  <RolePill role="FORENSIC_OFFICER" highlight />
                  <span className="text-slate-500">→</span>
                  <RolePill role={afterMe.role} />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  After this examination completes, the case returns to the pipeline by its real state.
                </p>
                <p className="text-[11px] text-slate-500">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Next responsible role:</span> {ROLE_LABELS[afterMe.role] || afterMe.role} · {afterMe.why}
                </p>
              </div>
            )}
          </Block>
        </div>

        {/* WHO SHOULD LOGIN NEXT / ACCESS / LIMITATIONS */}
        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-emerald-300">
            {!nextLogin ? (
              <p className="text-[11px] text-slate-500">
                All cases within scope are up to date — nothing is waiting for a logged-in role right now.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <RolePill role={nextLogin.role} highlight={nextLogin.role === 'FORENSIC_OFFICER'} />
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {nextLogin.role === 'FORENSIC_OFFICER' ? '(you)' : ''} · {nextLogin.count} case(s)
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">{nextLogin.why}</p>
                {nextLogin.cases.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-1.5">
                    {nextLogin.cases.map((c) => (
                      <li key={String(c._id)} className="text-[11px] text-slate-500 truncate" title={c.title}>
                        <span className="text-emerald-400">{c.caseNumber || c._id}</span> · {c.title}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <p className="mt-1.5 text-[10px] text-slate-600">
              {activeByCase.size > 0
                ? `Including ${activeByCase.size} case(s) with an active forensic examination request.`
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

          <Block title="What I must not do">
            <ul className="space-y-1.5">
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I do not automatically handle every case — I act only on requests, and only on those assigned to me (or unassigned that I accept).</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>AI high-risk never creates a Forensic Examination Request in my queue — requests come only from an authorized officer.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I never approve or reject the case, and I never close or archive it. Completing an examination marks the request COMPLETED — nothing more.</span>
              </li>
              <li className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-rose-400 shrink-0">✕</span>
                <span>I never create or assign my own work — that authority belongs to the requesting officer.</span>
              </li>
            </ul>
          </Block>
        </div>
      </div>
    </section>
  );
}