import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';

const ROLE_PILL = {
  INVESTIGATION_OFFICER: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  SENIOR_OFFICER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  SUPER_OFFICER: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  FORENSIC_OFFICER: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  LEGAL_OFFICER: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  COURT_USER: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  AUDITOR: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
};

function RolePill({ role, highlight }) {
  const cls = ROLE_PILL[role] || 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${cls} ${
        highlight ? 'ring-1 ring-orange-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-orange-300">[YOU]</span>}
      {ROLE_LABELS[role] || role}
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

const CAN_DO = [
  'Read audit logs and security events — monitor who did what across the platform',
  'Verify audit-chain integrity (event sequence validity)',
  'Review security alerts and act on them — Acknowledge or Resolve (or let a true incident stay OPEN)',
  'View cases, documents, evidence, workflow instances and forensic request state (read-only)',
  'Review safety/emergency aggregate activity and case links',
];

export default function AuditorRoleManual({ stats, integrity, alerts, openAlertsCount }) {
  const alertCount = Number(openAlertsCount) || 0;
  const alertRows = (alerts && Array.isArray(alerts.alerts) ? alerts.alerts : null) || null;
  const openRows = alertRows ? alertRows.filter((a) => a.status === 'OPEN').length : 0;
  const integrityValid = integrity && integrity.valid === true;
  const integrityKnown = Boolean(integrity);
  const highCritical = Number(stats?.highCritical ?? 0);
  const failedLogins = Number(stats?.failedLogins ?? 0);
  const unauthorizedAttempts = Number(stats?.unauthorizedAttempts ?? 0);
  const pendingJoinReview = (alertCount > 0) || (integrityKnown && !integrityValid);

  return (
    <section className="detectra-glass-card rounded-xl p-5 mb-6" aria-label="Role manual — Auditor">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Auditor</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Parallel oversight — you watch every step, but never become an approval step inside a case.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-[10px] font-semibold text-orange-300">PARALLEL OVERSIGHT</span>
          <span className="inline-flex items-center rounded-full border border-slate-600/60 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">READ-ONLY — NOT A NORMAL APPROVAL STEP</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-orange-300">Auditor</span> — SENSITIVE clearance (level 2), read access to the audit trail, security alerts, integrity checks and the modules under audit.
            </p>
          </Block>
          <Block title="My purpose">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Compliance, integrity &amp; security monitoring. You detect drift, tampering and anomalies; you do not run investigations or decide case outcomes.
            </p>
          </Block>
          <Block title="My oversight flow">
            <Flow steps={['System Activity', 'Audit Logs', 'Security Events', 'Integrity Monitoring', 'Review', 'Acknowledge / Resolve']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Pulls the audit trail and checks the chain is intact. You are a reviewer of the record, not an actor in the record.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Who comes before / after me?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              None in a chain sense — the Auditor is <span className="text-orange-300 font-medium">parallel</span> to the normal case flow (Investigation Officer → Senior Officer → specialist reviews → authorized decision → close/archive). Nothing waits on the Auditor to approve a case, and the Auditor does not hand work to the next officer.
            </p>
          </Block>

          <Block title="Case chain under audit (for context)">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <RolePill role="INVESTIGATION_OFFICER" />
              <span className="text-slate-500">↓</span>
              <RolePill role="SENIOR_OFFICER" />
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[11px] font-semibold text-purple-300">Conditional Specialist Reviews</span>
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">Close / Archive</span>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              You monitor this whole chain. You never approve, reject, send back, assign, close or archive any of it.
            </p>
          </Block>

          <Block title="What can I do?">
            <ol className="grid grid-cols-1 gap-0.5">
              {CAN_DO.map((step, i) => (
                <li key={step} className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-orange-500/15 text-[10px] font-semibold text-orange-300">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Block>

          <Block title="What happens after my action?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Acknowledging moves an alert to <span className="text-amber-300">ACKNOWLEDGED</span>; resolving closes it as <span className="text-emerald-300">RESOLVED</span> or <span className="text-rose-300">FALSE_POSITIVE</span>. Both are recorded on the alert and in the audit trail. Nothing — ever — changes the state of a case under review.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-cyan-300">
            {pendingJoinReview ? (
              <>
                <ul className="space-y-1">
                  {!integrityKnown ? (
                    <li className="text-[11px] text-slate-500">Integrity check pending — run it first.</li>
                  ) : !integrityValid ? (
                    <li className="text-[11px] text-slate-700 dark:text-slate-300">
                      <span className="text-rose-400">✕</span> Audit-chain integrity <span className="text-rose-300">compromised</span> — investigate immediately.
                    </li>
                  ) : null}
                  {alertCount > 0 && (
                    <li className="text-[11px] text-slate-700 dark:text-slate-300">
                      <span className="text-amber-400">◇</span> {alertCount} open security alert(s) requiring review{openRows > 0 ? ` (${openRows} OPEN in this view)` : ''}.
                    </li>
                  )}
                </ul>
              </>
            ) : (
              <p className="text-[11px] text-slate-500">
                Audit chain valid, no open alerts demanding action. You stay a silent witness — the next operational login belongs to whichever case reviewer is awaited, not to you.
              </p>
            )}
            <div className="mt-1.5 border-t border-slate-200 dark:border-slate-800 pt-1.5 text-[10px] text-slate-600">
              High/critical events monitored: {highCritical} · failed logins: {failedLogins} · denied attempts: {unauthorizedAttempts}
            </div>
          </Block>

          <Block title="My Access">
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-emerald-400">✓</span> <span className="text-slate-700 dark:text-slate-300 font-medium">Clearance:</span> SENSITIVE (CLEARANCE 2)</li>
              <li><span className="text-emerald-400">✓</span> audit.view — audit log + integrity verification</li>
              <li><span className="text-emerald-400">✓</span> security alert actions (acknowledge / resolve)</li>
              <li><span className="text-emerald-400">✓</span> cases.view · documents.view · workflow.view · evidence.view · forensic_request.view (read)</li>
              <li><span className="text-emerald-400">✓</span> safety.view · emergency_view</li>
            </ul>
          </Block>

          <Block title="What I cannot do">
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-rose-400">✕</span> No create / edit / approve / reject / send back / assign / close / archive on cases or workflow</li>
              <li><span className="text-rose-400">✕</span> No forensic examination work; no review decisions (legal / super / court)</li>
              <li><span className="text-rose-400">✕</span> No user or role administration</li>
              <li><span className="text-rose-400">✕</span> No emergency response actions (survey only)</li>
            </ul>
          </Block>
        </div>
      </div>
    </section>
  );
}