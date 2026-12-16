import React from 'react';
import Layout from '../../components/common/Layout';
import {
  PresentationChartLineIcon,
  FingerPrintIcon,
  FolderPlusIcon,
  CheckBadgeIcon,
  BeakerIcon,
  ScaleIcon,
  ShieldCheckIcon,
  UserGroupIcon,
  MapPinIcon,
  BellAlertIcon,
  EyeIcon,
  ClipboardDocumentCheckIcon,
  ClockIcon,
} from '@heroicons/react/24/outline';

const DEMO_EMAILS = [
  { role: 'Super Admin', email: 'superadmin@detectra.com' },
  { role: 'Investigation Officer', email: 'investigation.officer@detectra.com' },
  { role: 'Senior Officer', email: 'senior.officer@detectra.com' },
  { role: 'Super Officer', email: 'super.officer@detectra.com' },
  { role: 'Forensic Officer', email: 'forensic.officer@detectra.com' },
  { role: 'Legal Officer', email: 'legal.officer@detectra.com' },
  { role: 'Court User', email: 'court.user@detectra.com' },
  { role: 'Auditor', email: 'auditor@detectra.com' },
  { role: 'Safety Responder', email: 'safety.responder@detectra.com' },
  { role: 'Women Safety User', email: 'women.user@detectra.com' },
  { role: 'Read-Only Officer', email: 'readonly.officer@detectra.com' },
];

const STEPS = [
  {
    icon: PresentationChartLineIcon,
    title: '1 · Provision the demo accounts',
    body: 'Run node seed-detectra-demo.js (from backend/) once. It creates exactly one account per role under @detectra.com. Passwords are stored only in docs/demo-credentials.local.md (gitignored) — they are never displayed inside the application.',
  },
  {
    icon: FolderPlusIcon,
    title: '2 · Investigation Officer — open a case',
    body: 'Login as investigation.officer@detectra.com. Create a case, attach documents and evidence, then submit the Investigation Report. The case moves to PENDING_REVIEW and a review round opens automatically.',
  },
  {
    icon: CheckBadgeIcon,
    title: '3 · Senior Officer — mandatory supervisory review',
    body: 'Login as senior.officer@detectra.com. Open the Supervisory Approval Queue, review the package, then Approve, Send Back, or Reject. Approve → case APPROVED; send back → case returns UNDER_INVESTIGATION; reject → case REJECTED. This step is mandatory for every submitted investigation.',
  },
  {
    icon: BeakerIcon,
    title: '4 · Conditional specialist reviews (only when requested)',
    body: 'Forensic, Legal, Super and Court steps appear only when the case actively requests them (forensic examination requests; legal.review / super.review / court.review flags). They are conditional — not every case passes through all of them.',
  },
  {
    icon: ShieldCheckIcon,
    title: '5 · Authorized final decision — close / archive',
    body: 'After the staged review, a closing officer performs the readiness-gated decision: close (CLOSED) then archive (ARCHIVED). Closing never happens by AI and never without an authorized staged decision.',
  },
  {
    icon: FingerPrintIcon,
    title: '6 · Auditor — parallel oversight',
    body: 'Login as auditor@detectra.com. Read the audit log, verify audit-chain integrity, and review security alerts. You can Acknowledge or Resolve alerts, but you are not an approval step for any case.',
  },
  {
    icon: UserGroupIcon,
    title: '7 · Super Admin — platform administration',
    body: 'Login as superadmin@detectra.com. Administer users and roles, platform settings and security monitors. Super Admin administers the platform — it is not the first step of any investigation.',
  },
  {
    icon: MapPinIcon,
    title: '8 · Women Safety flow — journey then SOS',
    body: 'Login as women.user@detectra.com. Start a safe journey (live or manual location), check in, and — if needed — raise an SOS or report “I feel unsafe”. A THREAT_REPORT event is created and the response team is alerted.',
  },
  {
    icon: BellAlertIcon,
    title: '9 · Safety Responder — resolve the event',
    body: 'Login as safety.responder@detectra.com. Acknowledge the event, assess it, then Mark Safe and Resolve. The safety flow never auto-creates an investigation case — any case link is explicit and audited.',
  },
  {
    icon: EyeIcon,
    title: '10 · Read-Only Officer — view, never modify',
    body: 'Login as readonly.officer@detectra.com. Browse the same cases, documents, workflow and evidence with view-only access. Any write attempt returns a real 403 from the server.',
  },
  {
    icon: ClipboardDocumentCheckIcon,
    title: '11 · Cross-check the audit trail',
    body: 'Return to the Audit log (auditor) and confirm every step above is recorded — case submission, reviews, decisions, emergency actions, linkCase and alert actions. The audit chain stays valid end to end.',
  },
];

export default function DemoWorkflowGuidePage() {
  return (
    <Layout>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-3 flex-wrap">
          <PresentationChartLineIcon className="w-6 h-6 text-cyan-400" aria-hidden="true" />
          DEMO WORKFLOW GUIDE
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          An 11-step walkthrough of the Detectra workflow using the provisioned demo accounts — no fake credentials, no passwords shown anywhere here.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ClockIcon className="w-3.5 h-3.5" aria-hidden="true" />
            11 roles · exactly one account each
          </span>
          <span className="inline-flex items-center gap-1.5">
            <FingerPrintIcon className="w-3.5 h-3.5" aria-hidden="true" />
            every action is audit-logged
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          {STEPS.map((s) => (
            <div key={s.title} className="detectra-glass-card rounded-xl p-5">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 shrink-0">
                  <s.icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">{s.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">{s.body}</p>
                </div>
              </div>
            </div>
          ))}

          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
            <h3 className="text-sm font-semibold text-amber-300 tracking-tight flex items-center gap-2">
              <ScaleIcon className="w-4 h-4" aria-hidden="true" />
              Before you start
            </h3>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              <li><span className="text-amber-300">→</span> Backend and frontend must be running and seeded (node seed-detectra-demo.js from backend/).</li>
              <li><span className="text-amber-300">→</span> Demo credentials are kept only in <span className="font-mono text-[11px]">docs/demo-credentials.local.md</span> — passwords never appear in the UI.</li>
              <li><span className="text-amber-300">→</span> AI advisory output is advisory only: it can never approve, reject, close, or declare guilt or authenticity.</li>
              <li><span className="text-amber-300">→</span> A safety event never auto-creates an investigation case; a case link is explicit and audited.</li>
            </ul>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight mb-3">Demo accounts — email only</h3>
            <p className="text-[11px] text-slate-500 mb-3">
              One account per role, provisioned from the seed. Email shown; passwords never displayed in-app.
            </p>
            <ul className="space-y-1">
              {DEMO_EMAILS.map((d) => (
                <li key={d.email} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-2.5 py-1.5 text-[11px]">
                  <span className="text-slate-700 dark:text-slate-300">{d.role}</span>
                  <span className="font-mono text-cyan-400 truncate">{d.email}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight mb-2">How this app is structured</h3>
            <ul className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <li><span className="text-slate-700 dark:text-slate-300 font-medium">Investigation flow:</span> IO → Senior → conditional specialist reviews → authorized decision → close/archive.</li>
              <li><span className="text-slate-700 dark:text-slate-300 font-medium">Conditional specialists:</span> Forensic · Legal · Super · Court (only when requested).</li>
              <li><span className="text-slate-700 dark:text-slate-300 font-medium">Safety flow:</span> Women User → Safety Responder → resolved (never auto-case).</li>
              <li><span className="text-slate-700 dark:text-slate-300 font-medium">Parallel oversight:</span> Auditor (read-only) — acknowledge/resolve alerts only.</li>
              <li><span className="text-slate-700 dark:text-slate-300 font-medium">Administration:</span> Super Admin — platform layer, not an investigation step.</li>
              <li><span className="text-slate-700 dark:text-slate-300 font-medium">View-only:</span> Read-Only Officer — four view permissions, zero mutation.</li>
            </ul>
          </div>
        </div>
      </div>
    </Layout>
  );
}