import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import StatusBadge from '../../components/common/StatusBadge';
import useAuth from '../../hooks/useAuth';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import evidenceService from '../../services/evidence.service';
import workflowService from '../../services/workflow.service';
import legalReviewService from '../../services/legalReview.service';
import { describeApiError } from '../../utils/requestErrors';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import LegalRoleManual from '../../components/common/LegalRoleManual';
import {
  ArrowPathIcon,
  CpuChipIcon,
  ScaleIcon,
  ShieldCheckIcon,
  ShieldExclamationIcon,
  LockClosedIcon,
  DocumentTextIcon,
  ChartBarIcon,
  FolderOpenIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  ArrowRightIcon,
  ExclamationTriangleIcon,
  CheckBadgeIcon,
  ArrowsRightLeftIcon,
  CubeIcon,
  DocumentCheckIcon,
  BriefcaseIcon,
  ArrowUpOnSquareIcon,
} from '@heroicons/react/24/outline';

const WORKFLOW_STATUS_META = {
  NOT_STARTED: { label: 'Not Started', color: '#64748b' },
  IN_PROGRESS: { label: 'In Progress', color: '#3b82f6' },
  WAITING_APPROVAL: { label: 'Waiting Approval', color: '#f59e0b' },
  SENT_BACK: { label: 'Sent Back', color: '#a855f7' },
  CORRECTION_REQUIRED: { label: 'Correction Required', color: '#ef4444' },
  REJECTED: { label: 'Rejected', color: '#fb7185' },
  APPROVED: { label: 'Approved', color: '#10b981' },
  COMPLETED: { label: 'Completed', color: '#14b8a6' },
  CANCELLED: { label: 'Cancelled', color: '#475569' },
};

const INTEGRITY_META = {
  NEVER_CHECKED: { label: 'Never Checked', color: '#94a3b8', border: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' },
  INTACT: { label: 'Intact', color: '#34d399', border: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  MISMATCH: { label: 'Mismatch', color: '#ef4444', border: 'border-red-500/30 bg-red-500/10 text-red-300' },
  FILE_MISSING: { label: 'File Missing', color: '#ef4444', border: 'border-red-500/30 bg-red-500/10 text-red-300' },
};

const SENSITIVITY_META = {
  NORMAL: { label: 'Normal', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  CONFIDENTIAL: { label: 'Confidential', badge: 'border-blue-500/40 bg-blue-500/10 text-blue-300' },
  SENSITIVE: { label: 'Sensitive', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  HIGHLY_CLASSIFIED: { label: 'Highly Classified', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
};

const WORKFLOW_ACTIONS_META = {
  APPROVE: { label: 'Approve', badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  REJECT: { label: 'Reject', badge: 'border-red-500/30 bg-red-500/10 text-red-300' },
  SEND_BACK: { label: 'Send Back', badge: 'border-violet-500/30 bg-violet-500/10 text-violet-300' },
  REQUEST_CORRECTION: { label: 'Request Correction', badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
};

const LEGAL_REVIEW_STATUS_META = {
  PENDING: { label: 'Pending', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  APPROVED: { label: 'Approved', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  SENT_BACK: { label: 'Sent Back', badge: 'border-violet-500/40 bg-violet-500/10 text-violet-300' },
  REJECTED: { label: 'Rejected', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
};

const caseRef = (x) => {
  if (!x) return '—';
  if (typeof x === 'object') return x.caseNumber || x.title || x._id || '—';
  return x;
};

function cut(s, n) { return s && s.length > n ? s.slice(0, n) + '…' : s || ''; }
function timeAgo(d) {
  if (!d) return '—';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function attentionTime() { return new Date().toISOString(); }
function label(v) { return v ? v.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : '—'; }
function RowLink({ to, children }) {
  return <Link to={to} className="inline-flex items-center gap-1 rounded-md border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors">{children}</Link>;
}
function SectionLink({ to, children }) {
  return <Link to={to} className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors">{children} <ArrowRightIcon className="w-3 h-3" /></Link>;
}

function GlassCard({ title, icon: Icon, children, action, className = '' }) {
  return (
    <section className={`detectra-glass-card rounded-xl p-5 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="w-4.5 h-4.5 text-amber-400" />}
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function StatTile({ label: tileLabel, value, icon: Icon, tone = 'amber', subtext }) {
  const tones = {
    amber: { iconBg: 'bg-amber-500/10 text-amber-400', border: 'border-amber-500/20' },
    blue: { iconBg: 'bg-blue-500/10 text-blue-400', border: 'border-blue-500/20' },
    emerald: { iconBg: 'bg-emerald-500/10 text-emerald-400', border: 'border-emerald-500/20' },
    red: { iconBg: 'bg-red-500/10 text-red-400', border: 'border-red-500/20' },
    violet: { iconBg: 'bg-violet-500/10 text-violet-400', border: 'border-violet-500/20' },
    indigo: { iconBg: 'bg-indigo-500/10 text-indigo-400', border: 'border-indigo-500/20' },
    slate: { iconBg: 'bg-slate-500/10 text-slate-600 dark:text-slate-400', border: 'border-slate-500/20' },
  };
  const t = tones[tone] || tones.amber;
  return (
    <div className={`detectra-glass-card rounded-lg p-4 border ${t.border}`}>
      <div className="flex items-center justify-between mb-2">
        <div className={`p-1.5 rounded-lg ${t.iconBg}`}><Icon className="w-4 h-4" aria-hidden="true" /></div>
      </div>
      <p className="text-2xl font-bold text-slate-900 dark:text-slate-50 leading-none">{value}</p>
      <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">{tileLabel}</p>
      {subtext && <p className="mt-0.5 text-[11px] text-slate-500">{subtext}</p>}
    </div>
  );
}

function HealthIndicator({ label: hLabel, state, sub }) {
  const stateConfig = {
    ONLINE: { dot: 'bg-emerald-400', badge: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
    DEGRADED: { dot: 'bg-amber-400', badge: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
    OFFLINE: { dot: 'bg-red-400', badge: 'text-red-300 border-red-500/30 bg-red-500/10' },
    UNKNOWN: { dot: 'bg-slate-400', badge: 'text-slate-700 dark:text-slate-300 border-slate-500/30 bg-slate-500/10' },
  };
  const s = stateConfig[state] || stateConfig.UNKNOWN;
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full ${s.dot}`} aria-hidden="true" />
        <span className="text-xs text-slate-700 dark:text-slate-300">{hLabel}</span>
      </div>
      <div className="flex flex-col items-end">
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${s.badge}`}>{state}</span>
        {sub && <span className="text-[10px] text-slate-500 mt-0.5">{sub}</span>}
      </div>
    </div>
  );
}

function StatusStackedBar({ items, total, labelId }) {
  const safeTotal = total || 1;
  return (
    <div className="w-full">
      <div className="flex rounded-full overflow-hidden h-2 bg-slate-100 dark:bg-slate-800" aria-label={`${labelId || 'Distribution'} distribution`}>
        {items.map(({ key, count, color }) => (
          <div key={key} title={`${key}: ${count}`} style={{ width: `${(count / safeTotal) * 100}%`, backgroundColor: count > 0 ? color : 'transparent' }} />
        ))}
      </div>
    </div>
  );
}

function SensitivityBadge({ level }) {
  const meta = SENSITIVITY_META[level] || { label: label(level), badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300' };
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>{meta.label}</span>;
}

function IntegrityBadge({ status }) {
  const meta = INTEGRITY_META[status] || INTEGRITY_META.NEVER_CHECKED;
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.border}`}>{meta.label}</span>;
}

function WorkflowStatusBadge({ status }) {
  const meta = WORKFLOW_STATUS_META[status] || { label: status, color: '#64748b' };
  return <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold text-slate-800 dark:text-slate-200" style={{ borderColor: `${meta.color}40`, backgroundColor: `${meta.color}1a` }}>{meta.label}</span>;
}

function SectionSkeleton() {
  return <div className="detectra-glass-card rounded-xl p-5 animate-pulse"><div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-1/3 mb-3" /><div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-full mb-2" /><div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-2/3" /></div>;
}

function EmptyState({ message }) {
  return <div className="text-sm text-slate-500 py-3 italic">{message}</div>;
}

function SectionError({ message, onRetry }) {
  return (
    <div className="text-center py-6">
      <p className="text-sm text-red-400 mb-2">{describeApiError ? describeApiError(message) : String(message)}</p>
      {onRetry && <button onClick={onRetry} className="text-xs text-amber-400 hover:text-amber-300 border border-amber-500/30 rounded px-2 py-1">Retry</button>}
    </div>
  );
}

export default function LegalOfficerDashboard() {
  const { hasPermission, user } = useAuth();
  const [now, setNow] = useState(new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);

  const [cases, setCases] = useState(null);
  const [casesError, setCasesError] = useState(null);
  const [docs, setDocs] = useState(null);
  const [docsError, setDocsError] = useState(null);
  const [wfStats, setWfStats] = useState(null);
  const [wfError, setWfError] = useState(null);
  const [wfPending, setWfPending] = useState(null);
  const [wfQueueError, setWfQueueError] = useState(null);
  const [legalQueue, setLegalQueue] = useState(null);
  const [legalQueueError, setLegalQueueError] = useState(null);
  const [evDashboard, setEvDashboard] = useState(null);
  const [evError, setEvError] = useState(null);
  const [evidence, setEvidence] = useState(null);
  const [evidenceError, setEvidenceError] = useState(null);
  const [health, setHealth] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);

  const aiOnline = aiHealth?.state === 'ONLINE';
  const aiDegraded = aiHealth?.state === 'DEGRADED';

  const systemOverall = useMemo(() => {
    if (!health) return 'Checking…';
    if (!aiOnline && !aiDegraded) return 'AI Offline';
    if (aiDegraded) return 'AI Degraded';
    return 'All Systems Operational';
  }, [health, aiOnline, aiDegraded]);

  useEffect(() => { const id = setInterval(() => setNow(new Date()), 10000); return () => clearInterval(id); }, []);

  const loadCases = useCallback(async () => {
    try { const r = await caseService.getAll({ limit: 50, sortBy: '-updatedAt' }); setCases(r.data.data || null); setCasesError(null); } catch (e) { setCasesError(e); }
  }, []);
  const loadDocs = useCallback(async () => {
    try { const r = await documentService.getAll({ limit: 50, sortBy: '-uploadedAt' }); setDocs(r.data.data || null); setDocsError(null); } catch (e) { setDocsError(e); }
  }, []);
  const loadWorkflowStats = useCallback(async () => {
    try { const r = await workflowService.getStats(); setWfStats(r.data.data || null); setWfError(null); } catch (e) { setWfError(e); }
  }, []);
  const loadWorkflowPending = useCallback(async () => {
    try { const r = await workflowService.listPending({ limit: 50 }); setWfPending(r.data.data || null); setWfQueueError(null); } catch (e) { setWfQueueError(e); }
  }, []);
  const loadLegalQueue = useCallback(async () => {
    try { const r = await legalReviewService.list({ limit: 50 }); setLegalQueue(r.data.data || null); setLegalQueueError(null); } catch (e) { setLegalQueueError(e); }
  }, []);
  const loadEvidenceDashboard = useCallback(async () => {
    try { const r = await evidenceService.getDashboard(); setEvDashboard(r.data.data?.summary || null); setEvError(null); } catch (e) { setEvError(e); }
  }, []);
  const loadEvidence = useCallback(async () => {
    try { const r = await evidenceService.getAll({ limit: 50, sortBy: '-updatedAt' }); setEvidence(r.data.data || null); setEvidenceError(null); } catch (e) { setEvidenceError(e); }
  }, []);
  const loadHealth = useCallback(async () => {
    const base = (process.env.REACT_APP_API_URL || 'http://localhost:5005/api/v1').replace(/\/api\/v1\/?$/, '');
    try {
      const res = await fetch(`${base}/health`);
      const body = await res.json().catch(() => ({}));
      const dbOk = body?.database?.status === 'connected';
      const firebaseOk = body?.firebase?.initialized === true;
      setHealth({
        backend: res.ok ? 'ONLINE' : 'DEGRADED',
        database: dbOk ? 'ONLINE' : 'OFFLINE',
        authentication: firebaseOk ? 'ONLINE' : 'DEGRADED',
        uptime: body?.uptime,
      });
    } catch {
      setHealth({ backend: 'OFFLINE', database: 'UNKNOWN', authentication: 'UNKNOWN', uptime: null });
    }
  }, []);
  const loadAiHealth = useCallback(async () => {
    const aiUrl = process.env.REACT_APP_AI_SERVICE_URL || 'http://localhost:5001';
    try {
      const res = await fetch(`${aiUrl}/health`);
      if (!res.ok) throw new Error('non-ok');
      const body = await res.json().catch(() => ({}));
      const status = body?.status || (res.ok ? 'ok' : 'unavailable');
      setAiHealth({ state: status === 'ok' ? 'ONLINE' : status === 'degraded' ? 'DEGRADED' : 'OFFLINE', raw: status });
    } catch {
      setAiHealth({ state: 'OFFLINE', raw: 'unavailable' });
    }
  }, []);

  const loadData = useCallback(() => {
    setRefreshing(true);
    Promise.all([loadCases(), loadDocs(), loadWorkflowStats(), loadWorkflowPending(), loadLegalQueue(), loadEvidenceDashboard(), loadEvidence(), loadHealth(), loadAiHealth()]).finally(() => {
      setShowSkeleton(false);
      setRefreshing(false);
    });
  }, [loadCases, loadDocs, loadWorkflowStats, loadWorkflowPending, loadLegalQueue, loadEvidenceDashboard, loadEvidence, loadHealth, loadAiHealth]);

  useEffect(() => { loadData(); }, [loadData]);

  const casesList = useMemo(() => (cases?.cases || []), [cases]);
  const docsList = useMemo(() => (docs?.documents || []), [docs]);
  const pendingWorkflows = useMemo(() => (wfPending?.instances || []), [wfPending]);
  const legalItems = useMemo(() => (legalQueue?.items || []), [legalQueue]);
  const evidenceList = useMemo(() => (evidence?.evidence || []), [evidence]);
  const wfStatusCounts = useMemo(() => (wfStats?.statusCounts || {}), [wfStats]);
  const wfTotal = useMemo(() => (wfStats?.total || 0), [wfStats]);

  const docsNeedingReview = useMemo(() => docsList.filter((d) => d.status === 'PENDING_REVIEW'), [docsList]);
  const correctedDocs = useMemo(() => docsList.filter((d) => d.status === 'CORRECTION_REQUIRED' || d.status === 'REJECTED'), [docsList]);
  const approvedDocs = useMemo(() => docsList.filter((d) => d.status === 'VERIFIED'), [docsList]);
  const confidentialDocs = useMemo(() => docsList.filter((d) => d.sensitivity === 'CONFIDENTIAL').length, [docsList]);
  const highPriorityCases = useMemo(() => casesList.filter((c) => c.priority === 'HIGH' || c.priority === 'CRITICAL').length, [casesList]);

  const attentionItems = useMemo(() => {
    const items = [];
    if (legalItems.length > 0) items.push({ label: `${legalItems.length} case(s) flagged for conditional legal review`, tone: 'amber', icon: ScaleIcon, to: '/cases', time: attentionTime() });
    if (pendingWorkflows.length > 0) items.push({ label: `${pendingWorkflows.length} legal workflow action(s) awaiting your decision`, tone: 'amber', icon: ArrowsRightLeftIcon, to: '/workflow', time: attentionTime() });
    if (docsNeedingReview.length > 0) items.push({ label: `${docsNeedingReview.length} document(s) awaiting legal review`, tone: 'amber', icon: DocumentTextIcon, to: '/documents', time: attentionTime() });
    if (correctedDocs.length > 0) items.push({ label: `${correctedDocs.length} document(s) require correction`, tone: 'red', icon: ShieldExclamationIcon, to: '/documents', time: attentionTime() });
    if (evDashboard && evDashboard.integrityIssues > 0) items.push({ label: `${evDashboard.integrityIssues} evidence item(s) flagged with integrity issues`, tone: 'red', icon: ShieldExclamationIcon, to: '/evidence', time: attentionTime() });
    if (highPriorityCases > 0) items.push({ label: `${highPriorityCases} high priority case(s) in legal scope`, tone: 'blue', icon: ExclamationTriangleIcon, to: '/cases', time: attentionTime() });
    return items;
  }, [legalItems, pendingWorkflows, docsNeedingReview, correctedDocs, evDashboard, highPriorityCases]);

  const recentActivity = useMemo(() => {
    const items = [];
    casesList.forEach((c) => items.push({ kind: 'case', text: `${c.caseNumber}: ${cut(c.title, 44)}`, sub: `${label(c.status)} · ${c.type ? label(c.type) : 'Case'}`, to: `/cases/${c._id}`, time: c.updatedAt || c.createdAt }));
    docsList.forEach((d) => items.push({ kind: 'doc', text: `${d.documentNumber}: ${cut(d.title, 44)}`, sub: label(d.status), to: '/documents', time: d.uploadedAt || d.updatedAt }));
    pendingWorkflows.forEach((w) => items.push({ kind: 'wf', text: `${w.definitionName}`, sub: `${label(w.status)} · ${caseRef(w.entity)}`, to: '/workflow', time: w.updatedAt || w.submittedAt || w.createdAt }));
    evidenceList.forEach((e) => items.push({ kind: 'evidence', text: `${e.evidenceNumber}: ${cut(e.title, 44)}`, sub: label(e.status), to: '/evidence', time: e.updatedAt || e.createdAt }));
    return items.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0)).slice(0, 9);
  }, [casesList, docsList, pendingWorkflows, evidenceList]);

  const workflowDistribution = useMemo(() => {
    const keys = Object.keys(WORKFLOW_STATUS_META);
    return keys.map((k) => ({ key: k, count: wfStatusCounts[k] || 0, color: WORKFLOW_STATUS_META[k].color }));
  }, [wfStatusCounts]);

  const canSearch = hasPermission('cases.view');
  const canAi = hasPermission('documents.verify');

  const STAT_TILES = [
    { label: 'Legal Workflows Awaiting Action', value: pendingWorkflows.length, icon: ArrowsRightLeftIcon, tone: 'amber', subtext: pendingWorkflows.length > 0 ? 'Decision required by Legal' : 'Queue clear' },
    { label: 'Cases in Legal Scope', value: casesList.length, icon: FolderOpenIcon, tone: 'indigo', subtext: `${highPriorityCases} high priority` },
    { label: 'Documents Awaiting Legal Review', value: docsNeedingReview.length, icon: DocumentTextIcon, tone: 'amber', subtext: docsNeedingReview.length > 0 ? 'Pending review' : 'None pending' },
    { label: 'Approved Legal Documents', value: approvedDocs.length, icon: CheckBadgeIcon, tone: 'emerald', subtext: 'Verified in scope' },
    { label: 'Evidence Related to Legal Scope', value: evDashboard ? evDashboard.total : '—', icon: CubeIcon, tone: 'violet', subtext: evDashboard ? `${evDashboard.sealed} sealed · ${evDashboard.released} released` : null },
    { label: 'Workflow Health', value: systemOverall, icon: ChartBarIcon, tone: 'slate', subtext: `${wfTotal} active workflow(s) in scope` },
  ];

  const RELATIONSHIP_STEPS = [
    { label: 'Case', icon: FolderOpenIcon },
    { label: 'Documents', icon: DocumentTextIcon },
    { label: 'Evidence', icon: CubeIcon },
    { label: 'Forensic Reports', icon: ShieldCheckIcon },
    { label: 'Legal Review', icon: ScaleIcon },
    { label: 'Workflow', icon: ArrowsRightLeftIcon },
    { label: 'Court Prep', icon: BriefcaseIcon },
  ];

  const QUICK_ACTIONS = [
    { label: 'Review Cases', desc: 'View authorized case records and filings', icon: FolderOpenIcon, to: '/cases', permission: 'cases.view' },
    { label: 'Review Documents', desc: 'Legal documents awaiting review', icon: DocumentTextIcon, to: '/documents', permission: 'documents.view' },
    { label: 'Legal Workflow', desc: 'Approve, send back or reject submissions', icon: ArrowsRightLeftIcon, to: '/workflow', permission: 'workflow.view' },
    { label: 'Search Records', desc: 'Search cases, documents and evidence', icon: MagnifyingGlassIcon, to: '/search', permission: 'cases.view' },
    { label: 'AI Assistant', desc: 'Advisory document intelligence', icon: CpuChipIcon, to: '/ai-analysis', permission: 'documents.verify' },
    { label: 'Safety Escalations', desc: 'Legal follow-up on safety escalations', icon: ArrowUpOnSquareIcon, to: '/safety/escalations' },
  ].filter((a) => !a.permission || hasPermission(a.permission));

  if (showSkeleton) {
    return (
      <Layout>
        <div className="max-w-7xl mx-auto px-4 lg:px-8 pt-6 pb-10">
          <div className="h-8 bg-slate-100 dark:bg-slate-800 rounded w-2/3 mb-3 animate-pulse" />
          <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-1/2 mb-6 animate-pulse" />
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
            {[...Array(6)].map((_, i) => <SectionSkeleton key={i} />)}
          </div>
          <SectionSkeleton />
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="max-w-7xl mx-auto px-4 lg:px-8 pt-6 pb-10">
        <Reveal>
          <header className="detectra-glass-card rounded-xl px-6 py-5 mb-6 border-l-4 border-l-amber-500/70">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/25">
                  <ScaleIcon className="w-7 h-7 text-amber-400" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-3">
                    Legal Command
                    <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">LEGAL OFFICER</span>
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">Legal Review & Case Preparation</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right hidden md:block">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">Signed in</p>
                  <p className="text-xs text-slate-700 dark:text-slate-300">{user?.name || user?.email || ''}</p>
                </div>
                <div className="text-right hidden sm:block">
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">Watch</p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 tabular-nums">{now.toLocaleDateString()} · {now.toLocaleTimeString()}</p>
                </div>
                <button
                  onClick={loadData}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition-colors"
                  aria-label="Refresh dashboard data"
                >
                  <ArrowPathIcon className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
            </div>
            <WorkflowChainBanner
              chain={['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'LEGAL_OFFICER', 'SUPER_OFFICER', 'COURT_USER']}
              note="Legal review is conditional — an officer escalates the case, then you approve, send back or reject it. You never modify case status beyond your review decision."
            />
          </header>
        </Reveal>

        <Reveal delay={80}>
          <section className="mb-6" aria-label="System status">
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                <span className={`w-2 h-2 rounded-full ${health?.backend === 'ONLINE' ? 'bg-emerald-400' : health?.backend === 'OFFLINE' ? 'bg-red-400' : 'bg-amber-400'}`} aria-hidden="true" />
                Backend {health?.backend || 'Checking…'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                <span className={`w-2 h-2 rounded-full ${health?.database === 'ONLINE' ? 'bg-emerald-400' : health?.database === 'OFFLINE' ? 'bg-red-400' : 'bg-slate-400'}`} aria-hidden="true" />
                Database {health?.database || 'Checking…'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                <span className={`w-2 h-2 rounded-full ${health?.authentication === 'ONLINE' ? 'bg-emerald-400' : health?.authentication === 'OFFLINE' ? 'bg-red-400' : 'bg-amber-400'}`} aria-hidden="true" />
                Authentication {health?.authentication || 'Checking…'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                <span className={`w-2 h-2 rounded-full ${aiOnline ? 'bg-emerald-400' : aiDegraded ? 'bg-amber-400' : 'bg-red-400'}`} aria-hidden="true" />
                AI Assistant {aiOnline ? 'Online' : aiDegraded ? 'Degraded' : 'Offline'}
              </span>
            </div>
          </section>
        </Reveal>

        <Reveal>
          <LegalRoleManual casesItems={casesList} legalItems={legalItems} />
        </Reveal>

        <Reveal delay={120}>
          <GlassCard title="Requires Attention" icon={ExclamationTriangleIcon} action={attentionItems.length > 0 ? <SectionLink to="/workflow">Review</SectionLink> : undefined} className={`mb-6 ${attentionItems.length > 0 ? '!border-amber-500/40' : ''}`}>
            {attentionItems.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">Nothing requires legal action right now.</p>
            ) : (
              <ul className="space-y-2">
                {attentionItems.map((item, i) => (
                  <li key={i}>
                    <Link to={item.to} className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300 hover:text-amber-300 transition-colors">
                      <item.icon className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                      <span className="ml-auto text-[10px] text-slate-500 shrink-0">{timeAgo(item.time)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
          {STAT_TILES.map((tile) => (
            <StatTile key={tile.label} label={tile.label} value={tile.value} icon={tile.icon} tone={tile.tone} subtext={tile.subtext} />
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-8">
          <Reveal delay={140} className="lg:col-span-3">
            <GlassCard title="Case to Court Preparation" icon={ScaleIcon}>
              <div className="flex flex-wrap items-center gap-2">
                {RELATIONSHIP_STEPS.map((step, i) => (
                  <React.Fragment key={step.label}>
                    <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5">
                      <step.icon className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">{step.label}</span>
                    </div>
                    {i < RELATIONSHIP_STEPS.length - 1 && <ArrowRightIcon className="w-3 h-3 text-slate-600" aria-hidden="true" />}
                  </React.Fragment>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 mt-3">
                Case materials flow through legal review and the workflow engine into court preparation. Only records this role is cleared to see are shown; every step is enforced by backend authorization.
              </p>
            </GlassCard>
          </Reveal>

          <Reveal delay={180} className="lg:col-span-2">
            <GlassCard title="Legal Workflow Status" icon={ChartBarIcon} action={<SectionLink to="/workflow">Open Workflow</SectionLink>}>
              {wfError ? (
                <SectionError message={wfError} onRetry={loadWorkflowStats} />
              ) : (
                <>
                  <StatusStackedBar items={workflowDistribution} total={wfTotal} labelId="Workflow" />
                  <div className="grid grid-cols-3 gap-2 mt-3">
                    {workflowDistribution.filter((b) => b.count > 0).map((b) => (
                      <div key={b.key} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                        <p className="text-base font-bold text-slate-900 dark:text-slate-100">{b.count}</p>
                        <p className="text-[10px] text-slate-500">{WORKFLOW_STATUS_META[b.key]?.label || b.key}</p>
                      </div>
                    ))}
                    {workflowDistribution.every((b) => b.count === 0) && (
                      <p className="col-span-3 text-xs text-slate-500 italic">No active workflows in scope yet.</p>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-3">
                    {wfTotal} active workflow(s) within case scope for this role. SENSITIVE and HIGHLY_CLASSIFIED records are excluded by clearance.
                  </p>
                </>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <Reveal delay={200}>
          <GlassCard title="Legal Review Queue" icon={ArrowsRightLeftIcon} action={<SectionLink to="/workflow">Open Workflow Module</SectionLink>} className="mb-8">
            {wfQueueError && docsError ? (
              <SectionError message={wfQueueError || docsError} onRetry={loadData} />
            ) : pendingWorkflows.length === 0 && docsNeedingReview.length === 0 ? (
              <EmptyState message="No submissions currently waiting on a legal decision." />
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full min-w-[760px] text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="pb-2 pr-3">Reference</th>
                      <th className="pb-2 pr-3">Submission</th>
                      <th className="pb-2 pr-3">Source</th>
                      <th className="pb-2 pr-3">Case</th>
                      <th className="pb-2 pr-3">Sensitivity</th>
                      <th className="pb-2 pr-3">Stage</th>
                      <th className="pb-2 pr-3">Updated</th>
                      <th className="pb-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingWorkflows.map((w) => (
                      <tr key={w._id} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-amber-300">{cut(w.workflowId || w._id, 13)}</td>
                        <td className="py-2.5 pr-3">{cut(w.definitionName, 30)}</td>
                        <td className="py-2.5 pr-3"><WorkflowStatusBadge status={w.status} /></td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{caseRef(w.entity) || caseRef(w.caseId)}</td>
                        <td className="py-2.5 pr-3"><SensitivityBadge level="CONFIDENTIAL" /></td>
                        <td className="py-2.5 pr-3">Step {w.currentStepNumber || '—'}</td>
                        <td className="py-2.5 pr-3 text-slate-500">{timeAgo(w.updatedAt || w.submittedAt)}</td>
                        <td className="py-2.5">
                          <div className="flex gap-1.5">
                            <RowLink to="/workflow">Workflow</RowLink>
                            <RowLink to={`/cases/${w.caseId}`}>Case</RowLink>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {docsNeedingReview.map((d) => (
                      <tr key={d._id} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{d.documentNumber}</td>
                        <td className="py-2.5 pr-3">{cut(d.title, 30)}</td>
                        <td className="py-2.5 pr-3"><span className="inline-flex items-center rounded-full border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-slate-800 dark:text-slate-200">Document</span></td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{caseRef(d.caseId) || caseRef(d.case)}</td>
                        <td className="py-2.5 pr-3"><SensitivityBadge level={d.sensitivity} /></td>
                        <td className="py-2.5 pr-3">{label(d.status)}</td>
                        <td className="py-2.5 pr-3 text-slate-500">{timeAgo(d.uploadedAt || d.updatedAt)}</td>
                        <td className="py-2.5"><RowLink to="/documents">Details</RowLink></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </Reveal>

        <Reveal delay={210}>
          <GlassCard title="Conditional Legal Review Queue" icon={ScaleIcon} action={legalItems.length > 0 ? <SectionLink to="/cases">Open Cases</SectionLink> : undefined} className="mb-8">
            {legalQueueError ? (
              <SectionError message={legalQueueError} onRetry={loadLegalQueue} />
            ) : legalItems.length === 0 ? (
              <EmptyState message="No cases have been flagged for legal review. Legal review is conditional: officers explicitly request it with a reason — it is never triggered automatically by sensitivity, document type, or AI signals." />
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full min-w-[760px] text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="pb-2 pr-3">Case</th>
                      <th className="pb-2 pr-3">Sensitivity</th>
                      <th className="pb-2 pr-3">Status</th>
                      <th className="pb-2 pr-3">Request Reason</th>
                      <th className="pb-2 pr-3">Requested At</th>
                      <th className="pb-2 pr-3">Round</th>
                      <th className="pb-2">Review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {legalItems.map((item) => (
                      <tr key={item._id} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                        <td className="py-2.5 pr-3">
                          <Link to={`/cases/${item._id}`} className="hover:text-amber-300 transition-colors">
                            <span className="block font-mono text-[11px] text-amber-300">{item.caseNumber}</span>
                            <span className="text-slate-600 dark:text-slate-400">{cut(item.title, 36)}</span>
                          </Link>
                        </td>
                        <td className="py-2.5 pr-3"><SensitivityBadge level={item.sensitivity} /></td>
                        <td className="py-2.5 pr-3"><StatusBadge status={item.status} /></td>
                        <td className="py-2.5 pr-3 text-[11px] text-slate-600 dark:text-slate-400">{cut(item.legalReviewReason, 48)}</td>
                        <td className="py-2.5 pr-3 text-slate-500">{timeAgo(item.requestedAt)}</td>
                        <td className="py-2.5 pr-3">
                          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${LEGAL_REVIEW_STATUS_META[item.roundStatus]?.badge || 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300'}`}>
                            R{item.round} · {LEGAL_REVIEW_STATUS_META[item.roundStatus]?.label || label(item.roundStatus)}
                          </span>
                        </td>
                        <td className="py-2.5">{item.eligible ? <RowLink to={`/cases/${item._id}`}>Review</RowLink> : <span className="text-[10px] text-slate-500" title="This officer requested the review and cannot decide it (separation of duties)">Self-requested</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-3">
              Only cases an officer explicitly requested for legal review, pending a decision and within this legal team, appear here. Approval never closes or archives a case.
            </p>
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={220}>
            <GlassCard title="Legal Case Review" icon={FolderOpenIcon} action={<SectionLink to="/cases">All Cases</SectionLink>}>
              {casesError ? (
                <SectionError message={casesError} onRetry={loadCases} />
              ) : casesList.length === 0 ? (
                <EmptyState message="No cases are currently assigned within legal scope." />
              ) : (
                <div className="space-y-3">
                  {casesList.map((c) => (
                    <Link key={c._id} to={`/cases/${c._id}`} className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-4 hover:border-amber-500/30 transition-colors">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="font-mono text-[11px] text-amber-300">{c.caseNumber}</span>
                        <span className="flex items-center gap-2">
                          <StatusBadge status={c.status} />
                          <SensitivityBadge level={c.sensitivity} />
                        </span>
                      </div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{cut(c.title, 60)}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {label(c.type || c.category || 'Case')} · {label(c.priority || 'Normal')} priority · updated {timeAgo(c.updatedAt)}
                      </p>
                    </Link>
                  ))}
                  {highPriorityCases > 0 && (
                    <p className="text-[11px] text-amber-400/80">This case is high priority — legal attention recommended.</p>
                  )}
                </div>
              )}
            </GlassCard>
          </Reveal>

          <Reveal delay={260}>
            <GlassCard title="Document Legal Review" icon={DocumentTextIcon} action={<SectionLink to="/documents">All Documents</SectionLink>}>
              {docsError ? (
                <SectionError message={docsError} onRetry={loadDocs} />
              ) : docsList.length === 0 ? (
                <EmptyState message="No legal documents are currently visible to this role." />
              ) : (
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="w-full min-w-[520px] text-left">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                        <th className="pb-2 pr-3">Document</th>
                        <th className="pb-2 pr-3">Type</th>
                        <th className="pb-2 pr-3">Status</th>
                        <th className="pb-2 pr-3">Integrity</th>
                        <th className="pb-2">Case</th>
                      </tr>
                    </thead>
                    <tbody>
                      {docsList.map((d) => (
                        <tr key={d._id} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                          <td className="py-2.5 pr-3">
                            <p className="font-mono text-[11px] text-amber-300">{d.documentNumber}</p>
                            <p className="text-slate-600 dark:text-slate-400">{cut(d.title, 34)}</p>
                          </td>
                          <td className="py-2.5 pr-3">{label(d.documentType)}</td>
                          <td className="py-2.5 pr-3"><WorkflowStatusBadge status={d.status} /></td>
                          <td className="py-2.5 pr-3"><IntegrityBadge status={d.integrityStatus} /></td>
                          <td className="py-2.5 font-mono text-[11px]">{caseRef(d.caseId) || caseRef(d.case)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <Reveal delay={280}>
          <GlassCard title="Legal Approval Queue" icon={DocumentCheckIcon} action={<SectionLink to="/workflow">Execute Actions</SectionLink>} className="mb-8">
            {wfQueueError ? (
              <SectionError message={wfQueueError} onRetry={loadWorkflowPending} />
            ) : pendingWorkflows.length === 0 ? (
              <EmptyState message="No submissions are awaiting a legal decision right now." />
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full min-w-[680px] text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="pb-2 pr-3">Workflow</th>
                      <th className="pb-2 pr-3">Entity</th>
                      <th className="pb-2 pr-3">Status</th>
                      <th className="pb-2 pr-3">Current Step</th>
                      <th className="pb-2 pr-3">Actions Available</th>
                      <th className="pb-2">Execute</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingWorkflows.map((w) => {
                      const actions = Array.isArray(w.actionsAllowed) ? w.actionsAllowed : [];
                      return (
                        <tr key={w._id} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                          <td className="py-2.5 pr-3">{w.definitionName}</td>
                          <td className="py-2.5 pr-3 font-mono text-[11px]">{caseRef(w.entity) || caseRef(w.caseId)}</td>
                          <td className="py-2.5 pr-3"><WorkflowStatusBadge status={w.status} /></td>
                          <td className="py-2.5 pr-3">Step {w.currentStepNumber || '—'}</td>
                          <td className="py-2.5 pr-3">
                            <div className="flex flex-wrap gap-1.5">
                              {actions.length === 0 ? (
                                <span className="text-slate-500">—</span>
                              ) : actions.map((a) => {
                                const meta = WORKFLOW_ACTIONS_META[a] || { label: a, badge: 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200' };
                                return <span key={a} className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>{meta.label}</span>;
                              })}
                            </div>
                          </td>
                          <td className="py-2.5"><RowLink to="/workflow">Take Action</RowLink></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-3">
              Every decision is executed by the backend workflow engine with role authorization and reason validation. No inline shortcuts can bypass that.
            </p>
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={300}>
            <GlassCard title="Evidence in Legal Scope" icon={CubeIcon} action={<SectionLink to="/evidence">Open Evidence</SectionLink>}>
              {evError || evidenceError ? (
                <SectionError message={evError || evidenceError} onRetry={loadData} />
              ) : !evDashboard ? (
                <EmptyState message="No evidence records visible to this role." />
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 mb-4">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100">{evDashboard.total || 0}</p>
                      <p className="text-[10px] text-slate-500">Total</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100">{evDashboard.sealed || 0}</p>
                      <p className="text-[10px] text-slate-500">Sealed</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100">{evDashboard.released || 0}</p>
                      <p className="text-[10px] text-slate-500">Released</p>
                    </div>
                  </div>
                  {evidenceList.length > 0 && (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {evidenceList.map((e) => (
                        <div key={e._id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[11px] text-amber-300">{e.evidenceNumber}</p>
                            <p className="text-xs text-slate-700 dark:text-slate-300 truncate">{cut(e.title, 40)}</p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="text-[10px] text-slate-500">{label(e.status)}</span>
                            <IntegrityBadge status={e.integrityStatus} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </GlassCard>
          </Reveal>

          <Reveal delay={340}>
            <GlassCard title="Sensitivity & Access Control" icon={LockClosedIcon}>
              <p className="text-xs text-slate-700 dark:text-slate-300 mb-3">
                Your clearance level permits <span className="text-emerald-300 font-medium">NORMAL</span> and <span className="text-blue-300 font-medium">CONFIDENTIAL</span> records only.
                SENSITIVE and HIGHLY_CLASSIFIED matter is excluded by backend authorization and never reflected here.
              </p>
              <div className="grid grid-cols-2 gap-2 mb-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100">{casesList.filter((c) => c.sensitivity === 'CONFIDENTIAL').length}</p>
                  <p className="text-[10px] text-slate-500">Confidential cases</p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100">{confidentialDocs}</p>
                  <p className="text-[10px] text-slate-500">Confidential documents</p>
                </div>
              </div>
              <div className="flex items-center gap-2 mb-4">
                <ShieldCheckIcon className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <p className="text-xs text-slate-600 dark:text-slate-400">All listed records are scoped to this role by the backend. No counts, links or search results can reveal out-of-clearance records.</p>
              </div>
              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <HealthIndicator label="Backend API" state={health?.backend || 'UNKNOWN'} sub={health?.uptime ? `${health.uptime.toFixed(0)}s uptime` : null} />
                <HealthIndicator label="Database" state={health?.database || 'UNKNOWN'} />
                <HealthIndicator label="Authentication" state={health?.authentication || 'UNKNOWN'} />
                <HealthIndicator label="AI Assistant" state={aiHealth?.state || 'UNKNOWN'} sub={aiHealth?.raw} />
              </div>
            </GlassCard>
          </Reveal>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={360}>
            <GlassCard title="Search & AI Assistant" icon={MagnifyingGlassIcon}>
              {canSearch ? (
                <div className="mb-4">
                  <Link to="/search" className="flex items-center gap-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-4 py-3 text-xs text-slate-700 dark:text-slate-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors">
                    <MagnifyingGlassIcon className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    Search cases, documents and evidence records
                    <ArrowRightIcon className="w-3 h-3 ml-auto" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic mb-4">Search is not enabled for this role access scope.</p>
              )}
              {canAi ? (
                <>
                  <div className="flex items-center gap-2 mb-2">
                    <CpuChipIcon className={`w-4 h-4 ${aiOnline ? 'text-emerald-400' : aiDegraded ? 'text-amber-400' : 'text-red-400'}`} aria-hidden="true" />
                    <p className="text-xs text-slate-700 dark:text-slate-300">AI Assistant — advisory only</p>
                  </div>
                  {aiOnline ? (
                    <p className="text-[11px] text-emerald-300/80">AI service online. Advisory analysis available for authorized documents.</p>
                  ) : (
                    <p className="text-[11px] text-red-300/80">
                      AI service is currently unavailable. Analysis requests will fail at the API — no advisory results are fabricated.
                    </p>
                  )}
                  <Link to="/ai-analysis" className={`inline-flex items-center gap-1.5 mt-3 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 hover:border-amber-500/40 hover:text-amber-300`}>
                    Open Analytics <ArrowRightIcon className="w-3 h-3" aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <p className="text-xs text-slate-500 italic">
                  AI Assistant analytics require an access scope this role is not granted — no advisory results are available here.
                </p>
              )}
            </GlassCard>
          </Reveal>

          <Reveal delay={400}>
            <GlassCard title="Recent Legal Activity" icon={ClockIcon} action={<SectionLink to="/workflow">Activity</SectionLink>}>
              {recentActivity.length === 0 ? (
                <EmptyState message="No recent activity within legal scope." />
              ) : (
                <ul className="space-y-2.5">
                  {recentActivity.map((item, i) => (
                    <li key={i}>
                      <Link to={item.to} className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 hover:text-amber-300 transition-colors">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-400/70 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{item.text}</span>
                          <span className="text-[10px] text-slate-500">{item.sub}</span>
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0">{timeAgo(item.time)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <Reveal delay={440}>
          <GlassCard title="Quick Actions" icon={ArrowRightIcon}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {QUICK_ACTIONS.map((a) => (
                <Link key={a.label} to={a.to} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3.5 hover:border-amber-500/40 transition-colors">
                  <a.icon className="w-5 h-5 text-amber-400 mb-2" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{a.label}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{a.desc}</p>
                </Link>
              ))}
            </div>
          </GlassCard>
        </Reveal>
      </div>
    </Layout>
  );
}