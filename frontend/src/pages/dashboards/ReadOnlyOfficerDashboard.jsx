import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import useAuth from '../../hooks/useAuth';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import evidenceService from '../../services/evidence.service';
import workflowService from '../../services/workflow.service';
import { describeApiError } from '../../utils/requestErrors';
import ReadOnlyRoleManual from '../../components/common/ReadOnlyRoleManual';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import {
  FolderOpenIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
  ArrowsRightLeftIcon,
  ArrowRightIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  ExclamationTriangleIcon,
  ArrowPathIcon,
  CpuChipIcon,
  ScaleIcon,
  FingerPrintIcon,
  EyeIcon,
  LockClosedIcon,
  CheckBadgeIcon,
  BookOpenIcon,
} from '@heroicons/react/24/outline';

/* ------------------------------------------------------------------ */
/* Constants + helpers                                                 */
/* ------------------------------------------------------------------ */

const CASE_STATUS_META = {
  draft: { label: 'Draft', color: '#64748b' },
  open: { label: 'Open', color: '#3b82f6' },
  underInvestigation: { label: 'Under Investigation', color: '#8b5cf6' },
  pendingReview: { label: 'Pending Review', color: '#f59e0b' },
  approved: { label: 'Approved', color: '#10b981' },
  onHold: { label: 'On Hold', color: '#38bdf8' },
  rejected: { label: 'Rejected', color: '#fb7185' },
  closed: { label: 'Closed', color: '#94a3b8' },
  archived: { label: 'Archived', color: '#475569' },
};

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

const SENSITIVITY_META = {
  NORMAL: { label: 'Normal', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  CONFIDENTIAL: { label: 'Confidential', badge: 'border-yellow-500/40 bg-yellow-500/10 text-yellow-300' },
  SENSITIVE: { label: 'Sensitive', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  HIGHLY_CLASSIFIED: { label: 'Highly Classified', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
  PUBLIC: { label: 'Public', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  INTERNAL: { label: 'Internal', badge: 'border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300' },
  RESTRICTED: { label: 'Restricted', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
  HIGH: { label: 'High', badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300' },
  CRITICAL: { label: 'Critical', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
};

const DOC_STATUS_META = {
  UPLOADED: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  PROCESSING: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  AI_PROCESSED: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  PENDING_REVIEW: 'border-purple-500/30 bg-purple-500/10 text-purple-300',
  REVIEW_REQUIRED: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  CORRECTION_REQUIRED: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  VERIFIED: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  REJECTED: 'border-red-500/30 bg-red-500/10 text-red-300',
  APPROVED: 'border-green-500/30 bg-green-500/10 text-green-300',
  ARCHIVED: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
};

const ACCESS_PANEL = {
  granted: [
    { perm: 'cases.view', label: 'Case records', note: 'Authorized cases only' },
    { perm: 'documents.view', label: 'Document records', note: 'Case-linked documents' },
    { perm: 'workflow.view', label: 'Workflow visibility', note: 'Read-only progress' },
    { perm: 'evidence.view', label: 'Evidence records', note: 'Chain-of-custody summary' },
  ],
  denied: [
    { perm: 'cases.create', label: 'Create / assign cases', note: '403 — not granted' },
    { perm: 'documents.upload', label: 'Document upload', note: '403 — not granted' },
    { perm: 'documents.download', label: 'Document download', note: '403 — not granted' },
    { perm: 'workflow.approve', label: 'Workflow actions', note: '403 — view only' },
    { perm: 'audit.view', label: 'Audit log / security', note: '403 — not granted' },
    { perm: 'safety.view', label: 'Safety / emergency', note: '403 — not granted' },
  ],
};

function label(v) { return v ? String(v).replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : '—'; }
function timeAgo(d) {
  if (!d) return '—';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function cut(v, n = 34) { return v && String(v).length > n ? String(v).slice(0, n - 1) + '…' : (v || ''); }
function caseRef(x) {
  if (!x) return '—';
  if (typeof x === 'object') return x.caseNumber || x.title || x._id || '—';
  return x;
}

/* ------------------------------------------------------------------ */
/* Presentational components                                           */
/* ------------------------------------------------------------------ */

function GlassCard({ title, icon: Icon, action, children, className = '' }) {
  return (
    <section className={`detectra-glass-card rounded-xl p-5 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          {Icon && (
            <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function SectionLink({ to, children }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
    >
      {children}
      <ArrowRightIcon className="w-3.5 h-3.5" aria-hidden="true" />
    </Link>
  );
}

function EmptyState({ message }) {
  return (
    <div className="py-6 flex flex-col items-center justify-center text-center">
      <p className="text-sm text-slate-600 dark:text-slate-400">{message}</p>
    </div>
  );
}

function SectionError({ message, onRetry }) {
  return (
    <div className="py-6 flex flex-col items-center justify-center text-center">
      <ExclamationTriangleIcon className="w-6 h-6 text-amber-400 mb-2" aria-hidden="true" />
      <p className="text-sm text-slate-600 dark:text-slate-400">{message || 'Data unavailable.'}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
        >
          <ArrowPathIcon className="w-3.5 h-3.5" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

function StatTile({ label: tileLabel, value, icon: Icon, tone = 'emerald', subtext }) {
  const tones = {
    emerald: { iconBg: 'bg-emerald-500/10 text-emerald-400', border: 'border-emerald-500/20' },
    slate: { iconBg: 'bg-slate-500/10 text-slate-600 dark:text-slate-400', border: 'border-slate-500/20' },
    blue: { iconBg: 'bg-blue-500/10 text-blue-400', border: 'border-blue-500/20' },
    amber: { iconBg: 'bg-amber-500/10 text-amber-400', border: 'border-amber-500/20' },
    red: { iconBg: 'bg-red-500/10 text-red-400', border: 'border-red-500/20' },
    violet: { iconBg: 'bg-violet-500/10 text-violet-400', border: 'border-violet-500/20' },
  };
  const t = tones[tone] || tones.emerald;
  return (
    <div className={`detectra-glass-card rounded-lg p-4 border ${t.border}`}>
      <div className="flex items-center justify-between mb-2">
        <div className={`p-1.5 rounded-lg ${t.iconBg}`}>
          <Icon className="w-4 h-4" aria-hidden="true" />
        </div>
        <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">read</span>
      </div>
      <p className="text-2xl font-bold text-slate-900 dark:text-slate-50 leading-none">{value}</p>
      <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">{tileLabel}</p>
      {subtext && <p className="mt-0.5 text-[11px] text-slate-500">{subtext}</p>}
    </div>
  );
}

function StatusStackedBar({ items, total, labelId }) {
  const safeTotal = total || 1;
  return (
    <div className="w-full">
      <div className="flex rounded-full overflow-hidden h-2 bg-slate-100 dark:bg-slate-800" aria-label={`${labelId || 'Distribution'} distribution`}>
        {items.map((it) => (
          <div
            key={it.key}
            title={`${it.label}: ${it.count}`}
            style={{ width: `${(it.count / safeTotal) * 100}%`, backgroundColor: it.count > 0 ? it.color : 'transparent' }}
          />
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1">
        {items.filter((it) => it.count > 0).map((it) => (
          <span key={it.key} className="inline-flex items-center text-[11px] text-slate-600 dark:text-slate-400">
            <span className="w-1.5 h-1.5 rounded-full mr-1.5" style={{ backgroundColor: it.color }} aria-hidden="true" />
            {it.label}: {it.count}
          </span>
        ))}
      </div>
    </div>
  );
}

function SensitivityBadge({ level }) {
  const meta = SENSITIVITY_META[level] || { label: label(level), badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300' };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${meta.badge}`}>{meta.label}</span>;
}

function Pill({ label: text, cls, dot }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${cls}`}>
      {dot && <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${dot}`} aria-hidden="true" />}
      {text}
    </span>
  );
}

function StatusBadge({ status }) {
  return <Pill label={label(status)} cls="border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300" />;
}

function DocStatusPill({ status }) {
  const cls = DOC_STATUS_META[status] || DOC_STATUS_META.ARCHIVED;
  return <Pill label={label(status)} cls={cls} />;
}

function HealthIndicator({ label: hLabel, state, sub }) {
  const stateConfig = {
    ONLINE: { dot: 'bg-emerald-400', text: 'text-emerald-300', badge: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
    DEGRADED: { dot: 'bg-amber-400', text: 'text-amber-300', badge: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
    OFFLINE: { dot: 'bg-red-400', text: 'text-red-300', badge: 'text-red-300 border-red-500/30 bg-red-500/10' },
    UNKNOWN: { dot: 'bg-slate-400', text: 'text-slate-700 dark:text-slate-300', badge: 'text-slate-700 dark:text-slate-300 border-slate-500/30 bg-slate-500/10' },
  };
  const cfg = stateConfig[state?.toUpperCase()] || stateConfig.UNKNOWN;
  return (
    <div className="flex items-center gap-3 py-2">
      <span className={`w-2 h-2 rounded-full ${cfg.dot} flex-shrink-0`} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{hLabel}</p>
        {sub && <p className="text-[11px] text-slate-500 truncate">{sub}</p>}
      </div>
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cfg.badge}`}>{state}</span>
    </div>
  );
}

function AccessChip({ label: text, granted, note }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${granted ? 'bg-emerald-400' : 'bg-red-400'}`} aria-hidden="true" />
      <span className="text-[11px] text-slate-700 dark:text-slate-300">{text}</span>
      {note && <span className="text-[10px] text-slate-500 ml-1 hidden sm:inline">{note}</span>}
      <span className={`ml-auto text-[10px] font-semibold shrink-0 ${granted ? 'text-emerald-300' : 'text-red-300'}`}>{granted ? 'Granted' : 'Denied'}</span>
    </div>
  );
}

function SectionSkeleton() {
  return <div className="animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/40 h-44" aria-hidden="true" />;
}

/* ------------------------------------------------------------------ */
/* Read-Only Officer Dashboard                                         */
/* ------------------------------------------------------------------ */

export default function ReadOnlyOfficerDashboard() {
  const { hasPermission, user } = useAuth();

  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState(null);
  const [cases, setCases] = useState(null);
  const [casesError, setCasesError] = useState(null);
  const [docs, setDocs] = useState(null);
  const [docsError, setDocsError] = useState(null);
  const [evSummary, setEvSummary] = useState(null);
  const [evError, setEvError] = useState(null);
  const [evidence, setEvidence] = useState(null);
  const [evidenceError, setEvidenceError] = useState(null);
  const [wfStats, setWfStats] = useState(null);
  const [wfError, setWfError] = useState(null);
  const [wfInstances, setWfInstances] = useState(null);
  const [wfInstancesError, setWfInstancesError] = useState(null);
  const [health, setHealth] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const loadHealth = useCallback(async () => {
    const base = (process.env.REACT_APP_API_URL || 'http://localhost:5005/api/v1').replace(/\/api\/v1\/?$/, '');
    try {
      const res = await fetch(`${base}/health`);
      const body = await res.json();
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
      const body = await res.json();
      const status = body?.status || (res.ok ? 'ok' : 'unavailable');
      setAiHealth({ state: status === 'ok' ? 'ONLINE' : status === 'degraded' ? 'DEGRADED' : 'OFFLINE', raw: status });
    } catch {
      setAiHealth({ state: 'OFFLINE', raw: 'unavailable' });
    }
  }, []);

  const loadStats = useCallback(async () => {
    setStatsError(null);
    try {
      const res = await caseService.getStats();
      setStats(res.data.data || res.data);
    } catch (err) {
      setStats(null);
      setStatsError(describeApiError(err, 'Case statistics unavailable'));
    }
  }, []);

  const loadCases = useCallback(async () => {
    setCasesError(null);
    try {
      const res = await caseService.getAll({ limit: 8, sortBy: '-updatedAt' });
      const body = res.data.data || res.data;
      setCases({ items: body.cases || [], total: body.pagination?.total ?? (body.cases || []).length });
    } catch (err) {
      setCases(null);
      setCasesError(describeApiError(err, 'Unable to load cases'));
    }
  }, []);

  const loadDocuments = useCallback(async () => {
    setDocsError(null);
    try {
      const res = await documentService.getAll({ limit: 8, sortBy: '-uploadedAt' });
      const body = res.data.data || res.data;
      setDocs({ items: body.documents || [], total: body.pagination?.total ?? (body.documents || []).length });
    } catch (err) {
      setDocs(null);
      setDocsError(describeApiError(err, 'Unable to load documents'));
    }
  }, []);

  const loadEvidenceSummary = useCallback(async () => {
    setEvError(null);
    try {
      const res = await evidenceService.getDashboard();
      const body = res.data.data || res.data;
      setEvSummary(body.summary || body || {});
    } catch (err) {
      setEvSummary(null);
      setEvError(describeApiError(err, 'Evidence summary unavailable'));
    }
  }, []);

  const loadEvidence = useCallback(async () => {
    setEvidenceError(null);
    try {
      const res = await evidenceService.getAll({ limit: 6, sortBy: '-updatedAt' });
      const body = res.data.data || res.data;
      setEvidence({ items: body.evidence || [], total: body.pagination?.total ?? (body.evidence || []).length });
    } catch (err) {
      setEvidence(null);
      setEvidenceError(describeApiError(err, 'Unable to load evidence'));
    }
  }, []);

  const loadWorkflowStats = useCallback(async () => {
    setWfError(null);
    try {
      const res = await workflowService.getStats();
      setWfStats(res.data.data || res.data);
    } catch (err) {
      setWfStats(null);
      setWfError(describeApiError(err, 'Workflow statistics unavailable'));
    }
  }, []);

  const loadWorkflowInstances = useCallback(async () => {
    setWfInstancesError(null);
    try {
      const res = await workflowService.listInstances({ limit: 8, sortBy: '-updatedAt' });
      const body = res.data.data || res.data;
      setWfInstances({ items: body.instances || [], total: body.pagination?.total ?? (body.instances || []).length });
    } catch (err) {
      setWfInstances(null);
      setWfInstancesError(describeApiError(err, 'Workflow instances unavailable'));
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([
      loadStats(), loadCases(), loadDocuments(), loadEvidenceSummary(), loadEvidence(),
      loadWorkflowStats(), loadWorkflowInstances(), loadHealth(), loadAiHealth(),
    ]);
    setRefreshing(false);
  }, [loadStats, loadCases, loadDocuments, loadEvidenceSummary, loadEvidence, loadWorkflowStats, loadWorkflowInstances, loadHealth, loadAiHealth]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      await Promise.allSettled([
        loadStats(), loadCases(), loadDocuments(), loadEvidenceSummary(), loadEvidence(),
        loadWorkflowStats(), loadWorkflowInstances(), loadHealth(), loadAiHealth(),
      ]);
      if (!cancelled) setLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, [loadStats, loadCases, loadDocuments, loadEvidenceSummary, loadEvidence, loadWorkflowStats, loadWorkflowInstances, loadHealth, loadAiHealth]);

  const st = useMemo(() => stats || {}, [stats]);
  const caseTotal = useMemo(() => st.total ?? cases?.total ?? 0, [st, cases]);

  const docsList = useMemo(() => docs?.items || [], [docs]);
  const casesList = useMemo(() => cases?.items || [], [cases]);
  const evList = useMemo(() => evidence?.items || [], [evidence]);
  const wfList = useMemo(() => wfInstances?.items || [], [wfInstances]);

  const wfStatuses = useMemo(() => wfStats?.statusCounts || {}, [wfStats]);
  const wfTotal = useMemo(() => wfStats?.total ?? wfInstances?.total ?? 0, [wfStats, wfInstances]);
  const wfItems = useMemo(() => Object.entries(WORKFLOW_STATUS_META).map(([key, meta]) => ({
    key, label: meta.label, count: wfStatuses[key] || 0, color: meta.color,
  })), [wfStatuses]);

  const docsReview = useMemo(() => docsList.filter((d) => d.status === 'PENDING_REVIEW' || d.status === 'REVIEW_REQUIRED' || d.status === 'CORRECTION_REQUIRED'), [docsList]);
  const integrityIssues = useMemo(() => evSummary?.integrityIssues ?? 0, [evSummary]);
  const highPriority = useMemo(() => (st.highPriority ?? 0) + (st.critical ?? 0), [st]);

  const aiOnline = aiHealth?.state === 'ONLINE';
  const aiDegraded = aiHealth?.state === 'DEGRADED';

  const systemOverall = health?.backend === 'ONLINE' && health?.database === 'ONLINE'
    ? 'All Systems Operational'
    : health?.backend === 'OFFLINE'
    ? 'Backend Offline'
    : 'Systems Degraded';

  const canViewCases = hasPermission('cases.view');
  const canViewDocuments = hasPermission('documents.view');
  const canViewWorkflow = hasPermission('workflow.view');
  const canViewEvidence = hasPermission('evidence.view');
  const canSearch = canViewCases;

  const attentionItems = useMemo(() => {
    const items = [];
    if (canViewCases && highPriority > 0) items.push({ label: `${highPriority} high / critical case(s) in view`, tone: 'red', icon: ExclamationTriangleIcon, to: '/cases' });
    if (canViewCases && (st.pendingReview || 0) > 0) items.push({ label: `${st.pendingReview} case(s) pending review`, tone: 'amber', icon: ScaleIcon, to: '/cases' });
    if (canViewDocuments && docsReview.length > 0) items.push({ label: `${docsReview.length} document(s) awaiting review`, tone: 'amber', icon: DocumentTextIcon, to: '/documents' });
    if (canViewEvidence && integrityIssues > 0) items.push({ label: `${integrityIssues} evidence record(s) flagged for integrity review`, tone: 'red', icon: FingerPrintIcon, to: '/evidence' });
    if (canViewWorkflow && (wfStatuses.CORRECTION_REQUIRED || 0) > 0) items.push({ label: `${wfStatuses.CORRECTION_REQUIRED} workflow instance(s) need correction`, tone: 'red', icon: ArrowsRightLeftIcon, to: '/workflow' });
    return items;
  }, [canViewCases, canViewDocuments, canViewEvidence, canViewWorkflow, highPriority, st.pendingReview, docsReview.length, integrityIssues, wfStatuses.CORRECTION_REQUIRED]);

  const recentActivity = useMemo(() => {
    const items = [];
    casesList.forEach((c) => {
      if (c._id) items.push({ key: `c-${c._id}`, kind: 'case', text: `${c.caseNumber}: ${cut(c.title, 40)}`, sub: `${label(c.status)} · ${c.sensitivity || '—'}`, time: c.updatedAt || c.createdAt, to: `/cases/${c._id}` });
    });
    docsList.forEach((d) => {
      if (d._id) items.push({ key: `d-${d._id}`, kind: 'document', text: `${d.documentNumber}: ${cut(d.title, 40)}`, sub: label(d.status), time: d.uploadedAt || d.updatedAt || d.createdAt, to: '/documents' });
    });
    evList.forEach((e) => {
      if (e._id) items.push({ key: `e-${e._id}`, kind: 'evidence', text: `${e.evidenceNumber}: ${cut(e.title, 40)}`, sub: `${label(e.status)} · ${label(e.integrityStatus || 'NEVER_CHECKED')}`, time: e.updatedAt || e.createdAt, to: '/evidence' });
    });
    wfList.forEach((w) => {
      if (w.workflowId) items.push({ key: `w-${w.workflowId}`, kind: 'workflow', text: cut(w.definitionName, 40), sub: `${label(w.status)} · ${caseRef(w.entity)}`, time: w.updatedAt || w.submittedAt || w.createdAt, to: '/workflow' });
    });
    return items.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0)).slice(0, 10);
  }, [casesList, docsList, evList, wfList]);

  const activityMeta = {
    case: { icon: FolderOpenIcon, ring: 'bg-blue-500/10 text-blue-400' },
    document: { icon: DocumentTextIcon, ring: 'bg-cyan-500/10 text-cyan-400' },
    evidence: { icon: FingerPrintIcon, ring: 'bg-violet-500/10 text-violet-400' },
    workflow: { icon: ArrowsRightLeftIcon, ring: 'bg-amber-500/10 text-amber-400' },
  };

  const STAT_TILES = [
    { label: 'Cases In Scope', value: caseTotal, icon: FolderOpenIcon, tone: 'blue', subtext: `${st.underInvestigation ?? 0} under investigation` },
    { label: 'High / Critical', value: highPriority, icon: ExclamationTriangleIcon, tone: highPriority > 0 ? 'red' : 'emerald', subtext: `${st.highPriority ?? 0} high · ${st.critical ?? 0} critical` },
    { label: 'Documents In Scope', value: docs?.total ?? 0, icon: DocumentTextIcon, tone: 'slate', subtext: `${docsReview.length} awaiting review` },
    { label: 'Evidence Records', value: evSummary?.total ?? evList.length, icon: ShieldCheckIcon, tone: 'violet', subtext: `${evSummary?.integrityChecked ?? 0} integrity intact` },
    { label: 'Workflow Instances', value: wfTotal, icon: ArrowsRightLeftIcon, tone: 'amber', subtext: `read-only view` },
    { label: 'Integrity Flags', value: integrityIssues, icon: FingerPrintIcon, tone: integrityIssues > 0 ? 'red' : 'emerald', subtext: integrityIssues > 0 ? 'requires attention' : 'records intact' },
  ];

  const QUICK_ACTIONS = [
    { label: 'Browse Cases', desc: 'View authorized case records', icon: FolderOpenIcon, to: '/cases', permission: 'cases.view' },
    { label: 'Browse Documents', desc: 'Review case-linked documents', icon: DocumentTextIcon, to: '/documents', permission: 'documents.view' },
    { label: 'Evidence Ledger', desc: 'Chain-of-custody records', icon: ShieldCheckIcon, to: '/evidence', permission: 'evidence.view' },
    { label: 'Workflow Board', desc: 'Read-only workflow progress', icon: ArrowsRightLeftIcon, to: '/workflow', permission: 'workflow.view' },
    { label: 'Search Records', desc: 'Search authorized records', icon: MagnifyingGlassIcon, to: '/search', permission: 'cases.view' },
  ].filter((a) => hasPermission(a.permission));

  const showSkeleton = loading && !stats && !cases && !docs && !evSummary && !wfStats;

  return (
    <Layout>
      {/* Ambient background */}
      <div className="pointer-events-none fixed inset-0 z-0 opacity-70" aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" />
        <div className="detectra-grid-bg absolute inset-0" />
      </div>

      <div className="relative z-10">
        {/* -------- Page header -------- */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-3 flex-wrap">
              Read-Only Officer Console
              <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                READ ONLY OFFICER
              </span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              View-only access across the case records, documents, workflow and evidence you are authorized to see.
            </p>
            <WorkflowChainBanner
              chain={['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'COURT_USER', 'CLOSED', 'ARCHIVED']}
              title="Chain under read-only view"
              note="READ_ONLY_OFFICER is NOT a step in this chain — you can view cases, documents and workflow state across it, but hold no mutation permissions."
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <EyeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {user?.name || user?.email || 'Read-Only Officer'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheckIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {canViewCases ? 'cases.view' : ''}{canViewDocuments ? ' · documents.view' : ''} · {canViewWorkflow ? 'workflow.view' : ''} · {canViewEvidence ? 'evidence.view' : ''}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className={`w-1.5 h-1.5 rounded-full ${health?.backend === 'OFFLINE' ? 'bg-red-400' : health?.backend ? 'bg-emerald-400' : 'bg-slate-400'}`} aria-hidden="true" />
                {systemOverall}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-2">
              <ClockIcon className="w-4 h-4" aria-hidden="true" />
              {now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
            <span className="hidden sm:inline-flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
              {now.toLocaleTimeString()}
            </span>
            <button
              onClick={refreshAll}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300 transition-colors disabled:opacity-60"
              title="Refresh dashboard data"
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* -------- Search entry point -------- */}
        {canSearch && (
          <Reveal>
            <Link
              to="/search"
              className="group flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-4 py-3 mb-6 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/5"
            >
              <MagnifyingGlassIcon className="w-5 h-5 text-emerald-400 flex-shrink-0" aria-hidden="true" />
              <span className="text-sm text-slate-600 dark:text-slate-400 flex-1">
                Search cases, documents and evidence across the records you are authorized to access…
              </span>
              <span className="text-[11px] text-slate-500 group-hover:text-emerald-300 transition-colors font-medium">
                Search <ArrowRightIcon className="inline w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </Link>
          </Reveal>
        )}

        <ReadOnlyRoleManual
          casesTotal={caseTotal}
          highPriority={st.highPriority ?? 0}
          critical={st.critical ?? 0}
          docsTotal={docs?.total ?? 0}
          evidenceTotal={evSummary?.total ?? evList.length}
          wfTotal={wfTotal}
          integrityIssues={integrityIssues}
        />

        {/* -------- Access scope -------- */}
        <Reveal>
          <GlassCard className="mb-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <span className="p-1.5 rounded-lg bg-slate-500/10 text-slate-700 dark:text-slate-300">
                  <LockClosedIcon className="w-4 h-4" aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">Access Scope</h3>
              </div>
              <span className="text-[10px] uppercase tracking-wide text-slate-500">RBAC · read-only</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400/80">Granted — read</p>
                {ACCESS_PANEL.granted.map((a) => <AccessChip key={a.perm} label={a.label} granted note={a.note} />)}
              </div>
              <div className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-red-400/80">Denied — write / act</p>
                {ACCESS_PANEL.denied.map((a) => <AccessChip key={a.perm} label={a.label} granted={false} note={a.note} />)}
              </div>
            </div>
            <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
              This console is strictly read-only. Nothing can be created, uploaded, downloaded, transferred, approved or modified from it.
              Denied endpoints return real 403 responses server-side.
            </p>
          </GlassCard>
        </Reveal>

        {/* -------- Requires attention -------- */}
        {!showSkeleton && (
          <Reveal>
            <GlassCard
              title="Requires Attention"
              icon={ExclamationTriangleIcon}
              action={attentionItems.length > 0 && <SectionLink to="/cases">Review</SectionLink>}
              className={`mb-6 ${attentionItems.length > 0 ? '!border-amber-500/30' : ''}`}
            >
              {attentionItems.length === 0 ? (
                <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400 py-1">
                  <CheckBadgeIcon className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                  No flagged records in your current view.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {attentionItems.map((item) => (
                    <Link
                      key={`${item.label}`}
                      to={item.to}
                      className="flex items-center gap-2.5 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2.5 transition-colors hover:border-amber-400/50 hover:bg-amber-500/10"
                    >
                      <span className="p-1 rounded-md bg-amber-500/15 text-amber-400 flex-shrink-0">
                        <item.icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs text-slate-800 dark:text-slate-200 leading-tight">{item.label}</span>
                    </Link>
                  ))}
                </div>
              )}
            </GlassCard>
          </Reveal>
        )}

        {showSkeleton ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
              {Array.from({ length: 6 }, (_, i) => <SectionSkeleton key={i} />)}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <SectionSkeleton />
              <SectionSkeleton />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <SectionSkeleton />
              <SectionSkeleton />
              <SectionSkeleton />
            </div>
          </>
        ) : (statsError && !stats && casesError && !cases && docsError && !docs && evError && !evSummary && evidenceError && !evidence && wfError && !wfStats && wfInstancesError && !wfInstances) ? (
          <div className="min-h-[40vh] flex items-center justify-center">
            <div className="max-w-md w-full detectra-glass-card rounded-xl p-8 text-center">
              <ExclamationTriangleIcon className="w-10 h-10 text-red-400 mx-auto mb-4" />
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Console Unavailable</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">We couldn't load your dashboard data. Please try again.</p>
              <button onClick={refreshAll} className="detectra-btn-primary text-white text-sm font-medium px-4 py-2 rounded-lg">Retry</button>
            </div>
          </div>
        ) : (
          <>
            {/* -------- Primary statistics -------- */}
            <Reveal>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
                {STAT_TILES.map((t) => <StatTile key={t.label} {...t} />)}
              </div>
            </Reveal>

            {/* -------- Cases + Case status / workflow -------- */}
            <Reveal>
              <GlassCard
                title="Cases In Scope"
                icon={FolderOpenIcon}
                action={canViewCases && <SectionLink to="/cases">View All Cases</SectionLink>}
                className="mb-6"
              >
                {casesError && !cases ? (
                  <SectionError message={casesError} onRetry={loadCases} />
                ) : !cases || casesList.length === 0 ? (
                  <EmptyState message="No case records are currently accessible to your role." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                          <th className="py-2 pr-3 font-medium">Case</th>
                          <th className="py-2 pr-3 font-medium">Title</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 font-medium">Sensitivity</th>
                          <th className="py-2 pr-3 font-medium">Updated</th>
                          <th className="py-2 font-medium text-right">View</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {casesList.map((c) => (
                          <tr key={c._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 pr-3 font-medium text-emerald-300 whitespace-nowrap">{c.caseNumber}</td>
                            <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[220px]">
                              <span className="block truncate" title={c.title}>{c.title}</span>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={c.status} /></td>
                            <td className="py-2.5 pr-3 whitespace-nowrap"><SensitivityBadge level={c.sensitivity} /></td>
                            <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(c.updatedAt)}</td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              <SectionLink to={`/cases/${c._id}`}>View</SectionLink>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-3 text-[11px] text-slate-500">
                      Showing {Math.min(casesList.length, 8)} of {cases?.total ?? 0} case records accessible to your role — read only.
                    </p>
                  </div>
                )}
              </GlassCard>
            </Reveal>

            {/* -------- Case status + workflow distribution --------- */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard title="Case Status Overview" icon={ScaleIcon} action={canViewCases && <SectionLink to="/cases">Open Cases</SectionLink>}>
                  {statsError && !stats ? (
                    <SectionError message={statsError} onRetry={loadStats} />
                  ) : (
                    <>
                      <StatusStackedBar
                        items={Object.entries(CASE_STATUS_META).map(([key, meta]) => ({ key, label: meta.label, count: st[key] || 0, color: meta.color }))}
                        total={caseTotal}
                        labelId="Case status"
                      />
                      <div className="mt-4 grid grid-cols-2 gap-2">
                        <div className="flex items-center justify-between rounded-lg bg-white/60 dark:bg-slate-900/40 px-3 py-2 text-xs">
                          <span className="text-slate-600 dark:text-slate-400">High Priority</span>
                          <span className="font-semibold text-amber-300">{st.highPriority ?? 0}</span>
                        </div>
                        <div className="flex items-center justify-between rounded-lg bg-white/60 dark:bg-slate-900/40 px-3 py-2 text-xs">
                          <span className="text-slate-600 dark:text-slate-400">Critical</span>
                          <span className="font-semibold text-red-300">{st.critical ?? 0}</span>
                        </div>
                      </div>
                      <p className="mt-3 text-[11px] text-slate-500">
                        Case statistics are scoped to the records you are authorized to access.
                      </p>
                    </>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="Workflow Distribution" icon={ArrowsRightLeftIcon} action={canViewWorkflow && <SectionLink to="/workflow">Open Workflow</SectionLink>}>
                  {wfError && !wfStats ? (
                    <SectionError message={wfError} onRetry={loadWorkflowStats} />
                  ) : (
                    <>
                      <div className="flex items-center justify-between rounded-lg border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 mb-3">
                        <div>
                          <p className="text-sm text-slate-800 dark:text-slate-200 font-medium">Workflow instances in view</p>
                          <p className="text-[11px] text-slate-500">Read-only — no approval actions available</p>
                        </div>
                        <span className="text-lg font-bold text-emerald-300">{wfTotal}</span>
                      </div>
                      <StatusStackedBar items={wfItems} total={wfTotal} labelId="Workflow status" />
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- Documents + Evidence --------- */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="Documents In Scope"
                  icon={DocumentTextIcon}
                  action={canViewDocuments && <SectionLink to="/documents">Open Documents</SectionLink>}
                >
                  {docsError && !docs ? (
                    <SectionError message={docsError} onRetry={loadDocuments} />
                  ) : !docs || docsList.length === 0 ? (
                    <EmptyState message="No document records are currently accessible to your role." />
                  ) : (
                    <>
                      <div className="space-y-2">
                        {docsList.slice(0, 6).map((d) => (
                          <div key={d._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs text-slate-700 dark:text-slate-300 font-medium truncate">{cut(d.title, 42)}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {d.documentNumber} · {d.caseId?.caseNumber || '—'} · {timeAgo(d.uploadedAt || d.updatedAt)}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              <DocStatusPill status={d.status} />
                              <SensitivityBadge level={d.sensitivity} />
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="mt-3 text-[11px] text-slate-500">
                        {docs?.total ?? 0} document record(s) accessible to your role. Download and preview are not granted to READ_ONLY_OFFICER.
                      </p>
                    </>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Evidence & Chain of Custody"
                  icon={ShieldCheckIcon}
                  action={canViewEvidence && <SectionLink to="/evidence">Open Evidence</SectionLink>}
                  className={integrityIssues > 0 ? '!border-red-500/40' : ''}
                >
                  {(evError || evidenceError) && !evSummary && !evidence ? (
                    <SectionError message={evError || evidenceError} onRetry={() => { loadEvidenceSummary(); loadEvidence(); }} />
                  ) : (
                    <>
                      {integrityIssues > 0 && (
                        <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 flex items-center gap-2.5">
                          <ExclamationTriangleIcon className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
                          <p className="text-xs text-red-300 font-medium">
                            {integrityIssues} evidence record(s) flagged for integrity review
                          </p>
                        </div>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center mb-4">
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-slate-800 dark:text-slate-200">{evSummary?.total ?? evList.length}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Total</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-blue-300">{evSummary?.inCustody ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">In Custody</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-violet-300">{evSummary?.underExamination ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Examining</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-amber-300">{evSummary?.sealed ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Sealed</p>
                        </div>
                      </div>
                      {evList.length === 0 ? (
                        <EmptyState message="No evidence records are currently accessible to you." />
                      ) : (
                        <div className="space-y-2">
                          {evList.slice(0, 4).map((e) => (
                            <div key={e._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2 flex items-center justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs text-slate-700 dark:text-slate-300 font-medium truncate">{cut(e.title, 40)}</p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {e.evidenceNumber} · {e.caseId?.caseNumber || '—'} · {timeAgo(e.updatedAt || e.createdAt)}
                                </p>
                              </div>
                              <div className="text-right flex-shrink-0">
                                <Pill label={label(e.status)} cls="border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300" />
                                <p className="text-[10px] text-slate-500 mt-1">{label(e.integrityStatus || 'NEVER_CHECKED')}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <p className="mt-3 text-[11px] text-slate-500">
                        Chain-of-custody actions (transfer, accept, release, seal) are not granted to this role.
                      </p>
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- Workflow queue + AI + quick actions --------- */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal>
                <GlassCard title="Recent Workflow Instances" icon={ArrowsRightLeftIcon} action={canViewWorkflow && <SectionLink to="/workflow">Open Workflow</SectionLink>}>
                  {wfInstancesError && !wfInstances ? (
                    <SectionError message={wfInstancesError} onRetry={loadWorkflowInstances} />
                  ) : !wfInstances || wfList.length === 0 ? (
                    <EmptyState message="No workflow instances are currently accessible to your role." />
                  ) : (
                    <div className="space-y-2">
                      {wfList.slice(0, 6).map((inst) => (
                        <div key={inst.workflowId || inst._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <p className="text-xs text-slate-800 dark:text-slate-200 font-medium truncate">{inst.definitionName}</p>
                            <StatusBadge status={inst.status} />
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {caseRef(inst.entity)} · {label(inst.currentStepName || '')}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{timeAgo(inst.updatedAt)}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="AI Intelligence Status" icon={CpuChipIcon} action={canSearch && <SectionLink to="/search">Open AI Search</SectionLink>}>
                  <div className={`mb-3 rounded-lg border p-3 flex items-center gap-3 ${aiOnline ? 'border-emerald-500/20 bg-emerald-500/5' : aiDegraded ? 'border-amber-500/30 bg-amber-500/10' : 'border-red-500/30 bg-red-500/10'}`}>
                    {aiOnline ? <CheckBadgeIcon className="w-5 h-5 text-emerald-400 flex-shrink-0" aria-hidden="true" /> : <ExclamationTriangleIcon className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />}
                    <div>
                      <p className={`text-sm font-semibold ${aiOnline ? 'text-emerald-300' : 'text-red-300'}`}>
                        {aiOnline ? 'AI Service Online' : aiDegraded ? 'AI Service Degraded' : 'AI Service Unavailable'}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {aiOnline ? 'Retrieval & search ready' : 'Intelligence services offline'}
                      </p>
                    </div>
                  </div>
                  <ul className="space-y-1.5">
                    <li className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300">Hybrid Search</span>
                      <span className={`text-[11px] ${aiOnline ? 'text-emerald-400/80' : 'text-slate-500'}`}>{aiOnline ? 'Ready' : 'Offline'}</span>
                    </li>
                    <li className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300">Semantic Retrieval</span>
                      <span className={`text-[11px] ${aiOnline ? 'text-emerald-400/80' : 'text-slate-500'}`}>{aiOnline ? 'Ready' : 'Offline'}</span>
                    </li>
                    <li className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300">Deep Document AI</span>
                      <span className="text-[11px] text-slate-500">Not granted</span>
                    </li>
                  </ul>
                  <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
                    AI search is ACL-clamped to the records you are authorized to access. AI outputs are advisory only — never the final authority.
                  </p>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.1}>
                <GlassCard title="Navigation" icon={BookOpenIcon}>
                  {QUICK_ACTIONS.length === 0 ? (
                    <EmptyState message="No read-only destinations are available for your role." />
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {QUICK_ACTIONS.map((a) => (
                        <Link key={a.label} to={a.to} className="flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/5">
                          <span className="p-1.5 rounded-md bg-emerald-500/10 text-emerald-400 flex-shrink-0">
                            <a.icon className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{a.label}</span>
                            <span className="block text-[10px] text-slate-500 truncate">{a.desc}</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                  <p className="mt-3 text-[11px] text-slate-500">
                    Every destination renders view-only content; write and action endpoints remain server-blocked for this role.
                  </p>
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- Recent activity + system health --------- */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-2">
                <GlassCard title="Recent Activity In View" icon={ClockIcon} action={canViewCases && <SectionLink to="/cases">All Cases</SectionLink>}>
                  {recentActivity.length === 0 ? (
                    <EmptyState message="No recent activity within your authorized records." />
                  ) : (
                    <ul className="space-y-2.5">
                      {recentActivity.map((a) => {
                        const meta = activityMeta[a.kind] || activityMeta.case;
                        return (
                          <li key={a.key}>
                            <Link to={a.to} className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/5">
                              <span className={`p-1.5 rounded-md ${meta.ring} flex-shrink-0`}>
                                <meta.icon className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-xs text-slate-800 dark:text-slate-200 font-medium truncate">{a.text}</span>
                                <span className="block text-[11px] text-slate-500 truncate">{a.sub}</span>
                              </span>
                              <span className="text-[11px] text-slate-500 whitespace-nowrap flex-shrink-0">{timeAgo(a.time)}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="mt-3 text-[11px] text-slate-500">
                    Activity derived only from the case, document, evidence and workflow records you are authorized to access.
                  </p>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="System Health" icon={ArrowPathIcon}>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800/60">
                    <HealthIndicator label="Backend API" state={health?.backend || 'UNKNOWN'} sub={health?.uptime ? `Uptime ${Math.floor(health.uptime)}s` : undefined} />
                    <HealthIndicator label="Database" state={health?.database || 'UNKNOWN'} sub="MongoDB Atlas · DETECTRA" />
                    <HealthIndicator
                      label="AI Service"
                      state={aiHealth ? (aiHealth.state === 'ONLINE' ? 'ONLINE' : aiHealth.state === 'DEGRADED' ? 'DEGRADED' : 'OFFLINE') : 'UNKNOWN'}
                      sub={aiOnline ? 'Models loaded' : aiDegraded ? 'Partial capability' : aiHealth?.state === 'OFFLINE' ? 'AI Service Unavailable' : undefined}
                    />
                    <HealthIndicator label="Authentication" state={health?.authentication || 'UNKNOWN'} sub="Firebase Auth" />
                  </div>
                  <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5">
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      <span className="text-emerald-300 font-medium">Read-only.</span> No writes are performed by this console; every view is scoped to the records your role can access.
                    </p>
                  </div>
                </GlassCard>
              </Reveal>
            </div>

            <p className="text-[11px] text-slate-600 text-center pb-2">
              DETECTRA · Read-Only Officer Console · All data shown is scoped to your authorized access · Nothing here can be modified
            </p>
          </>
        )}
      </div>
    </Layout>
  );
}