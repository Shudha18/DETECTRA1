import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';

const ROLE_PILL = {
  READ_ONLY_OFFICER: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  INVESTIGATION_OFFICER: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  SENIOR_OFFICER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  SUPER_OFFICER: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
};

function RolePill({ role, highlight }) {
  const cls = ROLE_PILL[role] || 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${cls} ${
        highlight ? 'ring-1 ring-emerald-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-emerald-300">[YOU]</span>}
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

const CAN_I = [
  { action: 'View case records', allowed: true },
  { action: 'View documents', allowed: true },
  { action: 'View workflow progress', allowed: true },
  { action: 'View evidence records', allowed: true },
  { action: 'Create a case', allowed: false },
  { action: 'Edit / update a case', allowed: false },
  { action: 'Assign a case', allowed: false },
  { action: 'Approve / reject / send back', allowed: false },
  { action: 'Upload a document', allowed: false },
  { action: 'Download / verify a document', allowed: false },
  { action: 'Create / update evidence', allowed: false },
  { action: 'Close / archive / delete a case', allowed: false },
  { action: 'Respond to emergencies', allowed: false },
  { action: 'Administer users or roles', allowed: false },
];

export default function ReadOnlyRoleManual({ casesTotal, highPriority, critical, docsTotal, evidenceTotal, wfTotal, integrityIssues }) {
  const inScope = Number(casesTotal || 0) + Number(docsTotal || 0) + Number(evidenceTotal || 0);
  const flags = Number(integrityIssues || 0);

  return (
    <section className="detectra-glass-card rounded-xl p-5 mb-6" aria-label="Role manual — Read-Only Officer">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Read-Only Officer</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Authorized view-only access — you verify, you never modify.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">READ-ONLY</span>
          <span className="inline-flex items-center rounded-full border border-slate-600/60 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">NO WORKFLOW MODIFICATION</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-emerald-300">Read-Only Officer</span> — granted read-only access to the records you are authorized to see. Holding fourth permissions only: view cases, documents, workflow and evidence.
            </p>
          </Block>
          <Block title="My purpose">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Authorized observation and review of the records and workflow state — a verification eye with no write, act or decision authority.
            </p>
          </Block>
          <Block title="My flow">
            <Flow steps={['Authorized Data', 'View', 'Review', 'No Modification']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Every action stops at review. The system denies any mutation server-side (real 403 responses).
            </p>
          </Block>
          <Block title="Who comes before / after me?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Neither — you are not a step in the case chain (Investigation Officer → Senior Officer → specialist reviews → decision → close/archive). You sit beside it with view-only scope; the chain neither waits for you nor receives work from you.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Case chain (viewed, not driven)">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <RolePill role="INVESTIGATION_OFFICER" />
              <span className="text-slate-500">↓</span>
              <RolePill role="SENIOR_OFFICER" />
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">Conditional Specialist Reviews</span>
              <span className="text-slate-500">↓</span>
              <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200">Close / Archive</span>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              You can watch this chain. You cannot advance, approve, assign, reopen or stall any of it.
            </p>
          </Block>

          <Block title="Can I…? (derived from backend permissions)">
            <ul className="grid grid-cols-1 gap-0.5">
              {CAN_I.map((c) => (
                <li key={c.action} className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className={`shrink-0 font-semibold ${c.allowed ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {c.allowed ? '✓' : '✕'}
                  </span>
                  <span>{c.action}</span>
                </li>
              ))}
            </ul>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-cyan-300">
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Nothing ever “waits” for a read-only login — that is the point. New or changed records are handled by the authorized actors in their own chain (Investigator submits, Senior reviews, Auditor audits).
            </p>
            {inScope > 0 || flags > 0 ? (
              <p className="mt-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                Current scope: <span className="text-cyan-400">{casesTotal || 0}</span> case(s) ({highPriority || 0} high · {critical || 0} critical),{' '}
                <span className="text-cyan-400">{docsTotal || 0}</span> document(s),{' '}
                <span className="text-cyan-400">{evidenceTotal || 0}</span> evidence record(s),{' '}
                <span className="text-cyan-400">{wfTotal || 0}</span> workflow instance(s).
                {flags > 0 && <span className="text-rose-300"> · {flags} integrity flag(s) in view.</span>}
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-slate-500">Nothing in scope yet.</p>
            )}
          </Block>

          <Block title="My Access">
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-emerald-400">✓</span> cases.view — case records</li>
              <li><span className="text-emerald-400">✓</span> documents.view — case-linked documents</li>
              <li><span className="text-emerald-400">✓</span> workflow.view — workflow instances / progress</li>
              <li><span className="text-emerald-400">✓</span> evidence.view — evidence ledger</li>
              <li><span className="text-emerald-400">✓</span> Clearance: NORMAL (CLEARANCE 0) · view scope limited to what is granted to your role</li>
            </ul>
          </Block>

          <Block title="My Limitations">
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-rose-400">✕</span> No create / update / assign / approve / reject / send back / close / archive / delete</li>
              <li><span className="text-rose-400">✕</span> No document upload, download, verify or sharing</li>
              <li><span className="text-rose-400">✕</span> No evidence create / examine / seal actions</li>
              <li><span className="text-rose-400">✕</span> No emergency response, user administration or audit-log writes</li>
            </ul>
          </Block>
        </div>
      </div>
    </section>
  );
}