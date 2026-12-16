import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';

const ROLE_PILL = {
  WOMEN_USER: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
  SAFETY_RESPONDER: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  INVESTIGATION_OFFICER: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  SENIOR_OFFICER: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  SUPER_OFFICER: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
};

function RolePill({ role, highlight }) {
  const cls = ROLE_PILL[role] || 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${cls} ${
        highlight ? 'ring-1 ring-rose-400/60' : ''
      }`}
    >
      {highlight && <span className="mr-1 text-rose-300">[YOU]</span>}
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

const ACTIONS = [
  'Acknowledge the event (moves it to ACKNOWLEDGED)',
  'Assign yourself (or be assigned by a supervisor) — event becomes RESPONDING',
  'Assess: description, live/manual location, timer, evidence, AI advisory (advisory only)',
  'Mark safe when the person confirms they are safe (SAFE)',
  'Resolve when the response is complete (RESOLVED — manage permission)',
  'Escalate an event that needs continued attention (ESCALATED + reason)',
  'Override priority, and optionally EXplicitly link an investigation case to the event',
];

const LIMITATIONS = [
  'No official police / external-agency dispatch is built-in — escalation stays inside Detectra (ESCALATED status)',
  'A safety event never becomes an investigation case automatically — only an authorized explicit linkCase() binds one',
  'A linked case is still a separate records — this response does not submit, approve or close it',
  'AI advisory text can flag, suggest and prioritize, but can never approve, reject, decide or close anything',
];

export default function SafetyResponderRoleManual({ events = [] }) {
  const stats = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED', 'SAFE', 'RESOLVED', 'CANCELLED'].reduce((acc, s) => {
    acc[s] = 0;
    return acc;
  }, {});
  events.forEach((e) => {
    if (e && e.status && stats[e.status] !== undefined) stats[e.status] += 1;
  });
  const active = stats.TRIGGERED + stats.CONFIRMED + stats.ACKNOWLEDGED + stats.RESPONDING + stats.ESCALATED;
  const needsAttention = stats.TRIGGERED + stats.CONFIRMED;

  return (
    <section className="detectra-glass-card rounded-xl p-5 mb-6" aria-label="Role manual — Safety Responder">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Safety Responder</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Response to authorized safety events — separate from the investigation pipeline.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300">SAFETY / EMERGENCY FLOW</span>
          <span className="inline-flex items-center rounded-full border border-slate-600/60 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">NEVER AUTO-CREATES A CASE</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-rose-300">Safety Responder</span> — authorized responder for emergency / safety events. Response management (EMERGENCY_MANAGE) plus response actions (EMERGENCY_RESPOND).
            </p>
          </Block>
          <Block title="Who comes before me?">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              A <span className="text-rose-200">Women Safety User</span> raises an event (SOS, silent / voice SOS, or an unsafe-journey report), or the system escalates an expired safety timer.
            </p>
            <div className="mt-1.5">
              <Flow steps={['Women User', 'raises event', 'TRIGGERED']} />
            </div>
          </Block>
          <Block title="What do I receive?">
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              Emergency events: <span className="text-slate-700 dark:text-slate-300">SOS · SILENT_SOS · VOICE_SOS · THREAT_REPORT · HARASSMENT_REPORT</span> plus system <span className="text-slate-700 dark:text-slate-300">MISSED_CHECK_IN / TIMER_EXPIRED</span> escalations — each with its own privacy-aware status, priority and optional live location.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="My response flow">
            <Flow steps={['Event triggered', 'Acknowledge', 'Assess', 'Respond', 'Mark safe', 'Resolve']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Full status set (backend-enforced): TRIGGERED → CONFIRMED / ACKNOWLEDGED → RESPONDING → SAFE → RESOLVED, plus ESCALATED and CANCELLED. The client can never invent a status — only valid transitions are accepted.
            </p>
          </Block>

          <Block title="What I do">
            <ol className="grid grid-cols-1 gap-0.5">
              {ACTIONS.map((step, i) => (
                <li key={step} className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-rose-500/15 text-[10px] font-semibold text-rose-300">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Block>

          <Block title="What happens after my actions?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Every transition is recorded with the actor, timestamp and note. A timer that expires mid-response escalates automatically; the person can later be marked safe. A case is bound only when an authorized actor explicitly links it.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Who comes after me?">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <RolePill role="WOMEN_USER" />
              <span className="text-slate-500">→</span>
              <RolePill role="SAFETY_RESPONDER" highlight />
              <span className="text-slate-500">→</span>
              <span className="inline-flex items-center rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">Resolved / Safe</span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              Resolution ends here. Escalated events revisit the response queue — they do not auto-forward to an Investigation Officer. Joining the case pipeline happens only through an explicit, audited case link.
            </p>
          </Block>

          <Block title="Who should login next?" tone="text-cyan-300">
            {active > 0 ? (
              <p className="text-[11px] text-slate-700 dark:text-slate-300">
                <span className="text-cyan-400 font-medium">{active}</span> active response(s) in the queue —{' '}
                {needsAttention > 0 ? (
                  <>
                    <span className="text-rose-300">{needsAttention}</span> unconfirmed/unacknowledged — take these first.
                  </>
                ) : (
                  'all acknowledged or in progress.'
                )}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">Nothing active in the response queue right now.</p>
            )}
            <p className="mt-1.5 border-t border-slate-200 dark:border-slate-800 pt-1.5 text-[10px] text-slate-600">
              {stats.RESOLVED} resolved · {stats.SAFE} safe · {stats.ESCALATED + stats.CANCELLED} re-checked/cancelled in this view.
            </p>
          </Block>

          <Block title="My Access">
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-emerald-400">✓</span> safety.respond · emergency_respond · emergency_manage · emergency_analyze</li>
              <li><span className="text-emerald-400">✓</span> emergency.view — privacy-aware event feed (reporter anonymity respected)</li>
              <li><span className="text-emerald-400">✓</span> cases.view · documents.view · evidence.view · evidence.create (view/link context)</li>
              <li><span className="text-emerald-400">✓</span> safety.view — safety dashboard &amp; aggregates</li>
            </ul>
          </Block>

          <Block title="My Limitations">
            <ul className="space-y-1">
              {LIMITATIONS.map((l) => (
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