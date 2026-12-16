import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import StatusBadge from '../../components/common/StatusBadge';
import useAuth from '../../hooks/useAuth';
import adminService from '../../services/admin.service';
import workflowService from '../../services/workflow.service';
import auditService from '../../services/audit.service';
import userService from '../../services/user.service';
import { describeApiError } from '../../utils/requestErrors';
import { formatDate } from '../../utils/helpers';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import DocumentRowTable from '../../components/documents/DocumentRowTable';
import SuperAdminRoleManual from '../../components/common/SuperAdminRoleManual';
import {
  UsersIcon,
  UserGroupIcon,
  FolderOpenIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
  ArrowsRightLeftIcon,
  ShieldExclamationIcon,
  BellAlertIcon,
  ServerIcon,
  CpuChipIcon,
  CheckBadgeIcon,
  ArrowRightIcon,
  ClockIcon,
  ClipboardDocumentListIcon,
  MapPinIcon,
  MagnifyingGlassIcon,
  ExclamationTriangleIcon,
  WrenchScrewdriverIcon,
  ArrowPathIcon,
  KeyIcon,
  FingerPrintIcon,
  LockClosedIcon,
  LockOpenIcon,
  EyeIcon,
} from '@heroicons/react/24/outline';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const ROLE_COLORS = {
  SUPER_ADMIN: '#f43f5e',
  INVESTIGATION_OFFICER: '#3b82f6',
  SENIOR_OFFICER: '#6366f1',
  SUPER_OFFICER: '#a855f7',
  FORENSIC_OFFICER: '#10b981',
  LEGAL_OFFICER: '#f59e0b',
  COURT_USER: '#fb923c',
  AUDITOR: '#64748b',
  SAFETY_RESPONDER: '#ec4899',
  WOMEN_USER: '#f43f5e',
  READ_ONLY_OFFICER: '#14b8a6',
};

const ROLE_LABELS = {
  SUPER_ADMIN: 'Super Administrator',
  INVESTIGATION_OFFICER: 'Investigation Officer',
  SENIOR_OFFICER: 'Senior Officer',
  SUPER_OFFICER: 'Super Officer',
  FORENSIC_OFFICER: 'Forensic Officer',
  LEGAL_OFFICER: 'Legal Officer',
  COURT_USER: 'Court User',
  AUDITOR: 'Auditor',
  SAFETY_RESPONDER: 'Safety Responder',
  WOMEN_USER: 'Women Safety User',
  READ_ONLY_OFFICER: 'Read-Only Officer',
};

const STATUS_LABELS = {
  DRAFT: 'Draft',
  OPEN: 'Open',
  UNDER_INVESTIGATION: 'Under Investigation',
  PENDING_REVIEW: 'Pending Review',
  APPROVED: 'Approved',
  CLOSED: 'Closed',
  ARCHIVED: 'Archived',
  ON_HOLD: 'On Hold',
  REJECTED: 'Rejected',
  UPLOADED: 'Uploaded',
  PROCESSING: 'Processing',
  REGISTERED: 'Registered',
  IN_CUSTODY: 'In Custody',
  UNDER_EXAMINATION: 'Under Examination',
  TRANSFERRED: 'Transferred',
  RETURNED: 'Returned',
  SEALED: 'Sealed',
  RELEASED: 'Released',
  NOT_STARTED: 'Not Started',
  IN_PROGRESS: 'In Progress',
  WAITING_APPROVAL: 'Waiting Approval',
  SENT_BACK: 'Sent Back',
  CORRECTION_REQUIRED: 'Correction Required',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  INTACT: 'Intact',
  MISMATCH: 'Mismatch',
  PENDING: 'Pending',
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

const SEVERITY_COLORS = {
  INFO: '#64748b',
  LOW: '#14b8a6',
  MEDIUM: '#f59e0b',
  HIGH: '#fb923c',
  CRITICAL: '#ef4444',
};

function label(status) {
  return STATUS_LABELS[status] || String(status || '').replace(/_/g, ' ');
}

function shortName(name) {
  if (!name) return 'System';
  return String(name).split(' ')[0];
}

function eventLabel(action) {
  return String(action || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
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

function SectionSkeleton() {
  return (
    <div className="animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/40 h-44" aria-hidden="true" />
  );
}

/* ------------------------------------------------------------------ */
/* Small presentational components                                     */
/* ------------------------------------------------------------------ */

function GlassCard({ title, icon: Icon, action, children, className = '' }) {
  return (
    <section
      className={`detectra-glass-card rounded-xl p-5 ${className}`}
      aria-label={title}
    >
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

function StatTile({ label, value, icon: Icon, tone = 'cyan', subtext }) {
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
      <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">{label}</p>
      {subtext && <p className="mt-0.5 text-[11px] text-slate-500">{subtext}</p>}
    </div>
  );
}

function HealthIndicator({ label, state, sub }) {
  const stateConfig = {
    ONLINE: { dot: 'bg-emerald-400', text: 'text-emerald-300', badge: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
    ONLINE_ALT: { dot: 'bg-emerald-400', text: 'text-emerald-300', badge: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
    DEGRADED: { dot: 'bg-amber-400', text: 'text-amber-300', badge: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
    OFFLINE: { dot: 'bg-red-400', text: 'text-red-300', badge: 'text-red-300 border-red-500/30 bg-red-500/10' },
    UNKNOWN: { dot: 'bg-slate-400', text: 'text-slate-700 dark:text-slate-300', badge: 'text-slate-700 dark:text-slate-300 border-slate-500/30 bg-slate-500/10' },
  };
  const cfg = stateConfig[state?.toUpperCase()] || stateConfig.UNKNOWN;
  return (
    <div className="flex items-center gap-3 py-2">
      <span className={`w-2 h-2 rounded-full ${cfg.dot} flex-shrink-0`} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</p>
        {sub && <p className="text-[11px] text-slate-500 truncate">{sub}</p>}
      </div>
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cfg.badge}`}>
        {state}
      </span>
    </div>
  );
}

function ProgressBar({ label, value, count, color, max }) {
  const pct = max > 0 ? Math.min(100, (count / max) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <span className="text-slate-700 dark:text-slate-300 truncate pr-2">{label}</span>
        <span className="text-slate-600 dark:text-slate-400 font-medium flex-shrink-0">{count}</span>
      </div>
      <div className="w-full bg-slate-100 dark:bg-slate-800/60 rounded-full h-1.5">
        <div
          className={`h-1.5 rounded-full ${color}`}
          style={{ width: `${pct}%` }}
          role="progressbar"
          aria-valuenow={count}
          aria-valuemin={0}
          aria-valuemax={max}
        />
      </div>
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

/* ================================================================== */
/*   Super Admin Dashboard                                             */
/* ================================================================== */

export default function SuperAdminDashboard() {
  const { hasPermission, user } = useAuth();
  const [dashboard, setDashboard] = useState(null);
  const [health, setHealth] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);
  const [workflowStats, setWorkflowStats] = useState(null);
  const [auditStats, setAuditStats] = useState(null);
  const [matrix, setMatrix] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [wfError, setWfError] = useState(null);
  const [auditError, setAuditError] = useState(null);
  const [matrixError, setMatrixError] = useState(null);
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
        timestamp: body?.timestamp,
      });
    } catch {
      setHealth({
        backend: 'OFFLINE',
        database: 'UNKNOWN',
        authentication: 'UNKNOWN',
        uptime: null,
        timestamp: null,
      });
    }
  }, []);

  const loadAiHealth = useCallback(async () => {
    const aiUrl = process.env.REACT_APP_AI_SERVICE_URL || 'http://localhost:5001';
    try {
      const res = await fetch(`${aiUrl}/health`);
      if (!res.ok) throw new Error('non-ok');
      const body = await res.json();
      const status = body?.status || (res.ok ? 'ok' : 'unavailable');
      setAiHealth({
        state: status === 'ok' ? 'ONLINE' : status === 'degraded' ? 'DEGRADED' : 'OFFLINE',
        raw: status,
      });
    } catch {
      setAiHealth({ state: 'OFFLINE', raw: 'unavailable' });
    }
  }, []);

  const loadWorkflowStats = useCallback(async () => {
    setWfError(null);
    try {
      const res = await workflowService.getStats();
      setWorkflowStats(res.data.data || res.data);
    } catch (err) {
      setWorkflowStats(null);
      setWfError(describeApiError(err, 'Workflow statistics unavailable'));
    }
  }, []);

  const loadAuditStats = useCallback(async () => {
    setAuditError(null);
    try {
      const res = await auditService.getStats();
      setAuditStats(res.data.data || res.data);
    } catch (err) {
      setAuditStats(null);
      setAuditError(describeApiError(err, 'Audit statistics unavailable'));
    }
  }, []);

  const loadMatrix = useCallback(async () => {
    setMatrixError(null);
    try {
      const res = await userService.getPermissionMatrix();
      setMatrix(res.data.data || res.data);
    } catch (err) {
      setMatrix(null);
      setMatrixError(describeApiError(err, 'Permission matrix unavailable'));
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await adminService.getDashboard();
      setDashboard(res.data.data);
      setError(null);
    } catch (err) {
      setError(describeApiError(err, 'Unable to load dashboard'));
    }
    await Promise.allSettled([loadHealth(), loadAiHealth(), loadWorkflowStats(), loadAuditStats(), loadMatrix()]);
    setRefreshing(false);
  }, [loadHealth, loadAiHealth, loadWorkflowStats, loadAuditStats, loadMatrix]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await adminService.getDashboard();
        if (!cancelled) setDashboard(res.data.data);
      } catch (err) {
        if (!cancelled) setError(describeApiError(err, 'Unable to load dashboard'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    loadHealth();
    loadAiHealth();
    loadWorkflowStats();
    loadAuditStats();
    loadMatrix();
    return () => { cancelled = true; };
  }, [loadHealth, loadAiHealth, loadWorkflowStats, loadAuditStats, loadMatrix]);

  const retry = () => {
    setLoading(true);
    setError(null);
    adminService
      .getDashboard()
      .then((res) => setDashboard(res.data.data))
      .catch((err) => setError(describeApiError(err, 'Unable to load dashboard')))
      .finally(() => setLoading(false));
    loadHealth();
    loadAiHealth();
    loadWorkflowStats();
    loadAuditStats();
    loadMatrix();
  };

  const d = dashboard || {};
  const users = d.users || {};
  const cases = d.cases || {};
  const docs = d.documents || {};
  const ev = d.evidence || {};
  const wf = d.workflows || {};
  const sec = d.security || {};
  const audit = d.audit || {};
  const safety = d.safety || {};

  const byRole = users.byRole || {};
  const roleEntries = Object.entries(byRole).sort((a, b) => b[1] - a[1]);
  const maxRoleCount = Math.max(1, ...roleEntries.map(([, c]) => c));

  const activeCases = (cases.open || 0) + (cases.underInvestigation || 0);
  const wfStatuses = (workflowStats?.statusCounts) || {};
  const wfTotal = workflowStats?.total ?? 0;
  const wfQueue = workflowStats?.queueTotal ?? 0;
  const wfItems = Object.entries(WORKFLOW_STATUS_META).map(([key, meta]) => ({
    key,
    label: meta.label,
    count: wfStatuses[key] || 0,
    color: meta.color,
  }));

  const auditTotal = auditStats?.total ?? audit.total ?? 0;
  const failedLogins = auditStats?.failedLogins ?? 0;
  const unauthorizedAttempts = auditStats?.unauthorizedAttempts ?? 0;
  const highCriticalAudit = auditStats?.highCritical ?? 0;
  const sevEntries = (auditStats?.bySeverity) ? Object.entries(auditStats.bySeverity) : [];
  const sevTotal = sevEntries.reduce((sum, [, c]) => sum + c, 0);

  const matrixRoles = (matrix?.roles?.length) || (matrix && Object.keys(matrix.rolePermissions || {}).length) || 0;
  const matrixPerms = matrix?.permissions?.length || (matrix && Object.keys(matrix.permissionsMap || matrix.permissionsMap || {}).length) || 0;

  const aiCapabilities = [
    { key: 'ocr', label: 'OCR', desc: 'Optical character recognition' },
    { key: 'verification', label: 'Document Verification', desc: 'Authenticity analysis' },
    { key: 'anomaly', label: 'Anomaly Detection', desc: 'Suspicious pattern flagging' },
    { key: 'similarity', label: 'Similarity', desc: 'Cross-document comparison' },
    { key: 'search', label: 'Search / RAG', desc: 'Semantic retrieval' },
    { key: 'assistant', label: 'Case Assistant', desc: 'Investigation guidance' },
    { key: 'emergency', label: 'Emergency AI Advisory', desc: 'SOS risk advisories' },
  ];
  const aiOnline = aiHealth?.state === 'ONLINE';
  const aiDegraded = aiHealth?.state === 'DEGRADED';

  const systemOverall = health?.backend === 'ONLINE' && health?.database === 'ONLINE'
    ? 'All Systems Operational'
    : health?.backend === 'OFFLINE'
    ? 'Backend Offline'
    : 'Systems Degraded';

  const quickActions = [
    { label: 'Manage Users', desc: 'Add, edit, activate or deactivate accounts', icon: UsersIcon, to: '/admin/users', permission: 'users.view' },
    { label: 'Create User', desc: 'Provision a new platform account', icon: UserGroupIcon, to: '/admin/users', permission: 'users.create' },
    { label: 'Manage Cases', desc: 'Browse and manage investigations', icon: FolderOpenIcon, to: '/cases', permission: 'cases.view' },
    { label: 'Documents', desc: 'Upload and review case documents', icon: DocumentTextIcon, to: '/documents', permission: 'documents.view' },
    { label: 'Evidence', desc: 'Chain of custody and evidence inventory', icon: ShieldCheckIcon, to: '/evidence', permission: 'evidence.view' },
    { label: 'Workflow', desc: 'Approvals and workflow instances', icon: ArrowsRightLeftIcon, to: '/workflow', permission: 'workflow.view' },
    { label: 'Security Center', desc: 'Alerts and security configuration', icon: ShieldExclamationIcon, to: '/security', permission: 'audit.view' },
    { label: 'Audit Logs', desc: 'Compliance and tamper-evident trail', icon: ClipboardDocumentListIcon, to: '/audit', permission: 'audit.view' },
    { label: 'Safety Center', desc: 'Emergency response and women safety', icon: MapPinIcon, to: '/safety/hub', permission: 'safety.emergency_view' },
    { label: 'AI Search', desc: 'Semantic search across the case base', icon: MagnifyingGlassIcon, to: '/search', permission: 'cases.view' },
  ].filter((a) => hasPermission(a.permission));

  /* Real-data "Requires Attention" items — only rendered when true */
  const attentionItems = [];
  if (hasPermission('workflow.view')) {
    const pending = wfQueue || wf.pending || 0;
    if (pending > 0) attentionItems.push({ label: `${pending} workflow action(s) awaiting approval`, tone: 'amber', icon: ArrowsRightLeftIcon, to: '/workflow' });
    const correction = wfStatuses.CORRECTION_REQUIRED || 0;
    if (correction > 0) attentionItems.push({ label: `${correction} workflow instance(s) need correction`, tone: 'red', icon: WrenchScrewdriverIcon, to: '/workflow' });
  }
  if (hasPermission('audit.view')) {
    if ((sec.openAlerts || 0) > 0) attentionItems.push({ label: `${sec.openAlerts} open security alert(s)`, tone: 'red', icon: BellAlertIcon, to: '/security' });
    if (failedLogins > 0) attentionItems.push({ label: `${failedLogins} failed login attempt(s)`, tone: 'red', icon: LockClosedIcon, to: '/security' });
    if (unauthorizedAttempts > 0) attentionItems.push({ label: `${unauthorizedAttempts} unauthorized access attempt(s)`, tone: 'red', icon: FingerPrintIcon, to: '/security' });
    if (audit.integrity?.valid === false) attentionItems.push({ label: 'Audit chain integrity compromised', tone: 'red', icon: ExclamationTriangleIcon, to: '/audit' });
  }
  if (hasPermission('evidence.view') && (ev.integrityIssues || 0) > 0) {
    attentionItems.push({ label: `${ev.integrityIssues} evidence item(s) flagged for integrity review`, tone: 'red', icon: ShieldExclamationIcon, to: '/evidence' });
  }
  if (hasPermission('safety.emergency_view') && (safety.activeEmergencies || 0) > 0) {
    attentionItems.push({ label: `${safety.activeEmergencies} active emergency event(s)`, tone: 'red', icon: MapPinIcon, to: '/safety/hub' });
  }
  if (hasPermission('documents.view') && (docs.aiFailed || 0) > 0) {
    attentionItems.push({ label: `${docs.aiFailed} document(s) failed AI processing`, tone: 'amber', icon: CpuChipIcon, to: '/documents' });
  }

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
              Command Center
              <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                SUPER ADMIN
              </span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Live operational overview of investigations, intelligence, evidence, workflows and platform security.
            </p>
            <WorkflowChainBanner
              chain={['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'COURT_USER', 'CLOSED', 'ARCHIVED']}
              title="Case chain under administration"
              note="SUPER_ADMIN administers across this chain but is NOT a normal investigation step — cases begin with an Investigation Officer and move through the staged reviews above."
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <UserGroupIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {user?.name || user?.email || 'Super Administrator'}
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
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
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

        {/* -------- Global search entry point -------- */}
        <Reveal>
          <Link
            to="/search"
            className="group flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-4 py-3 mb-6 transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/5"
          >
            <MagnifyingGlassIcon className="w-5 h-5 text-cyan-400 flex-shrink-0" aria-hidden="true" />
            <span className="text-sm text-slate-600 dark:text-slate-400 flex-1">
              Search cases, documents, evidence and intelligence across the platform…
            </span>
            <span className="text-[11px] text-slate-500 group-hover:text-cyan-300 transition-colors font-medium">
              Global Search <ArrowRightIcon className="inline w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </Link>
        </Reveal>

        <SuperAdminRoleManual workflowStats={workflowStats} auditStats={auditStats} matrix={matrix} health={health} />

        {/* -------- Requires attention -------- */}
        {!error && (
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
                  No items currently require attention.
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

        {loading && !dashboard ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              {Array.from({ length: 8 }, (_, i) => <SectionSkeleton key={i} />)}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <div className="lg:col-span-1"><SectionSkeleton /></div>
              <div className="lg:col-span-2"><SectionSkeleton /></div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mb-6">
              <SectionSkeleton />
              <SectionSkeleton />
              <SectionSkeleton />
            </div>
          </>
        ) : error && !dashboard ? (
          <div className="min-h-[40vh] flex items-center justify-center">
            <div className="max-w-md w-full detectra-glass-card rounded-xl p-8 text-center">
              <ExclamationTriangleIcon className="w-10 h-10 text-red-400 mx-auto mb-4" />
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Dashboard Unavailable</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">{error}</p>
              <button
                onClick={retry}
                className="detectra-btn-primary text-white text-sm font-medium px-4 py-2 rounded-lg"
              >
                Retry
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* -------- Primary statistics -------- */}
            <Reveal>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <StatTile label="Total Users" value={users.total ?? 0} icon={UsersIcon} tone="indigo" subtext={`${users.active ?? 0} active`} />
                <StatTile label="Active Users" value={users.active ?? 0} icon={CheckBadgeIcon} tone="emerald" subtext={`${users.inactive ?? 0} inactive`} />
                <StatTile label="Total Cases" value={cases.total ?? 0} icon={FolderOpenIcon} tone="blue" subtext={`${activeCases} active`} />
                <StatTile label="Total Documents" value={docs.total ?? 0} icon={DocumentTextIcon} tone="cyan" subtext={`${docs.aiCompleted ?? 0} AI processed`} />
                <StatTile label="Evidence Items" value={ev.total ?? 0} icon={ShieldCheckIcon} tone="violet" subtext={`${ev.integrityIssues ?? 0} integrity issues`} />
                <StatTile label="Workflow Instances" value={wfTotal || wf.total || 0} icon={ArrowsRightLeftIcon} tone="blue" subtext={`${wfQueue || wf.pending || 0} in queue`} />
                <StatTile label="Open Security Alerts" value={sec.openAlerts ?? 0} icon={BellAlertIcon} tone="red" subtext={`${sec.totalAlerts ?? 0} total alerts`} />
                <StatTile label="Active Emergencies" value={safety.activeEmergencies ?? 0} icon={MapPinIcon} tone="red" subtext={`${safety.totalEmergencies ?? 0} total events`} />
              </div>
            </Reveal>

            {/* -------- System health + security command --------- */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal delay={0.05} className="lg:col-span-1">
                <GlassCard title="System Health" icon={ServerIcon}>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800/60">
                    <HealthIndicator label="Backend API" state={health?.backend || 'UNKNOWN'} sub={health?.uptime ? `Uptime ${Math.floor(health.uptime)}s` : undefined} />
                    <HealthIndicator label="Database" state={health?.database || 'UNKNOWN'} sub="MongoDB Atlas · DETECTRA" />
                    <HealthIndicator
                      label="AI Service"
                      state={aiHealth ? (aiHealth.state === 'ONLINE' ? 'ONLINE' : aiHealth.state === 'DEGRADED' ? 'DEGRADED' : 'OFFLINE') : 'UNKNOWN'}
                      sub={aiOnline ? 'Models loaded' : aiDegraded ? 'Partial capability' : aiHealth?.state === 'OFFLINE' ? 'AI Service Unavailable' : undefined}
                    />
                    <HealthIndicator
                      label="Authentication"
                      state={health?.authentication || 'UNKNOWN'}
                      sub="Firebase Auth"
                    />
                  </div>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.1} className="lg:col-span-2">
                <GlassCard
                  title="Security Command Center"
                  icon={ShieldExclamationIcon}
                  action={<SectionLink to="/security">Open Security Center</SectionLink>}
                >
                  {auditError && !auditStats ? (
                    <SectionError message={auditError} onRetry={loadAuditStats} />
                  ) : (
                    <>
                      {/* Audit integrity */}
                      <div
                        className={`mb-4 rounded-lg border p-3 flex items-center gap-3 ${
                          audit.integrity?.valid
                            ? 'border-emerald-500/20 bg-emerald-500/5'
                            : 'border-red-500/30 bg-red-500/10'
                        }`}
                      >
                        {audit.integrity?.valid ? (
                          <CheckBadgeIcon className="w-5 h-5 text-emerald-400 flex-shrink-0" aria-hidden="true" />
                        ) : (
                          <ExclamationTriangleIcon className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <p className={`text-sm font-semibold ${audit.integrity?.valid ? 'text-emerald-300' : 'text-red-300'}`}>
                            {audit.integrity?.valid ? 'Audit Chain INTACT' : 'Audit Chain COMPROMISED'}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {audit.integrity?.valid
                              ? `${audit.integrity?.checked ?? 0} tamper-evident events fully verified`
                              : (audit.integrity?.reason || 'Integrity verification failed. Investigate immediately.')}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center mb-4">
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3">
                          <p className="text-xl font-bold text-red-300">{sec.openAlerts ?? 0}</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Open Alerts</p>
                        </div>
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3">
                          <p className="text-xl font-bold text-amber-300">{failedLogins}</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Failed Logins</p>
                        </div>
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3">
                          <p className="text-xl font-bold text-red-300">{unauthorizedAttempts}</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Unauthorized</p>
                        </div>
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3">
                          <p className="text-xl font-bold text-slate-800 dark:text-slate-200">{auditTotal}</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Audit Events</p>
                        </div>
                      </div>

                      {sevTotal > 0 && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3 mb-4">
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Audit Severity Distribution</p>
                          <StatusStackedBar
                            items={sevEntries.map(([sev, count]) => ({
                              key: sev,
                              label: sev,
                              count,
                              color: SEVERITY_COLORS[sev] || '#64748b',
                            }))}
                            total={sevTotal}
                            labelId="Audit severity"
                          />
                          <p className="mt-2 text-[11px] text-slate-500">
                            {highCriticalAudit} HIGH/CRITICAL risk events
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- User & role + investigation + workflow --------- */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="User & Role Overview"
                  icon={UserGroupIcon}
                  action={<SectionLink to="/admin/users">Manage Users</SectionLink>}
                >
                  {roleEntries.length === 0 ? (
                    <EmptyState message="No users found" />
                  ) : (
                    <div className="space-y-3">
                      {roleEntries.map(([role, count]) => (
                        <ProgressBar
                          key={role}
                          label={ROLE_LABELS[role] || role}
                          count={count}
                          max={maxRoleCount}
                          color={ROLE_COLORS[role] || '#3b82f6'}
                        />
                      ))}
                    </div>
                  )}
                  <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/60 flex justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span>{users.active ?? 0} active</span>
                    <span>{users.inactive ?? 0} inactive</span>
                    <span>{users.total ?? 0} total</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <KeyIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      {matrixRoles > 0 ? `${matrixRoles} roles` : 'roles: n/a'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <LockOpenIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      {matrixPerms > 0 ? `${matrixPerms} permissions` : 'permissions: n/a'}
                    </span>
                    {matrixError && <span className="text-amber-400">· matrix unavailable</span>}
                  </div>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Investigation Overview"
                  icon={FolderOpenIcon}
                  action={<SectionLink to="/cases">View Cases</SectionLink>}
                >
                  <StatusStackedBar
                    items={[
                      { key: 'draft', label: 'Draft', count: cases.draft || 0, color: '#64748b' },
                      { key: 'open', label: 'Open', count: cases.open || 0, color: '#3b82f6' },
                      { key: 'ui', label: 'Under Investigation', count: cases.underInvestigation || 0, color: '#a855f7' },
                      { key: 'pr', label: 'Pending Review', count: cases.pendingReview || 0, color: '#f59e0b' },
                      { key: 'approved', label: 'Approved', count: cases.approved || 0, color: '#10b981' },
                      { key: 'onhold', label: 'On Hold', count: cases.onHold || 0, color: '#38bdf8' },
                      { key: 'rejected', label: 'Rejected', count: cases.rejected || 0, color: '#fb7185' },
                      { key: 'closed', label: 'Closed', count: cases.closed || 0, color: '#94a3b8' },
                      { key: 'archived', label: 'Archived', count: cases.archived || 0, color: '#475569' },
                    ]}
                    total={cases.total}
                    labelId="Case status"
                  />
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="flex items-center justify-between rounded-lg bg-white/60 dark:bg-slate-900/40 px-3 py-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-400">High Priority</span>
                      <span className="font-semibold text-amber-300">{cases.highPriority ?? 0}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-white/60 dark:bg-slate-900/40 px-3 py-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Critical</span>
                      <span className="font-semibold text-red-300">{cases.critical ?? 0}</span>
                    </div>
                  </div>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.1}>
                <GlassCard
                  title="Approval & Workflow Center"
                  icon={ArrowsRightLeftIcon}
                  action={<SectionLink to="/workflow">Open Workflow</SectionLink>}
                >
                  {wfError && !workflowStats ? (
                    <SectionError message={wfError} onRetry={loadWorkflowStats} />
                  ) : wfItems.length === 0 ? (
                    <EmptyState message="No workflow instances" />
                  ) : (
                    <>
                      <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 mb-3">
                        <div>
                          <p className="text-sm text-slate-800 dark:text-slate-200 font-medium">My Approval Queue</p>
                          <p className="text-[11px] text-slate-500">{wfTotal} total workflow instances</p>
                        </div>
                        <span className="text-lg font-bold text-amber-300">{wfQueue}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
                        {wfItems.map(({ key, label: wfLabel, count, color }) => (
                          <div
                            key={key}
                            className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2.5 py-2 text-center"
                            title={`${wfLabel}: ${count}`}
                          >
                            <p className="text-base font-bold" style={{ color }}>{count}</p>
                            <p className="text-[10px] text-slate-600 dark:text-slate-400 truncate">{wfLabel}</p>
                          </div>
                        ))}
                      </div>
                      <StatusStackedBar items={wfItems} total={wfTotal} labelId="Workflow status" />
                      <p className="mt-3 text-[11px] text-slate-500">
                        {wfQueue > 0 ? 'Approval bottlenecks are visible in the workflow board.' : 'No pending workflow actions right now.'}
                      </p>
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- Document + Evidence + AI status --------- */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="Document Intelligence"
                  icon={DocumentTextIcon}
                  action={<SectionLink to="/documents">Open Documents</SectionLink>}
                >
                  <StatusStackedBar
                    items={[
                      { key: 'uploaded', label: 'Uploaded', count: docs.uploaded || 0, color: '#38bdf8' },
                      { key: 'processing', label: 'Processing', count: docs.processing || 0, color: '#f59e0b' },
                      { key: 'pr', label: 'Pending Review', count: docs.pendingReview || 0, color: '#a855f7' },
                      { key: 'approved', label: 'Approved', count: docs.approved || 0, color: '#10b981' },
                      { key: 'rejected', label: 'Rejected', count: docs.rejected || 0, color: '#ef4444' },
                      { key: 'archived', label: 'Archived', count: docs.archived || 0, color: '#475569' },
                    ]}
                    total={docs.total}
                    labelId="Document status"
                  />
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2.5 py-2 text-center">
                      <p className="text-base font-bold text-cyan-300">{docs.total ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">Total</p>
                    </div>
                    <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2.5 py-2 text-center">
                      <p className="text-base font-bold text-emerald-300">{docs.aiCompleted ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">AI Processed</p>
                    </div>
                    <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2.5 py-2 text-center">
                      <p className="text-base font-bold text-red-300">{docs.aiFailed ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">AI Failed</p>
                    </div>
                  </div>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Evidence & Chain of Custody"
                  icon={ShieldCheckIcon}
                  action={<SectionLink to="/evidence">Open Evidence</SectionLink>}
                  className={ev.integrityIssues > 0 ? '!border-red-500/40' : ''}
                >
                  {ev.integrityIssues > 0 && (
                    <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 flex items-center gap-2.5">
                      <ExclamationTriangleIcon className="w-5 h-5 text-red-400 flex-shrink-0" aria-hidden="true" />
                      <p className="text-xs text-red-300 font-medium">
                        {ev.integrityIssues} evidence item(s) flagged for integrity review
                      </p>
                    </div>
                  )}
                  <StatusStackedBar
                    items={[
                      { key: 'registered', label: 'Registered', count: ev.registered || 0, color: '#38bdf8' },
                      { key: 'custody', label: 'In Custody', count: ev.inCustody || 0, color: '#3b82f6' },
                      { key: 'exam', label: 'Under Examination', count: ev.underExamination || 0, color: '#a855f7' },
                      { key: 'sealed', label: 'Sealed', count: ev.sealed || 0, color: '#f59e0b' },
                      { key: 'archived', label: 'Archived', count: ev.archived || 0, color: '#475569' },
                    ]}
                    total={ev.total}
                    labelId="Evidence status"
                  />
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-3 py-2 text-center">
                      <p className="text-base font-bold text-slate-800 dark:text-slate-200">{ev.total ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">Total Items</p>
                    </div>
                    <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-3 py-2 text-center">
                      <p className="text-base font-bold text-emerald-300">{ev.integrityIntact ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">Integrity Verified</p>
                    </div>
                  </div>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.1}>
                <GlassCard
                  title="AI Intelligence"
                  icon={CpuChipIcon}
                  action={aiOnline ? <SectionLink to="/ai-analysis">Run Analysis</SectionLink> : undefined}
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
                        {aiOnline ? 'OCR, verification & retrieval ready' : aiHealth?.state === 'OFFLINE' ? 'OCR, verification & retrieval offline' : 'Partial capability'}
                      </p>
                    </div>
                  </div>
                  <ul className="space-y-1.5">
                    {aiCapabilities.map((cap) => (
                      <li key={cap.key} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 dark:text-slate-300 flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full ${aiOnline ? 'bg-emerald-400' : 'bg-slate-600'}`} aria-hidden="true" />
                          {cap.label}
                        </span>
                        <span className={`text-[11px] ${aiOnline ? 'text-emerald-400/80' : 'text-slate-500'}`}>
                          {aiOnline ? 'Ready' : 'Offline'}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
                    AI outputs are advisory only — never the final authority on document authenticity or investigation decisions.
                  </p>
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- Women safety + Quick actions + Audit --------- */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="Women Safety & Emergency Response"
                  icon={MapPinIcon}
                  action={<SectionLink to="/safety/hub">Open Safety Center</SectionLink>}
                >
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center mb-3">
                    <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-2.5 py-2">
                      <p className="text-lg font-bold text-red-300">{safety.activeEmergencies ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">Active Emergencies</p>
                    </div>
                    <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2.5 py-2">
                      <p className="text-lg font-bold text-slate-800 dark:text-slate-200">{safety.totalEmergencies ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">Total Events</p>
                    </div>
                    <div className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2.5 py-2">
                      <p className="text-lg font-bold text-emerald-300">{safety.resolved ?? 0}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">Resolved</p>
                    </div>
                  </div>
                  {safety.activeEmergencies > 0 ? (
                    <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2">
                      <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" aria-hidden="true" />
                      <p className="text-xs text-red-200 font-medium">
                        {safety.activeEmergencies} active emergency event(s) require attention
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 text-center py-2">No active emergencies</p>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="Quick Actions" icon={WrenchScrewdriverIcon}>
                  {quickActions.length === 0 ? (
                    <EmptyState message="No authorized actions available" />
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {quickActions.map((action) => (
                        <Link
                          key={action.label}
                          to={action.to}
                          className="flex flex-col items-start gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3 transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/5"
                        >
                          <span className="p-1.5 rounded-md bg-cyan-500/10 text-cyan-400">
                            <action.icon className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">{action.label}</span>
                          <span className="text-[10px] text-slate-500 leading-tight">{action.desc}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.1}>
                <GlassCard
                  title="Recent Administrative Activity"
                  icon={ClipboardDocumentListIcon}
                  action={<SectionLink to="/audit">View Full Audit Log</SectionLink>}
                >
                  {!audit.recentLogs || audit.recentLogs.length === 0 ? (
                    <EmptyState message="No recent administrative activity" />
                  ) : (
                    <ol className="space-y-3">
                      {audit.recentLogs.slice(0, 6).map((log) => (
                        <li key={log._id} className="flex items-start gap-3">
                          <span className="mt-1 w-1.5 h-1.5 rounded-full bg-slate-600 flex-shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="text-xs text-slate-800 dark:text-slate-200 font-medium truncate">{eventLabel(log.action)}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {shortName(log.performedBy?.name)} {log.performedBy?.email && `· ${log.performedBy.email}`} · {timeAgo(log.timestamp)}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- Recent cases + recent documents --------- */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard
                  title="Recent Cases"
                  icon={FolderOpenIcon}
                  action={<SectionLink to="/cases">All Cases</SectionLink>}
                >
                  {!cases.recentCases || cases.recentCases.length === 0 ? (
                    <EmptyState message="No cases found" />
                  ) : (
                    <div className="overflow-x-auto -mx-2 px-2">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                            <th className="py-2 pr-3 font-semibold">Case Number</th>
                            <th className="py-2 pr-3 font-semibold">Title</th>
                            <th className="py-2 pr-3 font-semibold">Status</th>
                            <th className="py-2 pr-3 font-semibold hidden md:table-cell">Sensitivity</th>
                            <th className="py-2 pr-3 font-semibold hidden sm:table-cell">Updated</th>
                            <th className="py-2 font-semibold">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cases.recentCases.map((c) => (
                            <tr key={c._id} className="border-b border-slate-800/40 hover:bg-white/60 dark:bg-slate-900/40 transition-colors">
                              <td className="py-2.5 pr-3">
                                <Link to={`/cases/${c._id}`} className="text-cyan-300 hover:text-cyan-200 font-medium">
                                  {c.caseNumber}
                                </Link>
                              </td>
                              <td className="py-2.5 pr-3">
                                <p className="text-slate-700 dark:text-slate-300 truncate max-w-[180px]">{c.title}</p>
                              </td>
                              <td className="py-2.5 pr-3"><StatusBadge status={label(c.status)} /></td>
                              <td className="py-2.5 pr-3 hidden md:table-cell">
                                <span className="text-[11px] text-slate-600 dark:text-slate-400 capitalize">{String(c.sensitivity || '-').toLowerCase()}</span>
                              </td>
                              <td className="py-2.5 pr-3 hidden sm:table-cell text-slate-500">{formatDate(c.updatedAt || c.createdAt)}</td>
                              <td className="py-2.5">
                                <Link
                                  to={`/cases/${c._id}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:text-cyan-300"
                                >
                                  <EyeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                  View
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard
                  title="Recent Documents"
                  icon={DocumentTextIcon}
                  action={<SectionLink to="/documents">All Documents</SectionLink>}
                >
                  {!docs.recentDocuments || docs.recentDocuments.length === 0 ? (
                    <EmptyState message="No documents found" />
                  ) : (
                    <div className="-mx-2 px-2">
                      <DocumentRowTable documents={docs.recentDocuments} limit={10} />
                    </div>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* -------- Security alerts preview --------- */}
            <Reveal>
              <GlassCard
                title="Security Alerts Preview"
                icon={BellAlertIcon}
                action={<SectionLink to="/security">View All Security Alerts</SectionLink>}
              >
                {!sec.recentAlerts || sec.recentAlerts.length === 0 ? (
                  <EmptyState message="No security alerts" />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {sec.recentAlerts.slice(0, 6).map((alert) => {
                      const severityColor =
                        alert.severity === 'CRITICAL' || alert.severity === 'HIGH'
                          ? 'border-red-500/30 bg-red-500/5'
                          : alert.severity === 'MEDIUM'
                          ? 'border-amber-500/30 bg-amber-500/5'
                          : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40';
                      const dotColor =
                        alert.severity === 'CRITICAL' || alert.severity === 'HIGH'
                          ? 'bg-red-400'
                          : alert.severity === 'MEDIUM'
                          ? 'bg-amber-400'
                          : 'bg-slate-500';
                      return (
                        <div key={alert._id || alert.alertId} className={`rounded-lg border p-3 ${severityColor}`}>
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2 min-w-0">
                              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotColor}`} aria-hidden="true" />
                              <span className="truncate">{eventLabel(alert.type)}</span>
                            </p>
                            <span className="text-[10px] uppercase text-slate-500">{alert.severity}</span>
                          </div>
                          <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                            {alert.description || 'No description'}
                          </p>
                          <p className="mt-1.5 text-[10px] text-slate-500">
                            {alert.status} · {timeAgo(alert.createdAt)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </GlassCard>
            </Reveal>
          </>
        )}
      </div>
    </Layout>
  );
}