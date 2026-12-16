import React from 'react';

export const ROLE_LABELS = {
  INVESTIGATION_OFFICER: 'Investigation Officer',
  SENIOR_OFFICER: 'Senior Officer',
  SUPER_OFFICER: 'Super Officer',
  FORENSIC_OFFICER: 'Forensic Officer',
  LEGAL_OFFICER: 'Legal Officer',
  COURT_USER: 'Court User',
  SUPER_ADMIN: 'Super Admin',
  AUDITOR: 'Auditor',
  SAFETY_RESPONDER: 'Safety Responder',
  WOMEN_USER: 'Women User',
  READ_ONLY_OFFICER: 'Read-Only Officer',
};

const PILL_STYLES = {
  INVESTIGATION_OFFICER: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  SENIOR_OFFICER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  SUPER_OFFICER: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  FORENSIC_OFFICER: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  LEGAL_OFFICER: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  COURT_USER: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  SUPER_ADMIN: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  AUDITOR: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  SAFETY_RESPONDER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  WOMEN_USER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  READ_ONLY_OFFICER: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
};

/**
 * Readable role-chain banner shown on every role dashboard so each user can see
 * exactly where their role sits in the DETECTRA approval/response chain.
 */
export default function WorkflowChainBanner({ title = 'Approval chain', chain = [], note }) {
  return (
    <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-4 py-3" aria-label={title}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{title}</span>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {chain.map((step, i) => {
            const isRoleKey = Object.prototype.hasOwnProperty.call(ROLE_LABELS, step);
            const isRole = isRoleKey || Object.prototype.hasOwnProperty.call(PILL_STYLES, step);
            return (
              <React.Fragment key={`${step}-${i}`}>
                {i > 0 && <span className="text-slate-500 select-none" aria-hidden="true">→</span>}
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    isRole ? PILL_STYLES[step] : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {ROLE_LABELS[step] || step}
                </span>
              </React.Fragment>
            );
          })}
        </div>
      </div>
      {note && <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{note}</p>}
    </div>
  );
}