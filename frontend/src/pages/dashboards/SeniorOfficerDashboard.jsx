import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import StatusBadge from '../../components/common/StatusBadge';
import WorkflowActions from '../../components/workflow/WorkflowActions';
import useAuth from '../../hooks/useAuth';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import evidenceService from '../../services/evidence.service';
import workflowService from '../../services/workflow.service';
import seniorReviewService from '../../services/seniorReview.service';
import { describeApiError } from '../../utils/requestErrors';
import { workflowActionLabel } from '../../utils/workflowOptions';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import SeniorRoleManual from '../../components/common/SeniorRoleManual';
import forensicService from '../../services/forensic.service';
import { ACTIVE_FORENSIC_STATUSES } from '../../utils/caseFlow';
import {
  ShieldCheckIcon,
  FolderOpenIcon,
  DocumentTextIcon,
  ArrowsRightLeftIcon,
  CheckBadgeIcon,
  ArrowRightIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  ExclamationTriangleIcon,
  WrenchScrewdriverIcon,
  ArrowPathIcon,
  CpuChipIcon,
  ScaleIcon,
  CloudArrowUpIcon,
  FingerPrintIcon,
  UserGroupIcon,
  LockClosedIcon,
  PencilSquareIcon,
  EyeIcon,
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

const SENSITIVITY_META = {
  NORMAL: { label: 'Normal', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  CONFIDENTIAL: { label: 'Confidential', badge: 'border-blue-500/40 bg-blue-500/10 text-blue-300' },
  SENSITIVE: { label: 'Sensitive', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  HIGHLY_CLASSIFIED: { label: 'Highly Classified', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
};

const DOC_REVIEW_STATUSES = new Set(['PENDING_REVIEW', 'CORRECTION_REQUIRED', 'AI_PROCESSED']);
const ACTIVE_CASE_STATUSES = new Set(['OPEN', 'UNDER_INVESTIGATION', 'PENDING_REVIEW']);

function label(status) {
  return String(status || '').replace(/_/g, ' ');
}

function timeAgo(date) {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function cut(text, n = 34) {
  if (!text) return '';
  return String(text).length > n ? `${String(text).slice(0, n - 1)}…` : String(text);
}

function SectionSkeleton() {
  return (
    <div className="animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/40 h-44" aria-hidden="true" />
  );
}

function GlassCard({ title, icon: Icon, action, children, className = '' }) {
  return (
    <section className={`detectra-glass-card rounded-xl p-5 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          {Icon && (
            <span className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-400">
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
      className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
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
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300"
        >
          <ArrowPathIcon className="w-3.5 h-3.5" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

function personName(value) {
  if (!value) return 'Unknown';
  if (typeof value === 'object' && value._id) return value.name || value.email || String(value._id);
  return String(value);
}

function StatTile({ label: tileLabel, value, icon: Icon, tone = 'cyan', subtext }) {
  const tones = {
    cyan: { iconBg: 'bg-cyan-500/10 text-cyan-400', border: 'border-cyan-500/20' },
    blue: { iconBg: 'bg-blue-500/10 text-blue-400', border: 'border-blue-500/20' },
    emerald: { iconBg: 'bg-emerald-500/10 text-emerald-400', border: 'border-emerald-500/20' },
    amber: { iconBg: 'bg-amber-500/10 text-amber-400', border: 'border-amber-500/20' },
    red: { iconBg: 'bg-red-500/10 text-red-400', border: 'border-red-500/20' },
    violet: { iconBg: 'bg-violet-500/10 text-violet-400', border: 'border-violet-500/20' },
    indigo: { iconBg: 'bg-indigo-500/10 text-indigo-400', border: 'border-indigo-500/20' },
    slate: { iconBg: 'bg-slate-500/10 text-slate-600 dark:text-slate-400', border: 'border-slate-500/20' },
  };
  const t = tones[tone] || tones.cyan;
  return (
    <div className={`detectra-glass-card rounded-lg p-4 border ${t.border}`}>
      <div className="flex items-center justify-between mb-2">
        <div className={`p-1.5 rounded-lg ${t.iconBg}`}>
          <Icon className="w-4 h-4" aria-hidden="true" />
        </div>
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
  const cfg = stateConfig[state?.toUpperCase()] || stateConfig.UNKNOWN;
  return (
    <div className="flex items-center gap-3 py-2">
      <span className={`w-2 h-2 rounded-full ${cfg.dot} flex-shrink-0`} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{hLabel}</p>
        {sub && <p className="text-[11px] text-slate-500 truncate">{sub}</p>}
      </div>
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cfg.badge}`}>
        {state}
      </span>
    </div>
  );
}

function StatusStackedBar({ items, total, labelId }) {
  if (!total || total <= 0) return null;
  return (
    <div className="space-y-1.5">
      <div
        className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800/60 overflow-hidden flex"
        role="img"
        aria-label={`${labelId || 'Distribution'} distribution`}
      >
        {items.map((it) => {
          if (!it.count) return null;
          return (
            <div
              key={it.key}
              style={{ width: `${(it.count / total) * 100}%`, backgroundColor: it.color }}
              title={`${it.label}: ${it.count}`}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {items.map((it) => (
          it.count > 0 && (
            <span key={it.key} className="inline-flex items-center text-[11px] text-slate-600 dark:text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full mr-1.5" style={{ backgroundColor: it.color }} aria-hidden="true" />
              {it.label}: {it.count}
            </span>
          )
        ))}
      </div>
    </div>
  );
}

function SensitivityBadge({ level }) {
  const meta = SENSITIVITY_META[level] || { label: label(level), badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300' };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${meta.badge}`}>
      {meta.label}
    </span>
  );
}

function RowLink({ to, children }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 transition-colors">
      {children}
      <ArrowRightIcon className="w-3 h-3" aria-hidden="true" />
    </Link>
  );
}

export default function SeniorOfficerDashboard() {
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
  const [wfPending, setWfPending] = useState(null);
  const [wfQueueError, setWfQueueError] = useState(null);
  const [srPending, setSrPending] = useState(null);
  const [srError, setSrError] = useState(null);
  const [forensicActiveByCase, setForensicActiveByCase] = useState(new Map());
  const [health, setHealth] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(new Date());
  const [actionTarget, setActionTarget] = useState(null);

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
      const res = await caseService.getAll({ limit: 100, sortBy: '-updatedAt' });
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
      const res = await documentService.getAll({ limit: 100, sortBy: '-uploadedAt' });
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
      const res = await evidenceService.getAll({ limit: 8, sortBy: '-updatedAt' });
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

  const loadWorkflowPending = useCallback(async () => {
    setWfQueueError(null);
    try {
      const res = await workflowService.listPending({ page: 1, limit: 50 });
      const body = res.data.data || res.data;
      setWfPending({ items: body.instances || [], total: body.pagination?.total ?? (body.instances || []).length });
    } catch (err) {
      setWfPending(null);
      setWfQueueError(describeApiError(err, 'Workflow queue unavailable'));
    }
  }, []);

  const loadSeniorReviewQueue = useCallback(async () => {
    setSrError(null);
    try {
      const res = await seniorReviewService.list({ limit: 50 });
      const body = res.data.data || res.data;
      setSrPending({ items: body.items || [], total: body.total ?? (body.items || []).length });
    } catch (err) {
      setSrPending(null);
      setSrError(describeApiError(err, 'Senior review queue unavailable'));
    }
  }, []);

  const loadForensic = useCallback(async () => {
    try {
      const res = await forensicService.list({ page: 1, limit: 100 });
      const body = res.data.data || res.data;
      const items = Array.isArray(body.requests) ? body.requests : [];
      const byCase = new Map();
      items.forEach((r) => {
        if (r && ACTIVE_FORENSIC_STATUSES.includes(r.status) && r.caseId) {
          byCase.set(String(r.caseId), true);
        }
      });
      setForensicActiveByCase(byCase);
    } catch {
      setForensicActiveByCase(new Map());
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([
      loadStats(), loadCases(), loadDocuments(), loadEvidenceSummary(), loadEvidence(),
      loadWorkflowStats(), loadWorkflowPending(), loadSeniorReviewQueue(), loadForensic(), loadHealth(), loadAiHealth(),
    ]);
    setRefreshing(false);
  }, [loadStats, loadCases, loadDocuments, loadEvidenceSummary, loadEvidence, loadWorkflowStats, loadWorkflowPending, loadSeniorReviewQueue, loadForensic, loadHealth, loadAiHealth]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      await Promise.allSettled([
        loadStats(), loadCases(), loadDocuments(), loadEvidenceSummary(), loadEvidence(),
        loadWorkflowStats(), loadWorkflowPending(), loadSeniorReviewQueue(), loadForensic(), loadHealth(), loadAiHealth(),
      ]);
      if (!cancelled) setLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, [loadStats, loadCases, loadDocuments, loadEvidenceSummary, loadEvidence, loadWorkflowStats, loadWorkflowPending, loadSeniorReviewQueue, loadForensic, loadHealth, loadAiHealth]);

  const st = stats || {};
  const activeCases = (st.open ?? 0) + (st.underInvestigation ?? 0);

  const wfStatuses = wfStats?.statusCounts || {};
  const wfTotal = wfStats?.total ?? 0;
  const wfQueue = wfStats?.queueTotal ?? 0;
  const wfItems = Object.entries(WORKFLOW_STATUS_META).map(([key, meta]) => ({
    key,
    label: meta.label,
    count: wfStatuses[key] || 0,
    color: meta.color,
  }));

  const pendingItems = (wfPending?.items || []);
  const actionableQueue = pendingItems
    .filter((i) => (i.actionsAllowed || []).length > 0)
    .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
    .slice(0, 8);

  const srItems = srPending?.items || [];
  const srEligible = srItems.filter((i) => i.eligible);

  const docsItems = docs?.items || [];
  const docsReview = docsItems.filter((d) => DOC_REVIEW_STATUSES.has(d.status));

  const casesItems = cases?.items || [];
  const sensitiveCases = casesItems
    .filter((c) => c.sensitivity === 'CONFIDENTIAL')
    .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
    .slice(0, 5);

  const portfolio = casesItems
    .filter((c) => ACTIVE_CASE_STATUSES.has(c.status))
    .concat(casesItems.filter((c) => !ACTIVE_CASE_STATUSES.has(c.status)))
    .slice(0, 8);

  const workloadMap = {};
  casesItems.forEach((c) => {
    const names = new Set();
    (c.assignedOfficers || []).forEach((o) => {
      const n = (o.userId && (o.userId.name || o.userId.email)) || o.name || null;
      if (n) names.add(n);
    });
    (c.investigators || []).forEach((i) => {
      const n = i && (i.name || i.email);
      if (n) names.add(n);
    });
    const active = ACTIVE_CASE_STATUSES.has(c.status);
    names.forEach((n) => {
      const row = workloadMap[n] || (workloadMap[n] = { name: n, total: 0, active: 0, pendingReview: 0, updatedAt: null });
      row.total += 1;
      if (active) row.active += 1;
      if (c.status === 'PENDING_REVIEW') row.pendingReview += 1;
      if (!row.updatedAt || new Date(c.updatedAt) > new Date(row.updatedAt)) row.updatedAt = c.updatedAt;
    });
  });
  const workload = Object.values(workloadMap)
    .sort((a, b) => b.active - a.active || b.total - a.total)
    .slice(0, 6);

  const aiOnline = aiHealth?.state === 'ONLINE';
  const aiDegraded = aiHealth?.state === 'DEGRADED';

  const systemOverall = health?.backend === 'ONLINE' && health?.database === 'ONLINE'
    ? 'All Systems Operational'
    : health?.backend === 'OFFLINE'
    ? 'Backend Offline'
    : 'Systems Degraded';

  const wfCorrection = wfStatuses.CORRECTION_REQUIRED || 0;
  const docCorrection = docsItems.filter((d) => d.status === 'CORRECTION_REQUIRED').length;
  const totalCorrection = wfCorrection + docCorrection;

  const qas = [
    { label: 'Open Cases', desc: 'Browse the supervised investigation portfolio', icon: FolderOpenIcon, to: '/cases', permission: 'cases.view' },
    { label: 'Review Workflow', desc: 'Approvals, send-backs and corrections', icon: ArrowsRightLeftIcon, to: '/workflow', permission: 'workflow.view' },
    { label: 'Review Documents', desc: 'Documents requiring review', icon: DocumentTextIcon, to: '/documents', permission: 'documents.view' },
    { label: 'Review Evidence', desc: 'Chain of custody inventory', icon: ShieldCheckIcon, to: '/evidence', permission: 'evidence.view' },
    { label: 'Upload Document', desc: 'Attach exhibits to an investigation', icon: CloudArrowUpIcon, to: '/documents/upload', permission: 'documents.upload' },
    { label: 'Intelligence Search', desc: 'Semantic search across the case base', icon: MagnifyingGlassIcon, to: '/search', permission: 'cases.view' },
    { label: 'AI Analysis', desc: 'Advisory document intelligence', icon: CpuChipIcon, to: '/ai-analysis', permission: 'documents.verify' },
    { label: 'Safety Center', desc: 'Emergency response and women safety', icon: ShieldCheckIcon, to: '/safety/hub', permission: 'safety.view' },
  ].filter((a) => hasPermission(a.permission));

  const attentionItems = [];
  const awaitingDecision = wfQueue;
  if (hasPermission('workflow.view') && awaitingDecision > 0) {
    attentionItems.push({ label: `${awaitingDecision} workflow action(s) within your review scope`, tone: 'amber', icon: ArrowsRightLeftIcon, to: '/workflow' });
  }
  if (hasPermission('workflow.view') && wfCorrection > 0) {
    attentionItems.push({ label: `${wfCorrection} workflow instance(s) need correction`, tone: 'red', icon: WrenchScrewdriverIcon, to: '/workflow' });
  }
  if (hasPermission('documents.view') && docCorrection > 0) {
    attentionItems.push({ label: `${docCorrection} document(s) flagged for correction`, tone: 'red', icon: DocumentTextIcon, to: '/documents' });
  }
  if (hasPermission('evidence.view') && (evSummary?.integrityIssues || 0) > 0) {
    attentionItems.push({ label: `${evSummary.integrityIssues} evidence item(s) flagged for integrity review`, tone: 'red', icon: ShieldCheckIcon, to: '/evidence' });
  }
  if (hasPermission('cases.view') && (st.pendingReview || 0) > 0) {
    attentionItems.push({ label: `${st.pendingReview} case(s) pending senior review`, tone: 'blue', icon: ScaleIcon, to: '/cases' });
  }
  if (hasPermission('senior.review.view') && srEligible.length > 0) {
    attentionItems.push({ label: `${srEligible.length} investigation(s) awaiting your supervisory approval`, tone: 'amber', icon: CheckBadgeIcon, to: '/senior/dashboard' });
  }

  const activity = [];
  (portfolio || []).forEach((c) => {
    if (c._id) activity.push({ key: `c-${c._id}`, kind: 'case', text: cut(c.title), sub: `${c.caseNumber} · ${label(c.status)}`, time: c.updatedAt, to: `/cases/${c._id}` });
  });
  (docsItems || []).slice(0, 6).forEach((d) => {
    if (d._id && d.caseId?._id) activity.push({ key: `d-${d._id}`, kind: 'document', text: cut(d.title), sub: `${d.documentNumber} · ${d.caseId.caseNumber || ''} · ${label(d.status)}`, time: d.uploadedAt || d.createdAt, to: '/documents' });
  });
  (evidence?.items || []).slice(0, 6).forEach((e) => {
    if (e._id) activity.push({ key: `e-${e._id}`, kind: 'evidence', text: cut(e.title), sub: `${e.evidenceNumber || ''} · ${label(e.status)}`, time: e.updatedAt || e.createdAt, to: '/evidence' });
  });
  const sortedActivity = activity
    .filter((a) => a.time)
    .sort((a, b) => new Date(b.time) - new Date(a.time))
    .slice(0, 10);

  const recentUpdated = casesItems.length ? casesItems[0]?.updatedAt : null;

  const activityMeta = {
    case: { icon: FolderOpenIcon, ring: 'bg-blue-500/10 text-blue-400' },
    document: { icon: DocumentTextIcon, ring: 'bg-cyan-500/10 text-cyan-400' },
    evidence: { icon: FingerPrintIcon, ring: 'bg-violet-500/10 text-violet-400' },
  };

  const workflowStepLabel = (inst) => {
    const steps = inst.steps || [];
    const current = steps.find((s) => s.isCurrent) || steps[Math.max(0, (inst.currentStepNumber || 1) - 1)];
    return current?.name || `Step ${inst.currentStepNumber || 1}`;
  };

  const assignedNames = (c) => {
    const officers = (c.assignedOfficers || []).map((o) => (o.userId && (o.userId.name || o.userId.email)) || o.name).filter(Boolean);
    const investigators = (c.investigators || []).map((i) => i && (i.name || i.email)).filter(Boolean);
    const uniq = Array.from(new Set([...officers, ...investigators]));
    return uniq.length ? uniq.join(', ') : 'Unassigned';
  };

  const showSkeleton = loading && !stats && !cases && !docs && !evSummary && !wfStats;

  return (
    <Layout>
      <div className="pointer-events-none fixed inset-0 z-0 opacity-70" aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" />
        <div className="detectra-grid-bg absolute inset-0" />
      </div>

      <div className="relative z-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-3 flex-wrap">
              Senior Investigation Command
              <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                SENIOR OFFICER
              </span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Supervise investigations, review critical activity, and manage authorized approval workflows.
            </p>
            <WorkflowChainBanner
              chain={['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'COURT_USER', 'CLOSED', 'ARCHIVED']}
              note="You review the investigation submission — approve, send back for correction, or reject. Legal, Super and Court reviews are conditional and opened only on an explicit, audited request."
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheckIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {user?.name || user?.email || 'Senior Officer'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    health?.backend === 'OFFLINE' ? 'bg-red-400' : health?.backend ? 'bg-emerald-400' : 'bg-slate-400'
                  }`}
                  aria-hidden="true"
                />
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
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" aria-hidden="true" />
              {now.toLocaleTimeString()}
            </span>
            <button
              onClick={refreshAll}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors disabled:opacity-60"
              title="Refresh dashboard data"
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {hasPermission('cases.view') && (
          <Reveal>
            <Link
              to="/search"
              className="group flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-4 py-3 mb-6 transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/5"
            >
              <MagnifyingGlassIcon className="w-5 h-5 text-cyan-400 flex-shrink-0" aria-hidden="true" />
              <span className="text-sm text-slate-600 dark:text-slate-400 flex-1">
                Search authorized cases, documents, evidence and investigation records…
              </span>
              <span className="text-[11px] text-slate-500 group-hover:text-cyan-300 transition-colors font-medium">
                Investigation Intelligence <ArrowRightIcon className="inline w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </Link>
          </Reveal>
        )}

        {!showSkeleton && (
          <Reveal>
            <SeniorRoleManual
              casesItems={casesItems}
              srItems={srItems}
              forensicActiveByCase={forensicActiveByCase}
            />
          </Reveal>
        )}

        {!showSkeleton && (
          <Reveal>
            <GlassCard
              title="Requires Attention"
              icon={ExclamationTriangleIcon}
              action={attentionItems.length > 0 && <SectionLink to="/workflow">Review</SectionLink>}
              className={`mb-6 ${attentionItems.length > 0 ? '!border-amber-500/30' : ''}`}
            >
              {attentionItems.length === 0 ? (
                <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400 py-1">
                  <CheckBadgeIcon className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                  All investigations are currently up to date.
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
        ) : (statsError && !stats && casesError && !cases && docsError && !docs && evError && !evSummary && evidenceError && !evidence && wfError && !wfStats && wfQueueError && !wfPending) ? (
          <div className="min-h-[40vh] flex items-center justify-center">
            <div className="max-w-md w-full detectra-glass-card rounded-xl p-8 text-center">
              <ExclamationTriangleIcon className="w-10 h-10 text-red-400 mx-auto mb-4" />
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Senior Investigation Command Unavailable</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">We couldn't load your dashboard data. Please try again.</p>
              <button
                onClick={refreshAll}
                className="detectra-btn-primary text-white text-sm font-medium px-4 py-2 rounded-lg"
              >
                Retry
              </button>
            </div>
          </div>
        ) : (
          <>
            <Reveal>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
                <StatTile label="Active Cases" value={activeCases} icon={FolderOpenIcon} tone="blue" subtext={`${st.pendingReview ?? 0} pending senior review`} />
                <StatTile label="Awaiting My Action" value={wfQueue} icon={ArrowsRightLeftIcon} tone="amber" subtext={`${wfTotal} workflow instances in scope`} />
                <StatTile label="Workflow Actions" value={wfTotal} icon={ScaleIcon} tone="violet" subtext={`${wfStatuses.WAITING_APPROVAL ?? 0} waiting approval`} />
                <StatTile label="Correction Required" value={totalCorrection} icon={WrenchScrewdriverIcon} tone={totalCorrection ? 'red' : 'emerald'} subtext={`${wfCorrection} workflow · ${docCorrection} documents`} />
                <StatTile label="Confidential Cases" value={sensitiveCases.length > 0 ? sensitiveCases.length : (casesItems.filter((c) => c.sensitivity === 'CONFIDENTIAL').length)} icon={LockClosedIcon} tone="indigo" subtext="within clearance" />
                <StatTile label="Documents Awaiting Review" value={docsReview.length} icon={DocumentTextIcon} tone="cyan" subtext={`${docs?.total ?? 0} documents accessible · ${recentUpdated ? `updated ${timeAgo(recentUpdated)}` : ''}`} />
              </div>
            </Reveal>

            <Reveal>
              <GlassCard
                title="Senior Review Queue"
                icon={ArrowsRightLeftIcon}
                action={<SectionLink to="/workflow">Open Workflow</SectionLink>}
                className="mb-6"
              >
                {wfQueueError && !wfPending ? (
                  <SectionError message={wfQueueError} onRetry={loadWorkflowPending} />
                ) : actionableQueue.length === 0 ? (
                  <EmptyState message="Nothing is awaiting your decision right now." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                          <th className="py-2 pr-3 font-medium">Case</th>
                          <th className="py-2 pr-3 font-medium">Title</th>
                          <th className="py-2 pr-3 font-medium">Workflow Step</th>
                          <th className="py-2 pr-3 font-medium">Sensitivity</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 font-medium">Updated</th>
                          <th className="py-2 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {actionableQueue.map((inst) => (
                          <tr key={inst._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 pr-3 font-medium text-cyan-300 whitespace-nowrap">
                              {inst.entity?.caseNumber || inst.caseId || inst.workflowId}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[220px]">
                              <span className="block truncate" title={inst.entity?.caseTitle || inst.definitionName}>
                                {inst.entity?.caseTitle || inst.definitionName}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {workflowStepLabel(inst)}
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              {inst.entity?.caseSensitivity
                                ? <SensitivityBadge level={inst.entity.caseSensitivity} />
                                : <span className="text-[11px] text-slate-600">—</span>}
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={inst.status} /></td>
                            <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(inst.updatedAt)}</td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-2">
                                <RowLink to={`/cases/${inst.entity?.caseId || ''}`}>Open Case</RowLink>
                                {(inst.actionsAllowed || []).length > 0 && inst.entity?.caseId && (
                                  <button
                                    onClick={() => setActionTarget(inst)}
                                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
                                    title={`Available: ${(inst.actionsAllowed || []).map(workflowActionLabel).join(', ')}`}
                                  >
                                    <PencilSquareIcon className="w-3 h-3" aria-hidden="true" />
                                    Take Action
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-3 text-[11px] text-slate-500">
                      {actionableQueue.length} of {wfPending?.total ?? 0} active workflow instance(s) are actionable by your role — actions are enforced by the workflow engine.
                    </p>
                  </div>
                )}
              </GlassCard>
            </Reveal>

            <Reveal>
              <GlassCard
                title="Supervisory Approval Queue"
                icon={CheckBadgeIcon}
                action={<SectionLink to="/cases">Open Cases</SectionLink>}
                className="mb-6"
              >
                {srError && !srPending ? (
                  <SectionError message={srError} onRetry={loadSeniorReviewQueue} />
                ) : srItems.length === 0 ? (
                  <EmptyState message="No investigation submissions are awaiting your supervisory approval." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                          <th className="py-2 pr-3 font-medium">Case</th>
                          <th className="py-2 pr-3 font-medium">Title</th>
                          <th className="py-2 pr-3 font-medium">Submitted By</th>
                          <th className="py-2 pr-3 font-medium">Submitted</th>
                          <th className="py-2 pr-3 font-medium">Sensitivity</th>
                          <th className="py-2 pr-3 font-medium">Round</th>
                          <th className="py-2 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {srItems.map((item) => (
                          <tr key={item._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 pr-3 font-medium text-cyan-300 whitespace-nowrap">
                              {item.caseNumber}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[220px]">
                              <span className="block truncate" title={item.title}>{item.title}</span>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[160px]">
                              <span className="block truncate" title={personName(item.submittedBy)}>
                                {personName(item.submittedBy)}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(item.submittedAt)}</td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <SensitivityBadge level={item.sensitivity} />
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              Round {item.round} · {label(item.roundStatus)}
                            </td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              <RowLink to={`/cases/${item._id}`}>
                                {item.eligible ? 'Review' : 'View'}
                              </RowLink>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-3 text-[11px] text-slate-500">
                      {srEligible.length} of {srPending?.total ?? 0} submission(s) are eligible for your approval — separation of duties excludes cases you authored or created. Approval is supervisory approval of the investigation package, not a final legal or guilt determination.
                    </p>
                  </div>
                )}
              </GlassCard>
            </Reveal>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard title="Workflow Overview" icon={ScaleIcon} action={<SectionLink to="/workflow">Open Workflow</SectionLink>}>
                  {wfError && !wfStats ? (
                    <SectionError message={wfError} onRetry={loadWorkflowStats} />
                  ) : (
                    <>
                      <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 mb-3">
                        <div>
                          <p className="text-sm text-slate-800 dark:text-slate-200 font-medium">Awaiting My Action</p>
                          <p className="text-[11px] text-slate-500">Workflow instances within your review scope</p>
                        </div>
                        <span className="text-lg font-bold text-amber-300">{wfQueue}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 mb-3">
                        {wfItems.map(({ key, label: wfLabel, count, color }) => (
                          <div
                            key={key}
                            className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2 text-center"
                            title={`${wfLabel}: ${count}`}
                          >
                            <p className="text-base font-bold" style={{ color }}>{count}</p>
                            <p className="text-[10px] text-slate-600 dark:text-slate-400 truncate">{wfLabel}</p>
                          </div>
                        ))}
                      </div>
                      <StatusStackedBar items={wfItems} total={wfTotal} labelId="Workflow status" />
                      <p className="mt-3 text-[11px] text-slate-500">
                        Workflow statistics are scoped to the cases and records you are authorized to access.
                      </p>
                    </>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Sensitive Investigations"
                  icon={LockClosedIcon}
                  action={<SectionLink to="/cases">Open Cases</SectionLink>}
                >
                  {casesError && !cases ? (
                    <SectionError message={casesError} onRetry={loadCases} />
                  ) : sensitiveCases.length === 0 ? (
                    <EmptyState message="No confidential cases are currently within your clearance." />
                  ) : (
                    <div className="space-y-2">
                      {sensitiveCases.map((c) => (
                        <Link
                          key={c._id}
                          to={`/cases/${c._id}`}
                          className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-blue-500/40 hover:bg-blue-500/5"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <p className="text-xs font-medium text-cyan-300 whitespace-nowrap">{c.caseNumber}</p>
                            <SensitivityBadge level={c.sensitivity} />
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 truncate mb-1" title={c.title}>{c.title}</p>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>{label(c.status)} · {timeAgo(c.updatedAt)}</span>
                            <span className="text-cyan-400">View</span>
                          </div>
                        </Link>
                      ))}
                      <p className="text-[11px] text-slate-500">
                        SENIOR_OFFICER clearance covers NORMAL and CONFIDENTIAL records. Higher sensitivity levels are not displayed.
                      </p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-2">
                <GlassCard
                  title="Investigation Portfolio"
                  icon={FolderOpenIcon}
                  action={<SectionLink to="/cases">View All Cases</SectionLink>}
                >
                  {casesError && !cases ? (
                    <SectionError message={casesError} onRetry={loadCases} />
                  ) : !cases || (portfolio || []).length === 0 ? (
                    <EmptyState message="No cases are accessible within your current authorization." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                            <th className="py-2 pr-3 font-medium">Case</th>
                            <th className="py-2 pr-3 font-medium">Title</th>
                            <th className="py-2 pr-3 font-medium">Status</th>
                            <th className="py-2 pr-3 font-medium">Sensitivity</th>
                            <th className="py-2 pr-3 font-medium">Assigned Investigator</th>
                            <th className="py-2 pr-3 font-medium">Updated</th>
                            <th className="py-2 font-medium text-right">View</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {(portfolio || []).map((c) => (
                            <tr key={c._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pr-3 font-medium text-cyan-300 whitespace-nowrap">{c.caseNumber}</td>
                              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[220px]">
                                <span className="block truncate" title={c.title}>{c.title}</span>
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={c.status} /></td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><SensitivityBadge level={c.sensitivity} /></td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[160px]">
                                <span className="block truncate" title={assignedNames(c)}>{assignedNames(c)}</span>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(c.updatedAt)}</td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                <RowLink to={`/cases/${c._id}`}>
                                  <EyeIcon className="w-3 h-3 mr-0.5" aria-hidden="true" />
                                  View
                                </RowLink>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-3 text-[11px] text-slate-500">
                        Showing {Math.min((portfolio || []).length, 8)} of {cases?.total ?? 0} cases accessible to your role.
                      </p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Investigator Workload"
                  icon={UserGroupIcon}
                  action={<SectionLink to="/cases">Open Cases</SectionLink>}
                >
                  {casesError && !cases ? (
                    <SectionError message={casesError} onRetry={loadCases} />
                  ) : workload.length === 0 ? (
                    <EmptyState message="No assigned investigator workload can be derived from the authorized case records." />
                  ) : (
                    <div className="space-y-2">
                      {workload.map((w) => (
                        <div key={w.name} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{w.name}</p>
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className="rounded bg-emerald-500/10 text-emerald-300 px-1.5 py-0.5 font-semibold">{w.active} active</span>
                              <span className="rounded bg-slate-700/40 text-slate-700 dark:text-slate-300 px-1.5 py-0.5 font-semibold">{w.total} total</span>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {w.pendingReview > 0 ? `${w.pendingReview} pending review · ` : ''}updated {timeAgo(w.updatedAt)}
                          </p>
                        </div>
                      ))}
                      <p className="text-[11px] text-slate-500">
                        Aggregated from the case records you are authorized to access — no separate monitoring system.
                      </p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="Documents Requiring Review"
                  icon={DocumentTextIcon}
                  action={<SectionLink to="/documents">Open Documents</SectionLink>}
                >
                  {docsError && !docs ? (
                    <SectionError message={docsError} onRetry={loadDocuments} />
                  ) : docsReview.length === 0 ? (
                    <EmptyState message="No documents currently require your review." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                            <th className="py-2 pr-3 font-medium">Document</th>
                            <th className="py-2 pr-3 font-medium">Case</th>
                            <th className="py-2 pr-3 font-medium">Lifecycle</th>
                            <th className="py-2 pr-3 font-medium">Updated</th>
                            <th className="py-2 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {docsReview.slice(0, 6).map((d) => (
                            <tr key={d._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[180px]">
                                <span className="block truncate" title={`${d.title} · ${d.documentNumber}`}>
                                  <span className="text-cyan-300 font-medium">{label(d.documentType)}</span>
                                  <span className="text-slate-600 dark:text-slate-400"> · {cut(d.title, 22)}</span>
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {d.caseId?.caseNumber || '—'}
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={d.status} /></td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(d.uploadedAt || d.updatedAt)}</td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                {d.caseId?._id ? (
                                  <RowLink to={`/cases/${d.caseId._id}`}>Open Case</RowLink>
                                ) : (
                                  <RowLink to="/documents">Documents</RowLink>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-3 text-[11px] text-slate-500">
                        {docsReview.length} of {docs?.total ?? 0} authorized document(s) are pending review or correction.
                      </p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Evidence & Chain of Custody"
                  icon={ShieldCheckIcon}
                  action={<SectionLink to="/evidence">Open Evidence</SectionLink>}
                  className={(evSummary?.integrityIssues || 0) > 0 ? '!border-red-500/40' : ''}
                >
                  {(evError || evidenceError) && !evSummary && !evidence ? (
                    <SectionError message={evError || evidenceError} onRetry={() => { loadEvidenceSummary(); loadEvidence(); }} />
                  ) : (
                    <>
                      {(evSummary?.integrityIssues || 0) > 0 && (
                        <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 flex items-center gap-2.5">
                          <ExclamationTriangleIcon className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
                          <p className="text-xs text-red-300 font-medium">
                            {evSummary.integrityIssues} evidence item(s) flagged for integrity review
                          </p>
                        </div>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center mb-4">
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-slate-800 dark:text-slate-200">{evSummary?.total ?? evidence?.total ?? 0}</p>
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
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Recent evidence records</p>
                      {!evidence || (evidence.items || []).length === 0 ? (
                        <EmptyState message="No evidence records are currently accessible to you." />
                      ) : (
                        <div className="space-y-2">
                          {(evidence.items || []).slice(0, 4).map((e) => (
                            <div key={e._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2 flex items-center justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs text-slate-700 dark:text-slate-300 font-medium truncate">{cut(e.title, 40)}</p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {e.evidenceNumber || '—'} · {e.caseId?.caseNumber || '—'} · {timeAgo(e.updatedAt || e.createdAt)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <StatusBadge status={e.status} />
                                <StatusBadge status={e.integrityStatus || 'NEVER_CHECKED'} />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="Investigation Intelligence"
                  icon={CpuChipIcon}
                  action={hasPermission('documents.view') ? <SectionLink to="/search">Open Intelligence</SectionLink> : undefined}
                >
                  <div
                    className={`mb-3 rounded-lg border p-3 flex items-center gap-3 ${
                      aiOnline
                        ? 'border-emerald-500/20 bg-emerald-500/5'
                        : aiDegraded
                        ? 'border-amber-500/30 bg-amber-500/10'
                        : 'border-red-500/30 bg-red-500/10'
                    }`}
                  >
                    {aiOnline ? (
                      <CheckBadgeIcon className="w-5 h-5 text-emerald-400 flex-shrink-0" aria-hidden="true" />
                    ) : (
                      <ExclamationTriangleIcon className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
                    )}
                    <div>
                      <p className={`text-sm font-semibold ${aiOnline ? 'text-emerald-300' : 'text-red-300'}`}>
                        {aiOnline ? 'AI Service Online' : aiDegraded ? 'AI Service Degraded' : 'AI Service Unavailable'}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {aiOnline ? 'Semantic search & advisory analysis ready' : aiDegraded ? 'Partial capability' : 'Intelligence services are offline'}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-3">
                    Use the existing authorization-first search and analysis tools to query authorized cases, documents and evidence.
                  </p>
                  <Link
                    to="/search"
                    className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 text-xs text-cyan-400 hover:border-cyan-500/40 hover:bg-cyan-500/5 transition-colors"
                  >
                    Open Intelligence Search
                  </Link>
                  {hasPermission('documents.verify') && (
                    <Link
                      to="/ai-analysis"
                      className="mt-2 block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 text-xs text-cyan-400 hover:border-cyan-500/40 hover:bg-cyan-500/5 transition-colors"
                    >
                      Open AI Document Analysis
                    </Link>
                  )}
                  <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
                    AI is advisory only — it never determines guilt, proves authenticity, or replaces senior approval decisions.
                  </p>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Recent Investigation Activity"
                  icon={ClockIcon}
                  action={<SectionLink to="/cases">All Cases</SectionLink>}
                >
                  {sortedActivity.length === 0 ? (
                    <EmptyState message="No recent activity within your authorized records." />
                  ) : (
                    <ul className="space-y-2.5">
                      {sortedActivity.map((a) => {
                        const meta = activityMeta[a.kind] || activityMeta.case;
                        return (
                          <li key={a.key}>
                            <Link to={a.to} className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/5">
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
                    Activity derived from the case, document and evidence records you are authorized to access.
                  </p>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.1}>
                <GlassCard title="Quick Actions" icon={ArrowPathIcon}>
                  {qas.length === 0 ? (
                    <EmptyState message="No quick actions are available for your role right now." />
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {qas.map((a) => (
                        <Link
                          key={a.label}
                          to={a.to}
                          className="flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/5"
                        >
                          <span className="p-1.5 rounded-md bg-cyan-500/10 text-cyan-400 flex-shrink-0">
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
                    Actions shown are limited to the permissions assigned to your role.
                  </p>
                </GlassCard>
              </Reveal>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-2">
                <GlassCard title="System Health" icon={ArrowPathIcon}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y divide-slate-200 dark:divide-slate-800/60 sm:divide-y-0">
                    <HealthIndicator label="Backend API" state={health?.backend || 'UNKNOWN'} sub={health?.uptime ? `Uptime ${Math.floor(health.uptime)}s` : undefined} />
                    <HealthIndicator label="Database" state={health?.database || 'UNKNOWN'} sub="MongoDB · DETECTRA" />
                    <HealthIndicator
                      label="AI Service"
                      state={aiHealth ? (aiHealth.state === 'ONLINE' ? 'ONLINE' : aiHealth.state === 'DEGRADED' ? 'DEGRADED' : 'OFFLINE') : 'UNKNOWN'}
                      sub={aiOnline ? 'Advisory intelligence ready' : aiDegraded ? 'Partial capability' : aiHealth?.state === 'OFFLINE' ? 'AI Service Unavailable' : undefined}
                    />
                    <HealthIndicator label="Authentication" state={health?.authentication || 'UNKNOWN'} sub="Firebase Auth" />
                  </div>
                </GlassCard>
              </Reveal>
            </div>

            <p className="text-[11px] text-slate-600 text-center pb-2">
              DETECTRA · Senior Investigation Command · Data shown is scoped to the records and permissions authorized for your role
            </p>
          </>
        )}
      </div>

      {actionTarget && (
        <WorkflowActions
          instance={actionTarget}
          onClose={() => setActionTarget(null)}
          onPerformed={() => { setActionTarget(null); loadWorkflowPending(); loadWorkflowStats(); }}
        />
      )}
    </Layout>
  );
}