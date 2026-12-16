import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';

const ROLE_PILL = {
  SUPER_ADMIN: 'border-red-500/40 bg-red-500/10 text-red-300',
  INVESTIGATION_OFFICER: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  SENIOR_OFFICER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  SUPER_OFFICER: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  FORENSIC_OFFICER: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  LEGAL_OFFICER: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  COURT_USER: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  AUDITOR: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
  SAFETY_RESPONDER: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  WOMEN_USER: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
  READ_ONLY_OFFICER: 'border-slate-500/40 bg-slate-500/10 text-slate-800 dark:text-slate-200',
};

function RolePill({ role, highlight }) {
  const cls = ROLE_PILL[role] || 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${cls} ${
        highlight ? 'ring-1 ring-red-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-red-300">[YOU]</span>}
      {ROLE_LABELS[role] || role}
    </span>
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

const MY_WORK = [
  'Administer users, accounts and role assignment (users.create / users.update / users.manage_roles)',
  'Administer platform-wide case settings (sensitivity, priority, assignment, status, closure)',
  'Oversee security administration — audit log, security alerts (acknowledge / resolve), emergency manage',
  'Monitor platform health and workflow state',
  'Grant or revoke access through role-based controls — changes take effect on the next permission check',
];

const MY_LIMITATIONS = [
  'Is not the first investigator — cases begin when an Investigation Officer creates and submits them',
  'Cannot bypass the workflow engine: every case status transition is still backend-enforced (valid transitions only)',
  'Cannot decide a verdict, declare authenticity, or close-review on someone else\u2019s behalf outside the staged flow',
  'AI advisory output can never approve, reject, or close a case on its own',
  'Every administrative change is written to the audit log — nothing is silent',
];

export default function SuperAdminRoleManual({ workflowStats, auditStats, matrix, health }) {
  const wfTotal = workflowStats?.total ?? 0;
  const wfQueue = workflowStats?.queueTotal ?? 0;
  const auditTotal = auditStats?.total ?? 0;
  const failedLogins = auditStats?.failedLogins ?? 0;
  const unauthorizedAttempts = auditStats?.unauthorizedAttempts ?? 0;
  const highCriticalAudit = auditStats?.highCritical ?? 0;
  const sevCount = auditStats?.bySeverity
    ? Object.entries(auditStats.bySeverity).reduce((sum, entry) => sum + Number(entry[1] || 0), 0)
    : 0;
  const roleCount = matrix?.roles?.length || (matrix?.rolePermissions ? Object.keys(matrix.rolePermissions).length : 0);
  const permCount = matrix?.permissions?.length || (matrix?.permissionsMap ? Object.keys(matrix.permissionsMap).length : 0);
  const platformSignals = [
    Number(failedLogins || 0),
    Number(unauthorizedAttempts || 0),
    Number(highCriticalAudit || 0),
  ].reduce((a, b) => a + b, 0);

  return (
    <section className="detectra-glass-card rounded-xl p-5 mb-6" aria-label="Role manual — Super Admin">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Super Admin</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Platform administration — never a normal step inside a case investigation.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300">ADMINISTRATION</span>
          <span className="inline-flex items-center rounded-full border border-slate-600/60 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">PARALLEL — NOT IN THE CHAIN</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-red-300">Super Admin</span> — platform administrator with SENSITIVE clearance (level 3), every granted permission, and full visibility across the platform.
            </p>
          </Block>
          <Block title="My purpose">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Administer the platform itself — users, roles, platform settings and security posture. You keep the system trustworthy; you do not drive individual investigations.
            </p>
          </Block>
          <Block title="My work — administrative actions">
            <ol className="grid grid-cols-1 gap-0.5">
              {MY_WORK.map((step, i) => (
                <li key={step} className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-red-500/15 text-[10px] font-semibold text-red-300">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Am I part of the normal case investigation?">
            <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
              <span className="text-red-300 font-semibold">No.</span> The normal case flow starts with an{' '}
              <span className="text-cyan-300">Investigation Officer</span> and moves through{' '}
              <span className="text-indigo-300">Senior Officer</span>, conditional specialist reviews, an authorized decision and close/archive. Super Admin can administer at any level, but is not the one who starts or approves the chain.
            </p>
          </Block>

          <Block title="Normal case flow (for context)">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <RolePill role="INVESTIGATION_OFFICER" />
              <span className="text-slate-500">↓</span>
              <RolePill role="SENIOR_OFFICER" />
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-purple-500/40 bg-purple-500/10 px-2 py-0.5 text-[11px] font-semibold text-purple-300">Conditional Specialist Reviews</span>
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">Authorized Decision</span>
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">Close / Archive</span>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Specialist reviews appear only when the case actually requests them ({ROLE_LABELS.FORENSIC_OFFICER}, {ROLE_LABELS.LEGAL_OFFICER}, {ROLE_LABELS.SUPER_OFFICER}, {ROLE_LABELS.COURT_USER}). They are conditional, not automatic for every case.
            </p>
          </Block>

          <Block title="Who comes before / after me?">
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Not applicable as chain steps. Operator roles (Investigation Officer, Senior Officer, Super Officer) and oversight roles (Auditor) sit alongside you inside the workflow, each bound to their own staged flow. You are the platform layer around that chain.
            </p>
          </Block>

          <Block title="What happens after my action?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Role changes immediately alter that user\u2019s effective permissions and clearance at their next request. Security alert acknowledgement/resolution is recorded against the alert lifecycle (OPEN → ACKNOWLEDGED → … → RESOLVED / FALSE_POSITIVE). Every administrative action is appended to the audit trail.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Who should login next (platform view)?" tone="text-cyan-300">
            {wfQueue > 0 || platformSignals > 0 ? (
              <>
                <div className="space-y-1.5">
                  {wfQueue > 0 && (
                    <p className="text-[11px] text-slate-700 dark:text-slate-300">
                      <span className="text-cyan-400 font-medium">{wfQueue}</span> workflow item(s) currently queued across the platform.
                    </p>
                  )}
                  {platformSignals > 0 && (
                    <p className="text-[11px] text-slate-700 dark:text-slate-300">
                      <span className="text-rose-400 font-medium">{platformSignals}</span> audit/security signal(s) worth watching (failed logins, unauthorized attempts, high/critical audit events).
                    </p>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  For a case in progress, the next operator is decided by live case state (whoever is awaiting review) — not by your login.
                </p>
              </>
            ) : (
              <p className="text-[11px] text-slate-500">
                No queued workflow items or elevated audit signals right now. Any next case action belongs to the normal chain, not to Super Admin.
              </p>
            )}
          </Block>

          <Block title="My Access">
            <ul className="space-y-1">
              <li className="text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-emerald-400">✓</span> <span className="text-slate-700 dark:text-slate-300 font-medium">Clearance:</span> SENSITIVE (CLEARANCE 3) — widest platform scope.
              </li>
              <li className="text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-emerald-400">✓</span> <span className="text-slate-700 dark:text-slate-300 font-medium">Permissions:</span> literally every permission module-granted for this platform.
              </li>
              <li className="text-[11px] text-slate-600 dark:text-slate-400"><span className="text-emerald-400">✓</span> Users &amp; roles administration (users.create / update / delete / manage_roles)</li>
              <li className="text-[11px] text-slate-600 dark:text-slate-400"><span className="text-emerald-400">✓</span> Cases, documents, evidence, workflow, forensic, reviews (view / manage)</li>
              <li className="text-[11px] text-slate-600 dark:text-slate-400"><span className="text-emerald-400">✓</span> Audit view + security alert actions (acknowledge / resolve)</li>
              <li className="text-[11px] text-slate-600 dark:text-slate-400"><span className="text-emerald-400">✓</span> Emergency &amp; safety management (responder assignment, resolve, case-link)</li>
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

          <Block title="Live platform state">
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Workflow: <span className="text-slate-800 dark:text-slate-200">{wfTotal}</span> instance(s) ·{' '}
              <span className="text-slate-800 dark:text-slate-200">{sevCount || wfTotal || 0}</span> status entries. Audit events logged:{' '}
              <span className="text-slate-800 dark:text-slate-200">{auditTotal}</span>. Administered roles: <span className="text-slate-800 dark:text-slate-200">{roleCount}</span> · permissions: <span className="text-slate-800 dark:text-slate-200">{permCount}</span>. Backend:{' '}
              <span className="text-slate-800 dark:text-slate-200">{health?.backend || 'checking'}</span> · DB:{' '}
              <span className="text-slate-800 dark:text-slate-200">{health?.database || 'checking'}</span>.
            </p>
          </Block>
        </div>
      </div>
    </section>
  );
}