import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import StatusBadge from '../../components/common/StatusBadge';
import useAuth from '../../hooks/useAuth';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import workflowService from '../../services/workflow.service';
import courtReviewService from '../../services/courtReview.service';
import aiSearchService from '../../services/aiSearch.service';
import { describeApiError } from '../../utils/requestErrors';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import CourtRoleManual from '../../components/common/CourtRoleManual';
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
  ArrowsRightLeftIcon,
  CubeIcon,
  DocumentCheckIcon,
  ArchiveBoxIcon,
  FingerPrintIcon,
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

const ACCESS_PANEL = {
  granted: [
    { perm: 'cases.view', label: 'Case records', note: 'Approved / closed / archived only' },
    { perm: 'documents.view', label: 'Document records', note: 'Case-linked documents' },
    { perm: 'documents.download', label: 'Document downloads', note: 'Authorized filings' },
    { perm: 'workflow.view', label: 'Workflow visibility', note: 'Read-only queue' },
  ],
  denied: [
    { perm: 'evidence.view', label: 'Evidence module', note: '403 — forensic custodians' },
    { perm: 'audit.view', label: 'Audit log', note: '403 — not granted' },
    { perm: 'workflow.approve', label: 'Workflow actions', note: '403 — view only' },
    { perm: 'documents.verify', label: 'AI document analytics', note: '403 — forensic scope' },
  ],
};

const SEARCH_SOURCE_META = {
  CASE: { label: 'Case', badge: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300' },
  DOCUMENT: { label: 'Document', badge: 'border-violet-500/40 bg-violet-500/10 text-violet-300' },
  EVIDENCE: { label: 'Evidence', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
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
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function attentionTime() { return new Date().toISOString(); }
function label(v) { return v ? v.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : '—'; }
function SectionLink({ to, children }) {
  return <Link to={to} className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:border-violet-500/40 hover:text-violet-300 transition-colors">{children} <ArrowRightIcon className="w-3 h-3" /></Link>;
}

function GlassCard({ title, icon: Icon, children, action, className = '' }) {
  return (
    <section className={`detectra-glass-card rounded-xl p-5 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="w-4.5 h-4.5 text-violet-400" />}
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function StatTile({ label: tileLabel, value, icon: Icon, tone = 'violet', subtext }) {
  const tones = {
    violet: { iconBg: 'bg-violet-500/10 text-violet-400', border: 'border-violet-500/20' },
    indigo: { iconBg: 'bg-indigo-500/10 text-indigo-400', border: 'border-indigo-500/20' },
    amber: { iconBg: 'bg-amber-500/10 text-amber-400', border: 'border-amber-500/20' },
    emerald: { iconBg: 'bg-emerald-500/10 text-emerald-400', border: 'border-emerald-500/20' },
    red: { iconBg: 'bg-red-500/10 text-red-400', border: 'border-red-500/20' },
    slate: { iconBg: 'bg-slate-500/10 text-slate-600 dark:text-slate-400', border: 'border-slate-500/20' },
  };
  const t = tones[tone] || tones.violet;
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
      {onRetry && <button onClick={onRetry} className="text-xs text-violet-400 hover:text-violet-300 border border-violet-500/30 rounded px-2 py-1">Retry</button>}
    </div>
  );
}

function AccessChip({ label, granted }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${granted ? 'bg-emerald-400' : 'bg-red-400'}`} aria-hidden="true" />
      <span className="text-[11px] text-slate-700 dark:text-slate-300">{label}</span>
      <span className={`ml-auto text-[10px] font-semibold shrink-0 ${granted ? 'text-emerald-300' : 'text-red-300'}`}>{granted ? 'Granted' : 'Denied'}</span>
    </div>
  );
}

export default function CourtUserDashboard() {
  const { hasPermission, user } = useAuth();
  const [now, setNow] = useState(new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);

  const [stats, setStats] = useState(null);
  const [cases, setCases] = useState(null);
  const [casesError, setCasesError] = useState(null);
  const [docs, setDocs] = useState(null);
  const [docsError, setDocsError] = useState(null);
  const [wfStats, setWfStats] = useState(null);
  const [wfError, setWfError] = useState(null);
  const [wfInstances, setWfInstances] = useState(null);
  const [wfPending, setWfPending] = useState(null);
  const [wfQueueError, setWfQueueError] = useState(null);
  const [caseDetail, setCaseDetail] = useState(null);
  const [caseDetailError, setCaseDetailError] = useState(null);
  const [timeline, setTimeline] = useState(null);
  const [timelineError, setTimelineError] = useState(null);
  const [health, setHealth] = useState(null);
  const [courtReviews, setCourtReviews] = useState(null);
  const [courtReviewsError, setCourtReviewsError] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [searchError, setSearchError] = useState(null);
  const [searching, setSearching] = useState(false);

  const aiOnline = aiHealth?.state === 'ONLINE';
  const aiDegraded = aiHealth?.state === 'DEGRADED';

  useEffect(() => { const id = setInterval(() => setNow(new Date()), 10000); return () => clearInterval(id); }, []);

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

  const loadCourtReviews = useCallback(async () => {
    try { const r = await courtReviewService.list({ limit: 50 }); setCourtReviews(r.data.data || null); setCourtReviewsError(null); } catch (e) { setCourtReviewsError(e); setCourtReviews(null); }
  }, []);
  const loadStats = useCallback(async () => {
    try { const r = await caseService.getStats(); setStats(r.data.data || null); } catch (e) { setStats(null); }
  }, []);
  const loadCases = useCallback(async () => {
    try { const r = await caseService.getAll({ limit: 50, sortBy: '-updatedAt' }); setCases(r.data.data || null); setCasesError(null); } catch (e) { setCasesError(e); }
  }, []);
  const loadDocs = useCallback(async () => {
    try { const r = await documentService.getAll({ limit: 50, sortBy: '-uploadedAt' }); setDocs(r.data.data || null); setDocsError(null); } catch (e) { setDocsError(e); }
  }, []);
  const loadWorkflowStats = useCallback(async () => {
    try { const r = await workflowService.getStats(); setWfStats(r.data.data || null); setWfError(null); } catch (e) { setWfError(e); }
  }, []);
  const loadWorkflowInstances = useCallback(async () => {
    try { const r = await workflowService.listInstances({ limit: 50 }); setWfInstances(r.data.data || null); } catch (e) { setWfInstances(null); }
  }, []);
  const loadWorkflowPending = useCallback(async () => {
    try { const r = await workflowService.listPending({ limit: 50 }); setWfPending(r.data.data || null); setWfQueueError(null); } catch (e) { setWfQueueError(e); }
  }, []);
  const loadCaseDetail = useCallback(async (id) => {
    if (!id) { setCaseDetail(null); setTimeline(null); return; }
    try {
      const r = await caseService.getById(id);
      setCaseDetail(r.data.data || null);
      setCaseDetailError(null);
    } catch (e) { setCaseDetailError(e); setCaseDetail(null); }
    try {
      const tl = await caseService.getTimeline(id);
      setTimeline(tl.data.data || []);
      setTimelineError(null);
    } catch (e) { setTimelineError(e); setTimeline(null); }
  }, []);

  const loadData = useCallback(() => {
    setRefreshing(true);
    Promise.all([
      loadStats(), loadCases(), loadDocs(),
      loadWorkflowStats(), loadWorkflowInstances(), loadWorkflowPending(),
      loadCourtReviews(), loadHealth(), loadAiHealth(),
    ]).finally(() => {
      setShowSkeleton(false);
      setRefreshing(false);
    });
  }, [loadStats, loadCases, loadDocs, loadWorkflowStats, loadWorkflowInstances, loadWorkflowPending, loadCourtReviews, loadHealth, loadAiHealth]);

  useEffect(() => { loadData(); }, [loadData]);

  const casesList = useMemo(() => (cases?.cases || []), [cases]);
  const docsList = useMemo(() => (docs?.documents || []), [docs]);
  const wfList = useMemo(() => (wfInstances?.instances || []), [wfInstances]);
  const pendingWorkflows = useMemo(() => (wfPending?.instances || []), [wfPending]);
  const courtReviewList = useMemo(() => (courtReviews?.reviews || courtReviews?.rounds || courtReviews || []), [courtReviews]);
  const activeCourtReviews = useMemo(() => courtReviewList.filter((r) => r.status !== 'COMPLETED'), [courtReviewList]);
  const wfStatusCounts = useMemo(() => (wfStats?.statusCounts || {}), [wfStats]);
  const wfTotal = useMemo(() => (wfStats?.total || 0), [wfStats]);
  const [activeCaseId, setActiveCaseId] = useState(null);

  useEffect(() => {
    if (!activeCaseId && casesList.length > 0) {
      const first = casesList[0];
      setActiveCaseId(first._id);
      loadCaseDetail(first._id);
    }
  }, [casesList, activeCaseId, loadCaseDetail]);

  const closedArchived = useMemo(() => (stats ? (stats.closed || 0) + (stats.archived || 0) : '—'), [stats]);
  const verifiedDocs = useMemo(() => docsList.filter((d) => d.status === 'VERIFIED').length, [docsList]);
  const pendingReviewDocs = useMemo(() => docsList.filter((d) => d.status === 'PENDING_REVIEW' || d.status === 'REVIEW_REQUIRED').length, [docsList]);
  const integrityIssues = useMemo(() => docsList.filter((d) => d.integrityStatus === 'MISMATCH' || d.integrityStatus === 'FILE_MISSING').length, [docsList]);
  const highPriorityCases = useMemo(() => casesList.filter((c) => c.priority === 'HIGH' || c.priority === 'CRITICAL').length, [casesList]);

  const attentionItems = useMemo(() => {
    const items = [];
    if (pendingWorkflows.length > 0) items.push({ label: `${pendingWorkflows.length} court-scoped workflow(s) awaiting a decision`, tone: 'amber', icon: ArrowsRightLeftIcon, to: '/workflow', time: attentionTime() });
    if (pendingReviewDocs.length > 0) items.push({ label: `${pendingReviewDocs.length} document(s) awaiting court review`, tone: 'amber', icon: DocumentTextIcon, to: '/documents', time: attentionTime() });
    if (integrityIssues > 0) items.push({ label: `${integrityIssues} document record(s) flagged with integrity issues`, tone: 'red', icon: ShieldExclamationIcon, to: '/documents', time: attentionTime() });
    if (highPriorityCases > 0) items.push({ label: `${highPriorityCases} high priority case(s) in court scope`, tone: 'blue', icon: ExclamationTriangleIcon, to: '/cases', time: attentionTime() });
    return items;
  }, [pendingWorkflows, pendingReviewDocs, integrityIssues, highPriorityCases]);

  const recentActivity = useMemo(() => {
    const items = [];
    const detailEvents = Array.isArray(caseDetail?.recentActivity) ? caseDetail.recentActivity : [];
    detailEvents.forEach((ev) => items.push({
      kind: ev.targetType || 'event',
      text: `${label(ev.action || ev.eventType)}${caseDetail ? ` · ${caseDetail.caseNumber}` : ''}`,
      sub: `${ev.actorRole || ''} · ${ev.result || ''}`.trim(),
      to: `/cases/${caseDetail?._id || ''}`,
      time: ev.timestamp || ev.createdAt,
    }));
    casesList.forEach((c) => items.push({ kind: 'case', text: `${c.caseNumber}: ${cut(c.title, 44)}`, sub: `${label(c.status)} · ${CASE_TYPE_LABEL(c)}`, to: `/cases/${c._id}`, time: c.updatedAt || c.createdAt }));
    docsList.forEach((d) => items.push({ kind: 'doc', text: `${d.documentNumber}: ${cut(d.title, 44)}`, sub: label(d.status), to: '/documents', time: d.uploadedAt || d.updatedAt }));
    wfList.forEach((w) => items.push({ kind: 'wf', text: cut(w.definitionName, 40), sub: `${label(w.status)} · ${caseRef(w.entity)}`, to: '/workflow', time: w.updatedAt || w.submittedAt || w.createdAt }));
    return items.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0)).slice(0, 9);
  }, [caseDetail, casesList, docsList, wfList]);

  const workflowDistribution = useMemo(() => {
    const keys = Object.keys(WORKFLOW_STATUS_META);
    return keys.map((k) => ({ key: k, count: wfStatusCounts[k] || 0, color: WORKFLOW_STATUS_META[k].color }));
  }, [wfStatusCounts]);

  const canSearch = hasPermission('cases.view');
  const canReviewDocuments = hasPermission('documents.view');
  const canSeeWorkflow = hasPermission('workflow.view');
  const canSeeEvidence = hasPermission('evidence.view');

  const STAT_TILES = [
    { label: 'Court Cases In Scope', value: stats ? stats.total : '—', icon: FolderOpenIcon, tone: 'indigo', subtext: 'Approved / closed / archived' },
    { label: 'Closed & Archived', value: closedArchived, icon: ArchiveBoxIcon, tone: 'violet', subtext: 'Available for court reference' },
    { label: 'Documents In Scope', value: docsList.length, icon: DocumentTextIcon, tone: 'indigo', subtext: `${verifiedDocs} verified` },
    { label: 'Documents Awaiting Review', value: pendingReviewDocs, icon: DocumentCheckIcon, tone: 'amber', subtext: pendingReviewDocs > 0 ? 'In court queue' : 'Queue clear' },
    { label: 'Workflows In Scope', value: wfTotal, icon: ArrowsRightLeftIcon, tone: 'violet', subtext: `${pendingWorkflows.length} awaiting decision` },
    { label: 'Record Integrity Flags', value: integrityIssues, icon: ShieldExclamationIcon, tone: integrityIssues > 0 ? 'red' : 'emerald', subtext: integrityIssues > 0 ? 'Requires attention' : 'Reports intact' },
    { label: 'Active Court Reviews', value: activeCourtReviews.length || 0, icon: ScaleIcon, tone: activeCourtReviews.length > 0 ? 'amber' : 'emerald', subtext: `${courtReviewList.length} total round(s) recorded` },
  ];

  const RELATIONSHIP_STEPS = [
    { label: 'Case Record', icon: FolderOpenIcon },
    { label: 'Documents', icon: DocumentTextIcon },
    { label: 'Workflow', icon: ArrowsRightLeftIcon },
    { label: 'Forensic Custody', icon: ShieldCheckIcon },
    { label: 'Court Review', icon: ScaleIcon },
  ];

  const QUICK_ACTIONS = [
    { label: 'Court Case Queue', desc: 'Review authorized case records', icon: FolderOpenIcon, to: '/cases', permission: 'cases.view' },
    { label: 'Court Documents', desc: 'Review case filings in scope', icon: DocumentTextIcon, to: '/documents', permission: 'documents.view' },
    { label: 'Court Workflow', desc: 'View-only workflow progress', icon: ArrowsRightLeftIcon, to: '/workflow', permission: 'workflow.view' },
    { label: 'Search Records', desc: 'Search authorized case records', icon: MagnifyingGlassIcon, to: '/search', permission: 'cases.view' },
  ].filter((a) => hasPermission(a.permission));

  const searchNow = useCallback(async (q) => {
    const query = (q ?? searchQuery).trim();
    if (!query) { setSearchResults([]); return; }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await aiSearchService.search(query, { page: 1, limit: 6 });
      setSearchResults(res.data?.results || []);
    } catch (e) {
      setSearchError(e);
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }, [searchQuery]);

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
          <header className="detectra-glass-card rounded-xl px-6 py-5 mb-6 border-l-4 border-l-violet-500/70">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-xl bg-violet-500/15 border border-violet-500/25">
                  <ScaleIcon className="w-7 h-7 text-violet-400" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-3">
                    Court Review
                    <span className="inline-flex items-center rounded-full border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-300">COURT USER</span>
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">Secure Case Records &amp; Legal Review</p>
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-500/20 transition-colors"
                  aria-label="Refresh dashboard data"
                >
                  <ArrowPathIcon className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
            </div>
            <WorkflowChainBanner
              chain={['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'COURT_USER', 'CLOSED', 'ARCHIVED']}
              note="Court review is conditional — you see only APPROVED / CLOSED / ARCHIVED cases, and act only when assigned to an active review round. Your decisions are read-only responses."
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
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                <ShieldCheckIcon className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Clearance NORMAL
              </span>
            </div>
          </section>
        </Reveal>

        <Reveal>
          <CourtRoleManual casesItems={casesList} crItems={(courtReviews?.items || [])} />
        </Reveal>

        <Reveal delay={120}>
          <GlassCard title="Requires Attention" icon={ExclamationTriangleIcon} action={attentionItems.length > 0 ? <SectionLink to="/workflow">Review</SectionLink> : undefined} className={`mb-6 ${attentionItems.length > 0 ? '!border-violet-500/40' : ''}`}>
            {attentionItems.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Nothing requires a court action right now. Court access is read-only — review queues are surfaced here whenever backend-authoritative items (pending workflows, documents awaiting review, integrity flags) enter your scope.
              </p>
            ) : (
              <ul className="space-y-2">
                {attentionItems.map((item, i) => (
                  <li key={i}>
                    <Link to={item.to} className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300 hover:text-violet-300 transition-colors">
                      <item.icon className="w-4 h-4 text-violet-400 shrink-0" aria-hidden="true" />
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
            <GlassCard title="Case to Court Review" icon={ScaleIcon}>
              <div className="flex flex-wrap items-center gap-2">
                {RELATIONSHIP_STEPS.map((step, i) => (
                  <React.Fragment key={step.label}>
                    <div className="flex items-center gap-1.5 rounded-lg border border-violet-500/20 bg-violet-500/5 px-2.5 py-1.5">
                      <step.icon className="w-3.5 h-3.5 text-violet-400" aria-hidden="true" />
                      <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">{step.label}</span>
                    </div>
                    {i < RELATIONSHIP_STEPS.length - 1 && <ArrowRightIcon className="w-3 h-3 text-slate-600" aria-hidden="true" />}
                  </React.Fragment>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 mt-3">
                Court-facing review is read-only. Case records must reach APPROVED / CLOSED / ARCHIVED before they enter this scope, and every listed record is authorized by the backend at the case, sensitivity and status level.
              </p>
            </GlassCard>
          </Reveal>

          <Reveal delay={180} className="lg:col-span-2">
            <GlassCard title="Court Review Workflow" icon={ChartBarIcon} action={canSeeWorkflow ? <SectionLink to="/workflow">Open Workflow</SectionLink> : undefined}>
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
                      <p className="col-span-3 text-xs text-slate-500 italic">No workflows currently visible within court scope.</p>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-3">
                    View-only: the COURT_USER role is not granted approve / reject / send-back permissions, so the backend enforces read-only progress tracking. SENSITIVE and HIGHLY_CLASSIFIED records are excluded by clearance.
                  </p>
                </>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={200}>
            <GlassCard title="Court Case Queue" icon={FolderOpenIcon} action={<SectionLink to="/cases">All Cases</SectionLink>}>
              {casesError ? (
                <SectionError message={casesError} onRetry={loadCases} />
              ) : casesList.length === 0 ? (
                <EmptyState message="No court-ready cases are currently in scope." />
              ) : (
                <div className="space-y-3">
                  {casesList.map((c) => (
                    <button
                      key={c._id}
                      onClick={() => { setActiveCaseId(c._id); loadCaseDetail(c._id); }}
                      className={`w-full text-left block rounded-lg border p-4 transition-colors ${activeCaseId === c._id ? 'border-violet-500/50 bg-violet-500/5' : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 hover:border-violet-500/30'}`}
                      aria-pressed={activeCaseId === c._id}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="font-mono text-[11px] text-violet-300">{c.caseNumber}</span>
                        <span className="flex items-center gap-2">
                          <StatusBadge status={c.status} />
                          <SensitivityBadge level={c.sensitivity} />
                        </span>
                      </div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{cut(c.title, 64)}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {label(c.type || c.category || 'Case')} · {label(c.priority || 'Normal')} priority · updated {timeAgo(c.updatedAt)}
                      </p>
                    </button>
                  ))}
                  {highPriorityCases > 0 && (
                    <p className="text-[11px] text-violet-400/80">High priority record — judicial attention recommended.</p>
                  )}
                </div>
              )}
            </GlassCard>
          </Reveal>

          <Reveal delay={260}>
            <GlassCard title="Court Review Workflow Queue" icon={ArrowsRightLeftIcon} action={canSeeWorkflow ? <SectionLink to="/workflow">Workflow Module</SectionLink> : undefined}>
              {wfQueueError ? (
                <SectionError message={wfQueueError} onRetry={loadWorkflowPending} />
              ) : pendingWorkflows.length === 0 ? (
                <EmptyState message="No back-tracking items are waiting on a court-stage decision. This queue stays read-only — any action requires permissions the COURT_USER role does not hold." />
              ) : (
                <div className="space-y-3">
                  {pendingWorkflows.map((w) => (
                    <Link key={w._id} to="/workflow" className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-4 hover:border-violet-500/30 transition-colors">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{cut(w.definitionName, 40)}</span>
                        <WorkflowStatusBadge status={w.status} />
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {caseRef(w.entity) || caseRef(w.caseId)} · Step {w.currentStepNumber || '—'} · updated {timeAgo(w.updatedAt || w.submittedAt)}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <Reveal delay={290}>
          <GlassCard title="Court Review Queue — Controlled Access" icon={ScaleIcon} action={<SectionLink to="/cases">Open Cases</SectionLink>} className="mb-8">
            {courtReviewsError ? (
              <SectionError message={courtReviewsError} onRetry={loadCourtReviews} />
            ) : courtReviewList.length === 0 ? (
              <EmptyState message="No court review rounds exist. Court review is never triggered automatically — it requires an explicit, audited request by an authorized officer (Legal, Super, Senior, or Investigation Officer) for a court referral, filing, or authorized legal process." />
            ) : (
              <div className="space-y-3">
                {courtReviewList.map((r) => {
                  const caseObj = r.entity || r.caseId || {};
                  const caseNum = caseObj.caseNumber || '—';
                  const caseId = caseObj._id || caseObj;
                  const ROUND_STATUS_META = {
                    REQUESTED: { label: 'Awaiting Assignment', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
                    ASSIGNED: { label: 'Assigned', cls: 'border-blue-500/30 bg-blue-500/10 text-blue-300' },
                    ACCESSED: { label: 'Accessed', cls: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300' },
                    RESPONSE_RECORDED: { label: 'Response Recorded', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-300' },
                    COMPLETED: { label: 'Completed', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
                  };
                  const meta = ROUND_STATUS_META[r.status] || { label: r.status, cls: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' };
                  return (
                    <Link
                      key={`${r._id || r.round}-${caseId}`}
                      to={`/cases/${caseId}`}
                      className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-4 hover:border-violet-500/30 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="font-mono text-[11px] text-violet-300">{caseNum}</span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${meta.cls}`}>{meta.label}</span>
                      </div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Round {r.round}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Requested by {r.requester?.name || '—'} · {timeAgo(r.requestedAt)}
                        {r.assignedTo && ` · Assigned to ${r.assignedTo.name || '—'}`}
                      </p>
                      {r.requestReason && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 whitespace-pre-wrap">{cut(r.requestReason, 120)}</p>
                      )}
                    </Link>
                  );
                })}
                {activeCourtReviews.length > 0 && (
                  <p className="text-[11px] text-amber-400/80">{activeCourtReviews.length} active round(s) awaiting assignment or court-side response — assignment scopes the court user to the case.</p>
                )}
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
              This section lists conditional court review rounds surfaced from <span className="font-mono text-slate-600 dark:text-slate-400">/court-reviews</span>.
              Each round follows REQUESTED → ASSIGNED → ACCESSED → RESPONSE_RECORDED → COMPLETED. A completed round never closes
              or archives the case, never declares guilt, and is not a verdict determination.
            </p>
          </GlassCard>
        </Reveal>

        <Reveal delay={300}>
          <GlassCard title="Court Document Review" icon={DocumentTextIcon} action={canReviewDocuments ? <SectionLink to="/documents">All Documents</SectionLink> : undefined} className="mb-8">
            {docsError ? (
              <SectionError message={docsError} onRetry={loadDocs} />
            ) : docsList.length === 0 ? (
              <EmptyState message="No court-filing documents are currently visible to this role. Documents are case-scoped and clearance-filtered by the backend." />
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full min-w-[720px] text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="pb-2 pr-3">Document</th>
                      <th className="pb-2 pr-3">Type</th>
                      <th className="pb-2 pr-3">Status</th>
                      <th className="pb-2 pr-3">Integrity</th>
                      <th className="pb-2 pr-3">Sensitivity</th>
                      <th className="pb-2 pr-3">Case</th>
                      <th className="pb-2">Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docsList.map((d) => (
                      <tr key={d._id} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                        <td className="py-2.5 pr-3">
                          <p className="font-mono text-[11px] text-violet-300">{d.documentNumber}</p>
                          <p className="text-slate-600 dark:text-slate-400">{cut(d.title, 38)}</p>
                        </td>
                        <td className="py-2.5 pr-3">{label(d.documentType)}</td>
                        <td className="py-2.5 pr-3"><WorkflowStatusBadge status={d.status} /></td>
                        <td className="py-2.5 pr-3"><IntegrityBadge status={d.integrityStatus} /></td>
                        <td className="py-2.5 pr-3"><SensitivityBadge level={d.sensitivity} /></td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{caseRef(d.caseId) || caseRef(d.case)}</td>
                        <td className="py-2.5 text-slate-500">{timeAgo(d.uploadedAt || d.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-3">
              This role is granted documents.download for authorized filings — records are returned only when their parent case is court-ready and within clearance.
            </p>
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={340}>
            <GlassCard title="Court Case Record & Timeline" icon={ClockIcon} action={activeCaseId ? <SectionLink to={`/cases/${activeCaseId}`}>Open Record</SectionLink> : undefined}>
              {caseDetailError ? (
                <SectionError message={caseDetailError} onRetry={() => loadCaseDetail(activeCaseId)} />
              ) : !caseDetail ? (
                <EmptyState message="Select a case from the queue to inspect its recorded history." />
              ) : (
                <>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-mono text-[11px] text-violet-300">{caseDetail.caseNumber}</span>
                      <span className="flex items-center gap-2">
                        <StatusBadge status={caseDetail.status} />
                        <SensitivityBadge level={caseDetail.sensitivity} />
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200 mt-1">{cut(caseDetail.title, 70)}</p>
                    <p className="text-[11px] text-slate-500 mt-1">{cut(caseDetail.description, 130)}</p>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                        <p className="text-[10px] text-slate-500">Type</p>
                        <p className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">{label(caseDetail.type || caseDetail.category || 'Case')}</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                        <p className="text-[10px] text-slate-500">Priority</p>
                        <p className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">{label(caseDetail.priority || 'Normal')}</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                        <p className="text-[10px] text-slate-500">Incident</p>
                        <p className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">{fmtDate(caseDetail.incidentDate)}</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                        <p className="text-[10px] text-slate-500">Reporting</p>
                        <p className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">{fmtDate(caseDetail.reportedDate)}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {(caseDetail.tags || []).map((t) => <span key={t} className="rounded-full border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 px-2 py-0.5 text-[10px] text-slate-700 dark:text-slate-300">#{t}</span>)}
                      {!caseDetail.tags?.length && <span className="text-[10px] text-slate-600 italic">No tags</span>}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-3">
                      Created by {caseDetail.createdBy?.name || '—'} · {fmtDate(caseDetail.createdAt)} · Closed {fmtDate(caseDetail.closedAt)}
                    </p>
                    {caseDetail.closingSummary && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-2 mt-2">Closing summary: {cut(caseDetail.closingSummary, 140)}</p>
                    )}
                  </div>
                  <div className="mt-4">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Record Timeline</p>
                      <p className="text-[10px] text-slate-500">{Array.isArray(timeline) ? timeline.length : 0} event(s)</p>
                    </div>
                    {timelineError ? (
                      <p className="text-xs text-red-400">{describeApiError(timelineError)}</p>
                    ) : !timeline || timeline.length === 0 ? (
                      <p className="text-xs text-slate-500 italic">No timeline events recorded for this case yet.</p>
                    ) : (
                      <ol className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {timeline.map((ev) => (
                          <li key={ev._id || ev.timestamp} className="flex items-start gap-3 text-xs">
                            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-violet-400/70 shrink-0" aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                              <span className="text-slate-700 dark:text-slate-300 font-medium">{label(ev.type || ev.action)}</span>
                              <span className="block text-[10px] text-slate-500">
                                {cut(ev.description, 90)} · by {ev.performedBy?.name || ev.performedBy?.email || 'system'} ({ev.performedBy?.role || 'system'})
                              </span>
                            </span>
                            <span className="text-[10px] text-slate-500 shrink-0">{timeAgo(ev.timestamp)}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                  {(caseDetail.notes || []).length > 0 && (
                    <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Case Notes</p>
                      <ul className="space-y-1.5">
                        {(caseDetail.notes || []).slice().reverse().map((n, i) => (
                          <li key={i} className="flex items-start gap-3 text-xs text-slate-600 dark:text-slate-400">
                            <DocumentTextIcon className="w-3.5 h-3.5 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
                            <span className="min-w-0 flex-1">{cut(n.text, 110)}</span>
                            <span className="text-[10px] text-slate-600 shrink-0">{timeAgo(n.timestamp)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </GlassCard>
          </Reveal>

          <div className="space-y-6">
            <Reveal delay={380}>
              <GlassCard title="Sensitivity & Data Isolation" icon={LockClosedIcon} className="!border-violet-500/30">
                <p className="text-xs text-slate-700 dark:text-slate-300 mb-3">
                  This role has <span className="text-emerald-300 font-medium">NORMAL</span> clearance only. CONFIDENTIAL, SENSITIVE and HIGHLY_CLASSIFIED case records — and every evidence record — are excluded by backend authorization and never reflected here.
                </p>
                <div className="grid grid-cols-2 gap-2 mb-4">
                  {Object.keys(SENSITIVITY_META).map((level) => (
                    <div key={level} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                      <div className="flex items-center justify-between">
                        <SensitivityBadge level={level} />
                        <span className={`text-[10px] font-semibold ${level === 'NORMAL' ? 'text-emerald-300' : 'text-red-300'}`}>{level === 'NORMAL' ? 'Cleared' : 'Blocked'}</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">{casesList.filter((c) => c.sensitivity === level).length} case(s) in scope</p>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                    <p className="text-base font-bold text-slate-900 dark:text-slate-100">{stats ? stats.closed + stats.archived : '—'}</p>
                    <p className="text-[10px] text-slate-500">Closed &amp; archived in scope</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                    <p className="text-base font-bold text-slate-900 dark:text-slate-100">{docsList.length}</p>
                    <p className="text-[10px] text-slate-500">Documents in scope</p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mb-2">Case status scope: APPROVED / CLOSED / ARCHIVED only.</p>
              </GlassCard>
            </Reveal>

            <Reveal delay={440}>
              <GlassCard title="Backend Authorization Scope" icon={ShieldCheckIcon}>
                <p className="text-xs text-slate-600 dark:text-slate-400 mb-3">
                  Access is enforced authoritatively by the backend — the dashboard only renders what role-based ACL, case status scope and clearance allow.
                </p>
                <div className="space-y-2">
                  {ACCESS_PANEL.granted.map((a) => <AccessChip key={a.perm} label={`${a.label} (${a.perm})`} granted />)}
                  {ACCESS_PANEL.denied.map((a) => <AccessChip key={a.perm} label={`${a.label} (${a.perm})`} granted={false} />)}
                </div>
                <div className="flex items-center gap-2 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
                  <FingerPrintIcon className="w-4 h-4 text-violet-400" aria-hidden="true" />
                  <p className="text-[11px] text-slate-500">Denied modules return 403 at the API — verified by direct probes, never bypassed by the UI.</p>
                </div>
              </GlassCard>
            </Reveal>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={480}>
            <GlassCard title="Document & Record Integrity" icon={FingerPrintIcon}>
              {docsError ? (
                <SectionError message={docsError} onRetry={loadDocs} />
              ) : docsList.length === 0 ? (
                <EmptyState message="No document records in scope to inspect for integrity." />
              ) : (
                <div className="space-y-3">
                  {docsList.map((d) => {
                    const verified = d.verificationStatus ?? d.integrityStatus;
                    return (
                      <div key={d._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-mono text-[11px] text-violet-300">{d.documentNumber} · v{d.version || 1}</p>
                          <IntegrityBadge status={d.integrityStatus} />
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{cut(d.title, 60)}</p>
                        <div className="flex flex-wrap items-center gap-3 mt-2 text-[10px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheckIcon className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                            Verification: {label(verified)}
                          </span>
                          {d.verifiedBy && <span>verified by {typeof d.verifiedBy === 'object' ? d.verifiedBy.name : d.verifiedBy}</span>}
                          <span>sensitivity {label(d.sensitivity)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-[11px] text-slate-500 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
                Integrity status is recorded by the backend. Direct re-verification (documents.integrity / forensic scoring) is a forensic capability this role is not granted — displayed statuses are authoritative server fields.
              </p>
            </GlassCard>
          </Reveal>

          <Reveal delay={520}>
            <GlassCard title="Evidence Reference" icon={CubeIcon} className={canSeeEvidence ? '' : '!border-slate-300 dark:border-slate-700/60'}>
              {canSeeEvidence ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-700 dark:text-slate-300">Sealed and released evidence tied to authorized cases in this scope.</p>
                  <Link to="/evidence" className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-500/20 transition-colors">
                    Open Evidence Module <ArrowRightIcon className="w-3 h-3" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/60"><LockClosedIcon className="w-5 h-5 text-slate-500" aria-hidden="true" /></div>
                  <div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Evidence access is not granted to the COURT_USER role. The evidence module (chain of custody, sealing, forensic custody) is scoped to forensic and investigating custodians — this dashboard renders no evidence content, counts or links.
                    </p>
                    <p className="text-[11px] text-slate-500 mt-2">
                      Direct API access returns an explicit <span className="font-mono text-red-300">403 Insufficient permissions</span> for this role, enforced by backend RBAC.
                    </p>
                  </div>
                </div>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={560}>
            <GlassCard title="Search & AI Assistant" icon={MagnifyingGlassIcon}>
              {canSearch ? (
                <div className="mb-4">
                  <form
                    onSubmit={(e) => { e.preventDefault(); searchNow(); }}
                    className="flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-2 focus-within:border-violet-500/40"
                  >
                    <MagnifyingGlassIcon className="w-4 h-4 text-violet-400 shrink-0" aria-hidden="true" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search court-scoped records…"
                      className="flex-1 bg-transparent text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-600 outline-none"
                      aria-label="Search records"
                    />
                    <button type="submit" disabled={searching} className="text-[10px] font-semibold text-violet-300 disabled:opacity-50">Search</button>
                  </form>
                  {searchError && <p className="text-[11px] text-red-400 mt-2">{describeApiError(searchError)}</p>}
                  {searchResults && (
                    <div className="mt-3">
                      {searchResults.length === 0 ? (
                        <p className="text-xs text-slate-500 italic">No authorized matches — records outside scope are simply not returned.</p>
                      ) : (
                        <ul className="space-y-2 max-h-52 overflow-y-auto pr-1">
                          {searchResults.map((r, i) => {
                            const meta = SEARCH_SOURCE_META[r.sourceType] || { label: r.sourceType, badge: 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200' };
                            return (
                              <li key={i} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>{meta.label}</span>
                                  <span className="text-[10px] text-slate-500">score {r.score}</span>
                                </div>
                                <p className="text-xs text-slate-700 dark:text-slate-300 mt-1.5">{cut(r.title, 70)}</p>
                                <p className="text-[10px] text-slate-500 mt-0.5">{cut(String(r.snippet || '').replace(/\n/g, ' '), 120)}</p>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500 mt-3">
                    Search is authorization-first: results are case-scoped and evidence chunks are suppressed by the backend for roles without evidence.view — this role receives only approved/closed/archived case and document matches.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic mb-4">Search is not enabled for this role access scope.</p>
              )}
              <div className="flex items-center gap-2 mb-2">
                <CpuChipIcon className={`w-4 h-4 ${aiOnline ? 'text-emerald-400' : aiDegraded ? 'text-amber-400' : 'text-red-400'}`} aria-hidden="true" />
                <p className="text-xs text-slate-700 dark:text-slate-300">AI/RAG assistant — advisory only</p>
              </div>
              {aiOnline ? (
                <p className="text-[11px] text-emerald-300/80">AI service online. Advisory answers are limited to records this role may access.</p>
              ) : (
                <p className="text-[11px] text-red-300/80">
                  AI service is currently unavailable — advisory analysis remains offline until the service restores. No fabricated results are shown.
                </p>
              )}
              <div className="flex items-start gap-3 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
                <LockClosedIcon className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
                <p className="text-[11px] text-slate-500">
                  Deep document analytics (documents.verify) is a forensic capability this role is not granted — the AI analytics module is not surfaced here.
                </p>
              </div>
            </GlassCard>
          </Reveal>

          <Reveal delay={600}>
            <GlassCard title="Recent Court Activity" icon={ClockIcon} action={<SectionLink to="/cases">Activity</SectionLink>}>
              {recentActivity.length === 0 ? (
                <EmptyState message="No recent activity within court scope." />
              ) : (
                <ul className="space-y-2.5">
                  {recentActivity.map((item, i) => (
                    <li key={i}>
                      <Link to={item.to} className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 hover:text-violet-300 transition-colors">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-violet-400/70 shrink-0" aria-hidden="true" />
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

        <Reveal delay={640}>
          <GlassCard title="Quick Actions" icon={ArrowRightIcon}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {QUICK_ACTIONS.map((a) => (
                <Link key={a.label} to={a.to} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3.5 hover:border-violet-500/40 transition-colors">
                  <a.icon className="w-5 h-5 text-violet-400 mb-2" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{a.label}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{a.desc}</p>
                </Link>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
              Evidence custody and AI document analytics are intentionally absent here — neither capability is granted to the COURT_USER role.
            </p>
          </GlassCard>
        </Reveal>
      </div>
    </Layout>
  );
}

function CASE_TYPE_LABEL(c) {
  return label(c.type || c.category || 'Case');
}