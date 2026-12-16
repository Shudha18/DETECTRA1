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
import superReviewService from '../../services/superReview.service';
import { describeApiError } from '../../utils/requestErrors';
import { workflowActionLabel } from '../../utils/workflowOptions';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import SuperRoleManual from '../../components/common/SuperRoleManual';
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
  FingerPrintIcon,
  LockClosedIcon,
  PencilSquareIcon,
  EyeIcon,
  BoltIcon,
  ChartBarIcon,
  ArrowTrendingUpIcon,
  ShieldExclamationIcon,
  SignalIcon,
  FlagIcon,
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
const ESCALATED_WORKFLOW_STATUSES = new Set(['WAITING_APPROVAL', 'IN_PROGRESS', 'SENT_BACK', 'CORRECTION_REQUIRED']);
const PRIORITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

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
  return <div className="animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/40 h-44" aria-hidden="true" />;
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
        {items.map((it) =>
          it.count > 0 ? (
            <span key={it.key} className="inline-flex items-center text-[11px] text-slate-600 dark:text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full mr-1.5" style={{ backgroundColor: it.color }} aria-hidden="true" />
              {it.label}: {it.count}
            </span>
          ) : null
        )}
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

export default function SuperOfficerDashboard() {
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
  const [srQueue, setSrQueue] = useState(null);
  const [srQueueError, setSrQueueError] = useState(null);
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
      setEvSummary(body?.summary || body || {});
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

  const loadSuperQueue = useCallback(async () => {
    setSrQueueError(null);
    try {
      const res = await superReviewService.list({ limit: 50 });
      const body = res.data.data || res.data;
      setSrQueue({ items: body.items || [], total: body.total ?? (body.items || []).length });
    } catch (err) {
      setSrQueue(null);
      setSrQueueError(describeApiError(err, 'Super officer review queue unavailable'));
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([
      loadStats(), loadCases(), loadDocuments(), loadEvidenceSummary(), loadEvidence(),
      loadWorkflowStats(), loadWorkflowPending(), loadSuperQueue(), loadHealth(), loadAiHealth(),
    ]);
    setRefreshing(false);
  }, [loadStats, loadCases, loadDocuments, loadEvidenceSummary, loadEvidence, loadWorkflowStats, loadWorkflowPending, loadSuperQueue, loadHealth, loadAiHealth]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      await Promise.allSettled([
        loadStats(), loadCases(), loadDocuments(), loadEvidenceSummary(), loadEvidence(),
        loadWorkflowStats(), loadWorkflowPending(), loadSuperQueue(), loadHealth(), loadAiHealth(),
      ]);
      if (!cancelled) setLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, [loadStats, loadCases, loadDocuments, loadEvidenceSummary, loadEvidence, loadWorkflowStats, loadWorkflowPending, loadSuperQueue, loadHealth, loadAiHealth]);

  const st = stats || {};
  const activeCases = (st.open ?? 0) + (st.underInvestigation ?? 0);

  const wfStatuses = wfStats?.statusCounts || {};
  const wfTotal = wfStats?.total ?? 0;
  const wfItems = Object.entries(WORKFLOW_STATUS_META).map(([key, meta]) => ({
    key,
    label: meta.label,
    count: wfStatuses[key] || 0,
    color: meta.color,
  }));

  const pendingItems = wfPending?.items || [];
  const srItems = srQueue?.items || [];
  const actionableQueue = pendingItems
    .filter((i) => (i.actionsAllowed || []).length > 0)
    .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  const actionableCount = actionableQueue.length;
  const awaitingActionTotal = wfPending?.total ?? 0;

  const docsItems = docs?.items || [];
  const docsReview = docsItems.filter((d) => DOC_REVIEW_STATUSES.has(d.status));
  const docsCorrection = docsItems.filter((d) => d.status === 'CORRECTION_REQUIRED').length;

  const casesItems = cases?.items || [];
  const sensitiveCases = casesItems
    .filter((c) => c.sensitivity === 'CONFIDENTIAL' || c.sensitivity === 'SENSITIVE')
    .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));

  const workflowStepLabel = (inst) => {
    const steps = inst.steps || [];
    const current = steps.find((s) => s.isCurrent) || steps[Math.max(0, (inst.currentStepNumber || 1) - 1)];
    return current?.name || `Step ${inst.currentStepNumber || 1}`;
  };

  const caseWorkflows = {};
  pendingItems.forEach((inst) => {
    if (!inst.caseId) return;
    const key = String(inst.caseId);
    if (!caseWorkflows[key]) caseWorkflows[key] = { step: workflowStepLabel(inst), status: inst.status, updatedAt: inst.updatedAt, actions: inst.actionsAllowed || [] };
  });

  const escalationReasons = (c) => {
    const reasons = [];
    const wf = c._id && caseWorkflows[String(c._id)];
    if (c.sensitivity === 'CONFIDENTIAL' || c.sensitivity === 'SENSITIVE') reasons.push('Sensitive');
    if (c.priority === 'CRITICAL' || c.priority === 'HIGH') reasons.push(`${c.priority} priority`);
    if (wf && (wf.status === 'WAITING_APPROVAL' || wf.status === 'IN_PROGRESS')) reasons.push(`Workflow: ${wf.step || label(wf.status)}`);
    if (c.status === 'PENDING_REVIEW') reasons.push('Pending review');
    if (wf && (wf.status === 'SENT_BACK' || wf.status === 'CORRECTION_REQUIRED')) reasons.push(label(wf.status));
    return reasons;
  };

  const escalated = casesItems
    .map((c) => ({ case: c, reasons: escalationReasons(c) }))
    .filter((entry) => {
      const c = entry.case;
      if (!ACTIVE_CASE_STATUSES.has(c.status)) return false;
      const wf = c._id && caseWorkflows[String(c._id)];
      const needsCommand =
        c.sensitivity === 'CONFIDENTIAL' || c.sensitivity === 'SENSITIVE' ||
        c.priority === 'CRITICAL' || c.priority === 'HIGH' ||
        (wf && ESCALATED_WORKFLOW_STATUSES.has(wf.status)) ||
        c.status === 'PENDING_REVIEW';
      return needsCommand;
    })
    .sort((a, b) =>
      (PRIORITY_RANK[a.case.priority] ?? 3) - (PRIORITY_RANK[b.case.priority] ?? 3) ||
      new Date(b.case.updatedAt || 0) - new Date(a.case.updatedAt || 0)
    );

  const assembledCases = casesItems.map((c) => {
    const wf = c._id && caseWorkflows[String(c._id)];
    return { case: c, workflow: wf || null };
  });
  const oversightList = assembledCases
    .sort((a, b) => {
      const as = ACTIVE_CASE_STATUSES.has(a.case.status) ? 0 : 1;
      const bs = ACTIVE_CASE_STATUSES.has(b.case.status) ? 0 : 1;
      if (as !== bs) return as - bs;
      const ae = escalationReasons(a.case).length;
      const be = escalationReasons(b.case).length;
      if (ae !== be) return be - ae;
      return new Date(b.case.updatedAt || 0) - new Date(a.case.updatedAt || 0);
    })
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
  const wfSentBack = wfStatuses.SENT_BACK || 0;
  const wfWaiting = wfStatuses.WAITING_APPROVAL || 0;
  const totalCorrection = wfCorrection + wfSentBack + docsCorrection;

  const sensitiveCount = sensitiveCases.length;
  const escalatedCount = escalated.length;

  const attentionItems = [];
  const attentionTime = () => {
    const recent = [...pendingItems.map((i) => i.updatedAt), ...casesItems.map((c) => c.updatedAt), ...docsItems.map((d) => d.updatedAt)].filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0];
    return recent || null;
  };
  if (hasPermission('workflow.view') && actionableCount > 0) {
    attentionItems.push({ label: `${actionableCount} super-level workflow decision(s) awaiting action`, tone: 'amber', icon: ArrowsRightLeftIcon, to: '/workflow', time: attentionTime() });
  }
  if (hasPermission('workflow.view') && (wfCorrection > 0 || wfSentBack > 0)) {
    attentionItems.push({ label: `${wfCorrection + wfSentBack} workflow instance(s) sent back or requiring correction`, tone: 'red', icon: WrenchScrewdriverIcon, to: '/workflow', time: attentionTime() });
  }
  if (hasPermission('documents.view') && docsCorrection > 0) {
    attentionItems.push({ label: `${docsCorrection} document(s) flagged for correction`, tone: 'red', icon: DocumentTextIcon, to: '/documents', time: attentionTime() });
  }
  if (hasPermission('super.review.view') && (srQueue?.total || 0) > 0) {
    attentionItems.push({ label: `${srQueue.total} case(s) awaiting higher-command (super) review`, tone: 'blue', icon: ScaleIcon, to: '/cases', time: attentionTime() });
  }
  if (hasPermission('evidence.view') && (evSummary?.integrityIssues || 0) > 0) {
    attentionItems.push({ label: `${evSummary.integrityIssues} evidence item(s) flagged for integrity review`, tone: 'red', icon: ShieldExclamationIcon, to: '/evidence', time: attentionTime() });
  }
  if ((st.critical || 0) > 0) {
    attentionItems.push({ label: `${st.critical} critical investigation(s) in progress`, tone: 'red', icon: BoltIcon, to: '/cases', time: attentionTime() });
  }
  if ((st.pendingReview || 0) > 0) {
    attentionItems.push({ label: `${st.pendingReview} case(s) pending review`, tone: 'blue', icon: ScaleIcon, to: '/cases', time: attentionTime() });
  }

  const activity = [];
  assembledCases.slice(0, 6).forEach(({ case: c, workflow }) => {
    if (c._id) activity.push({
      key: `c-${c._id}`,
      kind: 'case',
      text: cut(c.title),
      sub: workflow ? `${c.caseNumber} · ${workflow.step ? `${workflow.step} · ` : ''}${label(c.status)}` : `${c.caseNumber} · ${label(c.status)}`,
      time: c.updatedAt,
      to: `/cases/${c._id}`,
    });
  });
  (docsItems || []).slice(0, 5).forEach((d) => {
    if (d._id && d.caseId?._id) activity.push({ key: `d-${d._id}`, kind: 'document', text: cut(d.title), sub: `${d.documentNumber} · ${d.caseId.caseNumber || ''} · ${label(d.status)}`, time: d.uploadedAt || d.createdAt, to: `/cases/${d.caseId._id}` });
  });
  (evidence?.items || []).slice(0, 5).forEach((e) => {
    if (e._id) activity.push({ key: `e-${e._id}`, kind: 'evidence', text: cut(e.title), sub: `${e.evidenceNumber || ''} · ${label(e.status)}`, time: e.updatedAt || e.createdAt, to: '/evidence' });
  });
  pendingItems.slice(0, 5).forEach((inst) => {
    if (inst._id) activity.push({ key: `w-${inst._id}`, kind: 'workflow', text: cut(inst.definitionName || inst.definitionKey), sub: `${inst.entity?.caseNumber || ''} · ${workflowStepLabel(inst)} · ${label(inst.status)}`, time: inst.updatedAt, to: inst.entity?.caseId ? `/cases/${inst.entity.caseId}` : '/workflow' });
  });
  const sortedActivity = activity
    .filter((a) => a.time)
    .sort((a, b) => new Date(b.time) - new Date(a.time))
    .slice(0, 10);

  const activityMeta = {
    case: { icon: FolderOpenIcon, ring: 'bg-blue-500/10 text-blue-400' },
    document: { icon: DocumentTextIcon, ring: 'bg-cyan-500/10 text-cyan-400' },
    evidence: { icon: FingerPrintIcon, ring: 'bg-violet-500/10 text-violet-400' },
    workflow: { icon: ArrowsRightLeftIcon, ring: 'bg-amber-500/10 text-amber-400' },
  };

  const ownerNames = (c) => {
    const officers = (c.assignedOfficers || []).map((o) => (o.userId && (o.userId.name || o.userId.email)) || o.name).filter(Boolean);
    const investigators = (c.investigators || []).map((i) => i && (i.name || i.email)).filter(Boolean);
    const senior = c.seniorOfficer && (c.seniorOfficer.name || c.seniorOfficer.email);
    const names = [...officers, ...investigators];
    if (senior) names.unshift(`${senior} (Senior)`);
    const uniq = Array.from(new Set(names));
    return uniq.length ? uniq.join(', ') : 'Unassigned';
  };

  const qas = [
    { label: 'Open Cases', desc: 'Command oversight of the investigation portfolio', icon: FolderOpenIcon, to: '/cases', permission: 'cases.view' },
    { label: 'Review Workflow', desc: 'Approvals, send-backs and super-level decisions', icon: ArrowsRightLeftIcon, to: '/workflow', permission: 'workflow.view' },
    { label: 'Review Documents', desc: 'Documents requiring verification', icon: DocumentTextIcon, to: '/documents', permission: 'documents.view' },
    { label: 'Review Evidence', desc: 'Chain of custody inventory', icon: ShieldCheckIcon, to: '/evidence', permission: 'evidence.view' },
    { label: 'Intelligence Search', desc: 'Authorization-first semantic search', icon: MagnifyingGlassIcon, to: '/search', permission: 'cases.view' },
    { label: 'AI Analysis', desc: 'Advisory document intelligence', icon: CpuChipIcon, to: '/ai-analysis', permission: 'documents.verify' },
  ].filter((a) => hasPermission(a.permission));

  const showSkeleton = loading && !stats && !cases && !docs && !evSummary && !wfStats;

  const attentionToneMap = {
    red: 'border-red-500/25 bg-red-500/5 hover:border-red-400/50 hover:bg-red-500/10',
    amber: 'border-amber-500/25 bg-amber-500/5 hover:border-amber-400/50 hover:bg-amber-500/10',
    blue: 'border-blue-500/25 bg-blue-500/5 hover:border-blue-400/50 hover:bg-blue-500/10',
  };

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
              Investigation Command
              <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                SUPER OFFICER
              </span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Oversee escalated investigations, supervise critical workflows, and maintain operational visibility across authorized cases.
            </p>
            <WorkflowChainBanner
              chain={['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'COURT_USER', 'CLOSED', 'ARCHIVED']}
              note="Higher-command review opens only by explicit escalation after Senior approval — approve, send back or reject. Court review is a later, separate conditional stage."
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheckIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {user?.name || user?.email || 'Super Officer'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <SignalIcon className="w-3.5 h-3.5" aria-hidden="true" />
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
                Search all records, documents and evidence you are authorized to access…
              </span>
              <span className="text-[11px] text-slate-500 group-hover:text-cyan-300 transition-colors font-medium">
                Investigation Intelligence <ArrowRightIcon className="inline w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </Link>
          </Reveal>
        )}

        {!showSkeleton && (
          <Reveal>
            <SuperRoleManual casesItems={casesItems} srItems={srItems} />
          </Reveal>
        )}

        {!showSkeleton && (
          <Reveal>
            <GlassCard
              title="Requires Attention"
              icon={ExclamationTriangleIcon}
              action={attentionItems.length > 0 ? <SectionLink to="/workflow">Review</SectionLink> : undefined}
              className={`mb-6 ${attentionItems.length > 0 ? '!border-amber-500/30' : ''}`}
            >
              {attentionItems.length === 0 ? (
                <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400 py-1">
                  <CheckBadgeIcon className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                  No critical investigation actions require your attention.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {attentionItems.slice(0, 6).map((item) => (
                    <Link
                      key={`${item.tone}-${item.label}`}
                      to={item.to}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${attentionToneMap[item.tone] || attentionToneMap.amber}`}
                    >
                      <span className={`p-1 rounded-md bg-${item.tone === 'red' ? 'red' : item.tone}-500/15 text-${item.tone === 'red' ? 'red' : item.tone}-400 flex-shrink-0`}>
                        <item.icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs text-slate-800 dark:text-slate-200 leading-tight">
                        {item.label}
                        {item.time && <span className="block text-[10px] text-slate-500 mt-0.5">Latest: {timeAgo(item.time)}</span>}
                      </span>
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
        ) : (statsError && !stats && casesError && !cases && docsError && !docs && evError && !evSummary && evidenceError && !evidence && wfError && !wfStats && wfQueueError && !wfPending && srQueueError && !srQueue) ? (
          <div className="min-h-[40vh] flex items-center justify-center">
            <div className="max-w-md w-full detectra-glass-card rounded-xl p-8 text-center">
              <ExclamationTriangleIcon className="w-10 h-10 text-red-400 mx-auto mb-4" />
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Investigation Command Unavailable</h2>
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
                <StatTile label="Active Investigations" value={activeCases} icon={BoltIcon} tone="blue" subtext={`${st.total ?? 0} in command scope`} />
                <StatTile label="Escalated Cases" value={escalatedCount} icon={FlagIcon} tone="red" subtext={`${(st.critical ?? 0) + (st.highPriority ?? 0)} critical or high priority`} />
                <StatTile label="Awaiting Super Action" value={actionableCount} icon={ArrowsRightLeftIcon} tone="amber" subtext={`${awaitingActionTotal} workflow instances in scope`} />
                <StatTile label="Sensitive Investigations" value={sensitiveCount} icon={LockClosedIcon} tone="indigo" subtext="CONFIDENTIAL + SENSITIVE within clearance" />
                <StatTile label="Correction Required" value={totalCorrection} icon={WrenchScrewdriverIcon} tone={totalCorrection ? 'red' : 'emerald'} subtext={`${wfCorrection + wfSentBack} workflow · ${docsCorrection} documents`} />
                <StatTile label="Awaiting Approval" value={wfWaiting} icon={ScaleIcon} tone="violet" subtext={`${wfTotal} total workflow instances`} />
              </div>
            </Reveal>

            <Reveal>
              <GlassCard
                title="Escalated Investigations"
                icon={FlagIcon}
                action={<SectionLink to="/cases">Open Cases</SectionLink>}
                className="mb-6"
              >
                {casesError && !cases ? (
                  <SectionError message={casesError} onRetry={loadCases} />
                ) : escalated.length === 0 ? (
                  <EmptyState message="No cases currently require higher-level investigation attention." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                          <th className="py-2 pr-3 font-medium">Case</th>
                          <th className="py-2 pr-3 font-medium">Title</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 font-medium">Sensitivity</th>
                          <th className="py-2 pr-3 font-medium">Workflow Step</th>
                          <th className="py-2 pr-3 font-medium">Assigned / Senior</th>
                          <th className="py-2 pr-3 font-medium">Updated</th>
                          <th className="py-2 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {escalated.slice(0, 8).map(({ case: c, reasons }) => (
                          <tr key={c._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 pr-3 font-medium text-cyan-300 whitespace-nowrap">{c.caseNumber}</td>
                            <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[200px]">
                              <span className="block truncate" title={c.title}>{c.title}</span>
                              <span className="inline-flex flex-wrap gap-1 mt-1">
                                {reasons.slice(0, 3).map((r) => (
                                  <span key={r} className="inline-flex items-center rounded-full border border-red-500/25 bg-red-500/10 px-1.5 py-px text-[9px] font-medium text-red-300">{r}</span>
                                ))}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={c.status} /></td>
                            <td className="py-2.5 pr-3 whitespace-nowrap"><SensitivityBadge level={c.sensitivity} /></td>
                            <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {c._id && caseWorkflows[String(c._id)] ? workflowStepLabel({ caseId: c._id, ...caseWorkflows[String(c._id)] }) : '—'}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[160px]">
                              <span className="block truncate" title={ownerNames(c)}>{ownerNames(c)}</span>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(c.updatedAt)}</td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-2">
                                <RowLink to={`/cases/${c._id}`}>Open Case</RowLink>
                                {c._id && caseWorkflows[String(c._id)] && (
                                  <RowLink to="/workflow">Workflow</RowLink>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-3 text-[11px] text-slate-500">
                      Derived from real case state — sensitive records, priority, pending-review and workflow items await command attention. No separate escalation subsystem exists.
                    </p>
                  </div>
                )}
              </GlassCard>
            </Reveal>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="My Action Queue"
                  icon={ArrowsRightLeftIcon}
                  action={<SectionLink to="/workflow">Open Workflow</SectionLink>}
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
                            <th className="py-2 pr-3 font-medium">Workflow</th>
                            <th className="py-2 pr-3 font-medium">Current Step</th>
                            <th className="py-2 pr-3 font-medium">Sensitivity</th>
                            <th className="py-2 pr-3 font-medium">Status</th>
                            <th className="py-2 pr-3 font-medium">Updated</th>
                            <th className="py-2 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {actionableQueue.slice(0, 8).map((inst) => (
                            <tr key={inst._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pr-3 font-medium text-cyan-300 whitespace-nowrap">
                                {inst.entity?.caseNumber || inst.caseId || inst.workflowId}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[180px]">
                                <span className="block truncate" title={inst.definitionName || inst.definitionKey}>
                                  {inst.definitionName || inst.definitionKey}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">{workflowStepLabel(inst)}</td>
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
                        {actionableCount} of {awaitingActionTotal} active workflow instance(s) are actionable by your role (SUPER_OFFICER command chain may act for SENIOR and INVESTIGATION steps). The workflow engine enforces every action.
                      </p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="Workflow Command Overview" icon={ChartBarIcon} action={<SectionLink to="/workflow">Open Workflow</SectionLink>}>
                  {wfError && !wfStats ? (
                    <SectionError message={wfError} onRetry={loadWorkflowStats} />
                  ) : (
                    <>
                      <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 mb-3">
                        <div>
                          <p className="text-sm text-slate-800 dark:text-slate-200 font-medium">Awaiting My Action</p>
                          <p className="text-[11px] text-slate-500">Workflow instances actionable by your role</p>
                        </div>
                        <span className="text-lg font-bold text-amber-300">{actionableCount}</span>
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
            </div>

            <Reveal>
              <GlassCard
                title="Conditional Super Officer Review Queue"
                icon={ScaleIcon}
                action={<SectionLink to="/cases">Open Cases</SectionLink>}
                className="mb-6"
              >
                {srQueueError && !srQueue ? (
                  <SectionError message={srQueueError} onRetry={loadSuperQueue} />
                ) : srItems.length === 0 ? (
                  <EmptyState message="No cases have been flagged for higher-command review. Super officer review is conditional: officers explicitly request it with a reason — it is never triggered automatically by sensitivity, document type, or AI signals." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                          <th className="py-2 pr-3 font-medium">Case</th>
                          <th className="py-2 pr-3 font-medium">Request Reason</th>
                          <th className="py-2 pr-3 font-medium">Senior Review</th>
                          <th className="py-2 pr-3 font-medium">Legal Review</th>
                          <th className="py-2 pr-3 font-medium">Sensitivity</th>
                          <th className="py-2 pr-3 font-medium">Round</th>
                          <th className="py-2 pr-3 font-medium">Requested</th>
                          <th className="py-2 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {srItems.slice(0, 8).map((item) => (
                          <tr key={item._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 pr-3">
                              <Link to={`/cases/${item._id}`} className="block">
                                <span className="font-medium text-cyan-300 whitespace-nowrap">{item.caseNumber}</span>
                                <span className="block truncate max-w-[180px] text-slate-600 dark:text-slate-400 text-xs" title={item.title}>{item.title}</span>
                              </Link>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[200px]">
                              <span className="block truncate" title={item.superOfficerReviewReason || ''}>
                                {cut(item.superOfficerReviewReason, 40)}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <span className="text-[11px] text-slate-600 dark:text-slate-400">{label(item.seniorReviewStatus)}</span>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <span className="text-[11px] text-slate-600 dark:text-slate-400">{item.legalReviewRequired ? label(item.legalReviewStatus) : 'Not required'}</span>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap"><SensitivityBadge level={item.sensitivity} /></td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                R{item.round} · Pending
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(item.requestedAt)}</td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              {item.eligible ? (
                                <RowLink to={`/cases/${item._id}`}>Review</RowLink>
                              ) : (
                                <span className="text-[10px] text-slate-500" title="This officer requested the review and cannot decide it (separation of duties)">Self-requested</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-3 text-[11px] text-slate-500">
                      Only cases explicitly flagged for higher-command review with a pending super round appear here —
                      never auto-triggered by sensitivity, document type, or AI signals. Approval is supervisory only and
                      never closes or archives a case.
                    </p>
                  </div>
                )}
              </GlassCard>
            </Reveal>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-2">
                <GlassCard
                  title="Case Oversight"
                  icon={FolderOpenIcon}
                  action={<SectionLink to="/cases">View All Cases</SectionLink>}
                >
                  {casesError && !cases ? (
                    <SectionError message={casesError} onRetry={loadCases} />
                  ) : !cases || oversightList.length === 0 ? (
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
                            <th className="py-2 pr-3 font-medium">Current Owner</th>
                            <th className="py-2 pr-3 font-medium">Updated</th>
                            <th className="py-2 font-medium text-right">View</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {oversightList.map(({ case: c }) => (
                            <tr key={c._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pr-3 font-medium text-cyan-300 whitespace-nowrap">{c.caseNumber}</td>
                              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[200px]">
                                <span className="block truncate" title={c.title}>{c.title}</span>
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={c.status} /></td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><SensitivityBadge level={c.sensitivity} /></td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[150px]">
                                <span className="block truncate" title={ownerNames(c)}>{ownerNames(c)}</span>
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
                        Showing {Math.min(oversightList.length, 8)} of {cases?.total ?? 0} cases accessible to your role — active, escalated and sensitive cases first.
                      </p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="Investigation Performance" icon={ArrowTrendingUpIcon} action={<SectionLink to="/cases">Cases</SectionLink>}>
                  {statsError && !stats ? (
                    <SectionError message={statsError} onRetry={loadStats} />
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2 mb-3">
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2 text-center" title="Commands-in-scope authorized cases">
                          <p className="text-base font-bold text-slate-800 dark:text-slate-200">{st.total ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Total Cases</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2 text-center">
                          <p className="text-base font-bold text-blue-300">{activeCases}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Active</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2 text-center">
                          <p className="text-base font-bold text-amber-300">{st.pendingReview ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Pending Review</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2 text-center">
                          <p className="text-base font-bold text-violet-300">{st.onHold ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">On Hold</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 mb-3">
                        <span className="inline-flex items-center text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="w-1.5 h-1.5 rounded-full mr-1.5 bg-red-400" aria-hidden="true" />
                          Critical: {st.critical ?? 0}
                        </span>
                        <span className="inline-flex items-center text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="w-1.5 h-1.5 rounded-full mr-1.5 bg-amber-400" aria-hidden="true" />
                          High: {st.highPriority ?? 0}
                        </span>
                        <span className="inline-flex items-center text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="w-1.5 h-1.5 rounded-full mr-1.5 bg-red-400" aria-hidden="true" />
                          Rejected: {st.rejected ?? 0}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Investigator workload</p>
                      {workload.length === 0 ? (
                        <p className="text-[11px] text-slate-500">No assigned investigator workload can be derived from the authorized case records.</p>
                      ) : (
                        <div className="space-y-2">
                          {workload.map((w) => (
                            <div key={w.name} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2">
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
                        </div>
                      )}
                      <p className="mt-3 text-[11px] text-slate-500">
                        Aggregated from real case/workflow statistics within your authorization — no separate analytics backend.
                      </p>
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="Sensitive Investigations"
                  icon={LockClosedIcon}
                  action={<SectionLink to="/cases">Open Cases</SectionLink>}
                >
                  {casesError && !cases ? (
                    <SectionError message={casesError} onRetry={loadCases} />
                  ) : sensitiveCases.length === 0 ? (
                    <EmptyState message="No confidential or sensitive cases are currently within your clearance." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                            <th className="py-2 pr-3 font-medium">Case</th>
                            <th className="py-2 pr-3 font-medium">Sensitivity</th>
                            <th className="py-2 pr-3 font-medium">Status</th>
                            <th className="py-2 pr-3 font-medium">Workflow Step</th>
                            <th className="py-2 pr-3 font-medium">Updated</th>
                            <th className="py-2 font-medium text-right">View</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {sensitiveCases.slice(0, 6).map((c) => (
                            <tr key={c._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[200px]">
                                <span className="block truncate" title={`${c.caseNumber} · ${c.title}`}>
                                  <span className="text-cyan-300 font-medium">{c.caseNumber}</span>
                                  <span className="text-slate-600 dark:text-slate-400"> · {cut(c.title, 26)}</span>
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><SensitivityBadge level={c.sensitivity} /></td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={c.status} /></td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {c._id && caseWorkflows[String(c._id)] ? workflowStepLabel({ caseId: c._id, ...caseWorkflows[String(c._id)] }) : '—'}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(c.updatedAt)}</td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                <RowLink to={`/cases/${c._id}`}>View</RowLink>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-3 text-[11px] text-slate-500">
                        SUPER_OFFICER clearance covers NORMAL, CONFIDENTIAL and SENSITIVE records. HIGHLY_CLASSIFIED records are never displayed without SUPER_ADMIN clearance.
                      </p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Document Review & Verification"
                  icon={DocumentTextIcon}
                  action={<SectionLink to="/documents">Open Documents</SectionLink>}
                >
                  {docsError && !docs ? (
                    <SectionError message={docsError} onRetry={loadDocuments} />
                  ) : docsReview.length === 0 ? (
                    <EmptyState message="No documents currently require your attention." />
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
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-2">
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
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-emerald-300">{evSummary?.released ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Released</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-teal-300">{evSummary?.returned ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Returned</p>
                        </div>
                        <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2">
                          <p className="text-base font-bold text-cyan-300">{evSummary?.integrityChecked ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Integrity Checked</p>
                        </div>
                        <div className={`rounded-lg px-2 py-2 ${(evSummary?.integrityIssues || 0) > 0 ? 'bg-red-500/10' : 'bg-white/60 dark:bg-slate-900/40'}`}>
                          <p className={`text-base font-bold ${(evSummary?.integrityIssues || 0) > 0 ? 'text-red-300' : 'text-slate-800 dark:text-slate-200'}`}>{evSummary?.integrityIssues ?? 0}</p>
                          <p className="text-[10px] text-slate-600 dark:text-slate-400">Integrity Issues</p>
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

              <Reveal delay={0.05}>
                <GlassCard
                  title="Integrity & Risk Indicators"
                  icon={ShieldExclamationIcon}
                  action={<SectionLink to="/evidence">Evidence</SectionLink>}
                >
                  <div className="space-y-2.5">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200">Evidence Integrity</p>
                        <p className="text-[11px] text-slate-500">Verified records within authorization</p>
                      </div>
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${(evSummary?.integrityIssues || 0) > 0 ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>
                        {(evSummary?.integrityIssues || 0) > 0 ? 'ACTION REQUIRED' : 'OK'}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200">Document Correction Load</p>
                        <p className="text-[11px] text-slate-500">Documents awaiting rework</p>
                      </div>
                      <span className={`text-base font-bold ${docsCorrection > 0 ? 'text-red-300' : 'text-slate-800 dark:text-slate-200'}`}>{docsCorrection}</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200">Workflow Backlog</p>
                        <p className="text-[11px] text-slate-500">Waiting / sent back / correction</p>
                      </div>
                      <span className={`text-base font-bold ${wfWaiting + wfCorrection + wfSentBack > 0 ? 'text-amber-300' : 'text-slate-800 dark:text-slate-200'}`}>{wfWaiting + wfCorrection + wfSentBack}</span>
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
                    Indicators are derived from real backend state. No risk scores are manufactured — evidence integrity, correction load and workflow backlog come directly from the APIs you can access.
                  </p>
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
                    Use the existing authorization-first search and analysis tools. Results are scoped to your RBAC, ACL, sensitivity clearance and case access.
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
                    AI is advisory only — it never determines guilt, makes legal decisions, proves authenticity, or replaces investigator judgment or approval authority.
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
                    Activity derived from authorized cases, documents, evidence and workflow progress — no global audit data is exposed.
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
                    SUPER_OFFICER has no user administration, permission or security-configuration controls. This view is investigation-command focused.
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
              DETECTRA · Investigation Command · Data shown is scoped to the records and permissions authorized for your role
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