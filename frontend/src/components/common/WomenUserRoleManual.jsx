import React from 'react';
import { ROLE_LABELS } from './WorkflowChainBanner';

const ROLE_PILL = {
  WOMEN_USER: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
  SAFETY_RESPONDER: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

const ACTIVE_STATUSES = ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'];
const JOURNEY_ACTIVE = ['ACTIVE', 'ON_TRACK', 'DELAYED', 'USER_FEELS_UNSAFE', 'CHECKED_IN'];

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

export default function WomenUserRoleManual({ events = [], journeys = [] }) {
  const activeEvents = events.filter((e) => ACTIVE_STATUSES.includes(e.status)).length;
  const activeJourneys = journeys.filter((j) => JOURNEY_ACTIVE.includes(j.status)).length;
  const completedJourneys = journeys.filter((j) => j.status === 'COMPLETED').length;
  const pendingResponse = events.some((e) => ['TRIGGERED', 'CONFIRMED'].includes(e.status));

  return (
    <section className="detectra-glass-card rounded-xl p-5 mb-6" aria-label="Role manual — Women Safety User">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Role Manual — Women Safety User</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Personal safety features — this is not an investigation, and your records are not pushed into case work.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-full border border-rose-400/40 bg-rose-400/10 px-2 py-0.5 text-[10px] font-semibold text-rose-200">SAFETY FLOW</span>
          <span className="inline-flex items-center rounded-full border border-slate-600/60 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">OWN-ONLY SCOPE</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-4">
          <Block title="Who am I?">
            <p className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-rose-200">Women Safety User</span> — your account is journey- and event-owner scoped: you see your own safety records, nothing else.
            </p>
          </Block>
          <Block title="My purpose">
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Raise emergencies, track safe journeys with check-ins, and manage your emergency contacts — so the response team can act when you need it.
            </p>
          </Block>
          <Block title="Who comes before me?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              No investigation predecessor — the safety flow starts with <span className="text-rose-200 font-medium">your own choice</span> to start a journey or raise an SOS. It is not part of the case pipeline.
            </p>
          </Block>
          <Block title="Who responds to me?">
            <div className="flex items-center flex-wrap gap-2">
              <RolePill role="WOMEN_USER" highlight />
              <span className="text-slate-500">→</span>
              <RolePill role="SAFETY_RESPONDER" />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              A Safety Responder acknowledges your event and drives it to a resolution. Response happens inside Detectra — no automatic police dispatch exists.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="My safety flow">
            <Flow steps={['Start Safe Journey', 'Live or Manual Location', 'Journey Active', 'On Track / I Feel Unsafe / SOS', 'Safety Responder', 'Completion / Resolution']} />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Journey statuses: ACTIVE → ON_TRACK / DELAYED / USER_FEELS_UNSAFE / CHECKED_IN → COMPLETED (or ABORTED / MISSED_CHECK_IN). Location modes: LIVE_LOCATION or MANUAL_LOCATION.
            </p>
          </Block>

          <Block title="What can I do?">
            <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
              <li><span className="text-emerald-400">✓</span> Start a safe journey with auto check-in cadence (5–120 min)</li>
              <li><span className="text-emerald-400">✓</span> Check in manually or automatically; your route can be flagged DELAYED</li>
              <li><span className="text-emerald-400">✓</span> Raise SOS / silent SOS / voice SOS (EMERGENCY_TRIGGER)</li>
              <li><span className="text-emerald-400">✓</span> Report “I feel unsafe” — creates a THREAT_REPORT event + journey USER_FEELS_UNSAFE</li>
              <li><span className="text-emerald-400">✓</span> Share your live location on an event; complete or abort your journey</li>
              <li><span className="text-emerald-400">✓</span> Manage your emergency contacts (EMERGENCY_CONTACTS_MANAGE)</li>
            </ul>
          </Block>

          <Block title="What happens after SOS / I feel unsafe?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Your event appears as <span className="text-rose-300">TRIGGERED</span> for the response team (event owner = you). The responder chain acknowledges, assesses and resolves it. A case is only created if a responder explicitly links one — never automatically.
            </p>
          </Block>

          <Block title="What happens after journey completion?">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              The journey closes as <span className="text-emerald-300">COMPLETED</span> (or <span className="text-slate-700 dark:text-slate-300">ABORTED</span>) — it does not become a police case or an investigation, and it does not enter the case pipeline on its own.
            </p>
          </Block>
        </div>

        <div className="space-y-4">
          <Block title="Who should login next?" tone="text-cyan-300">
            {pendingResponse ? (
              <p className="text-[11px] text-slate-700 dark:text-slate-300">
                You have an event still <span className="text-rose-300">waiting to be acknowledged</span> — the Safety Responder should take it next. Keep watch on its status here.
              </p>
            ) : activeEvents > 0 || activeJourneys > 0 ? (
              <p className="text-[11px] text-slate-700 dark:text-slate-300">
                <span className="text-cyan-400">{activeEvents}</span> active event(s) and <span className="text-cyan-400">{activeJourneys}</span> journey(s) in progress — the response team proceeds; you keep checking in.
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">Nothing active. When you start a journey or raise an SOS, the Safety Responder takes over. You are the only one who decides when to start.</p>
            )}
            <p className="mt-1.5 border-t border-slate-200 dark:border-slate-800 pt-1.5 text-[10px] text-slate-600">
              {completedJourneys} completed journey(s) in your history · {events.length} event(s) on record.
            </p>
          </Block>

          <Block title="My Access">
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-emerald-400">✓</span> safety.journey_track · safety.emergency_trigger · safety.emergency_contacts</li>
              <li><span className="text-emerald-400">✓</span> safety.emergency_view — own events only (owner-scoped)</li>
              <li><span className="text-emerald-400">✓</span> safety.view — your journey / event dashboard</li>
              <li><span className="text-emerald-400">✓</span> cases.view · documents.view · documents.upload · evidence.view · evidence.create</li>
              <li><span className="text-emerald-400">✓</span> Clearance: NORMAL (CLEARANCE 0)</li>
            </ul>
          </Block>

          <Block title="My Limitations">
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-rose-400">✕</span> Only your own journeys and events are visible</li>
              <li><span className="text-rose-400">✕</span> No responder assignment, priority override, resolve or case-link powers</li>
              <li><span className="text-rose-400">✕</span> No police dispatch; no automatic case creation from your safety activity</li>
              <li><span className="text-rose-400">✕</span> No case workflow actions (review / approve / close / archive)</li>
            </ul>
          </Block>
        </div>
      </div>
    </section>
  );
}