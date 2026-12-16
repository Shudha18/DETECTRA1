import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import StatusBadge from '../../components/common/StatusBadge';
import useAuth from '../../hooks/useAuth';
import evidenceService from '../../services/evidence.service';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import forensicService from '../../services/forensic.service';
import workflowService from '../../services/workflow.service';
import { describeApiError } from '../../utils/requestErrors';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import ForensicRoleManual from '../../components/common/ForensicRoleManual';
import {
  ArrowPathIcon,
  CpuChipIcon,
  BeakerIcon,
  FingerPrintIcon,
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

const EV_STATUS_META = {
  REGISTERED: { label: 'Registered', color: '#60a5fa' },
  IN_CUSTODY: { label: 'In Custody', color: '#818cf8' },
  UNDER_EXAMINATION: { label: 'Under Examination', color: '#fbbf24' },
  TRANSFERRED: { label: 'Transferred', color: '#c084fc' },
  RETURNED: { label: 'Returned', color: '#2dd4bf' },
  SEALED: { label: 'Sealed', color: '#f97316' },
  RELEASED: { label: 'Released', color: '#34d399' },
  ARCHIVED: { label: 'Archived', color: '#94a3b8' },
};

const INTEGRITY_META = {
  NEVER_CHECKED: { label: 'Never Checked', color: '#94a3b8', border: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' },
  INTACT: { label: 'Intact', color: '#34d399', border: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  MISMATCH: { label: 'Mismatch', color: '#ef4444', border: 'border-red-500/30 bg-red-500/10 text-red-300' },
  FILE_MISSING: { label: 'File Missing', color: '#ef4444', border: 'border-red-500/30 bg-red-500/10 text-red-300' },
};

const CUSTODY_LABELS = {
  EVIDENCE_REGISTERED: 'Registered',
  EVIDENCE_RECEIVED: 'Received',
  EVIDENCE_TRANSFERRED: 'Transferred',
  EVIDENCE_ACCEPTED: 'Accepted',
  EVIDENCE_RELEASED: 'Released',
  EVIDENCE_RETURNED: 'Returned',
  EVIDENCE_SEALED: 'Sealed',
  EVIDENCE_UNSEALED: 'Unsealed',
  EVIDENCE_EXAMINATION_STARTED: 'Examination Started',
  EVIDENCE_EXAMINATION_COMPLETED: 'Examination Completed',
  EVIDENCE_ARCHIVED: 'Archived',
  EVIDENCE_INTEGRITY_CHECKED: 'Integrity Checked',
};

const FR_STATUS_META = {
  REQUESTED: { label: 'Requested', color: '#38bdf8' },
  ASSIGNED: { label: 'Assigned', color: '#818cf8' },
  IN_EXAMINATION: { label: 'In Examination', color: '#fbbf24' },
  FINDINGS_RECORDED: { label: 'Findings Recorded', color: '#a855f7' },
  COMPLETED: { label: 'Completed', color: '#34d399' },
};

const SENSITIVITY_META = {
  NORMAL: { label: 'Normal', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  CONFIDENTIAL: { label: 'Confidential', badge: 'border-blue-500/40 bg-blue-500/10 text-blue-300' },
  SENSITIVE: { label: 'Sensitive', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  HIGHLY_CLASSIFIED: { label: 'Highly Classified', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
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
  return <Link to={to} className="inline-flex items-center gap-1 rounded-md border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/20 transition-colors">{children}</Link>;
}
function SectionLink({ to, children }) {
  return <Link to={to} className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors">{children} <ArrowRightIcon className="w-3 h-3" /></Link>;
}

function GlassCard({ title, icon: Icon, children, action, className = '' }) {
  return (
    <section className={`detectra-glass-card rounded-xl p-5 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="w-4.5 h-4.5 text-cyan-400" />}
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </section>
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
      {onRetry && <button onClick={onRetry} className="text-xs text-cyan-400 hover:text-cyan-300 border border-cyan-500/30 rounded px-2 py-1">Retry</button>}
    </div>
  );
}

function ExamFormModal({ title, onClose, onSubmit, fields }) {
  const [values, setValues] = React.useState(() => fields.reduce((acc, f) => ({ ...acc, [f.key]: f.default || '' }), {}));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="detectra-glass-card rounded-xl p-6 w-full max-w-md border border-slate-300 dark:border-slate-700" onClick={(e) => e.stopPropagation()}>
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-4">{title}</h4>
        {fields.map((f) => (
          <div key={f.key} className="mb-3">
            <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">{f.label}</label>
            {f.type === 'textarea' ? (
              <textarea value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="w-full bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200" rows={3} />
            ) : (
              <input type="text" value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="w-full bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200" />
            )}
          </div>
        ))}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-slate-600">Cancel</button>
          <button onClick={() => onSubmit(values)} className="px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20">Submit</button>
        </div>
      </div>
    </div>
  );
}

export default function ForensicOfficerDashboard() {
  const { hasPermission, user } = useAuth();
  const [now, setNow] = useState(new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);

  const [evDashboard, setEvDashboard] = useState(null);
  const [evError, setEvError] = useState(null);
  const [evidence, setEvidence] = useState(null);
  const [evidenceError, setEvidenceError] = useState(null);
  const [cases, setCases] = useState(null);
  const [casesError, setCasesError] = useState(null);
  const [docs, setDocs] = useState(null);
  const [docsError, setDocsError] = useState(null);
  const [wfStats, setWfStats] = useState(null);
  const [wfError, setWfError] = useState(null);
  const [wfPending, setWfPending] = useState(null);
  const [wfQueueError, setWfQueueError] = useState(null);
  const [health, setHealth] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);
  const [custodyMap, setCustodyMap] = useState({});
  const [examModal, setExamModal] = useState(null);
  const [frRequests, setFrRequests] = useState(null);
  const [frError, setFrError] = useState(null);

  const aiOnline = aiHealth?.state === 'ONLINE';
  const aiDegraded = aiHealth?.state === 'DEGRADED';

  const systemOverall = useMemo(() => {
    if (!health) return 'Checking…';
    if (!aiOnline && !aiDegraded) return 'AI Offline';
    if (aiDegraded) return 'AI Degraded';
    return 'All Systems Operational';
  }, [health, aiOnline, aiDegraded]);

  useEffect(() => { const id = setInterval(() => setNow(new Date()), 10000); return () => clearInterval(id); }, []);

  const loadEvidenceDashboard = useCallback(async () => {
    try { const r = await evidenceService.getDashboard(); setEvDashboard(r.data.data?.summary || null); setEvError(null); } catch (e) { setEvError(e); }
  }, []);
  const loadEvidence = useCallback(async () => {
    try { const r = await evidenceService.getAll({ limit: 50, sortBy: '-updatedAt' }); setEvidence(r.data.data || null); setEvidenceError(null); } catch (e) { setEvidenceError(e); }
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
  const loadWorkflowPending = useCallback(async () => {
    try { const r = await workflowService.listPending({ limit: 50 }); setWfPending(r.data.data || null); setWfQueueError(null); } catch (e) { setWfQueueError(e); }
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

  const loadForensicRequests = useCallback(async () => {
    try { const r = await forensicService.list({ limit: 50 }); setFrRequests(r.data.data || null); setFrError(null); } catch (e) { setFrError(e); }
  }, []);

  const loadCustody = useCallback(async (items) => {
    if (!items || !items.length) return;
    const map = {};
    const toLoad = items.slice(0, 5);
    await Promise.allSettled(toLoad.map(async (ev) => {
      try {
        const r = await evidenceService.getCustody(ev._id, { limit: 20 });
        map[ev._id] = r.data.data?.events || [];
      } catch { map[ev._id] = []; }
    }));
    setCustodyMap(map);
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([
      loadEvidenceDashboard(), loadEvidence(), loadCases(), loadDocs(),
      loadWorkflowStats(), loadWorkflowPending(), loadForensicRequests(), loadHealth(), loadAiHealth(),
    ]);
    const ev = evidence;
    if (ev?.evidence) await loadCustody(ev.evidence);
    setRefreshing(false);
  }, [loadEvidenceDashboard, loadEvidence, loadCases, loadDocs, loadWorkflowStats, loadWorkflowPending, loadForensicRequests, loadHealth, loadAiHealth, loadCustody, evidence]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      await Promise.allSettled([
        loadEvidenceDashboard(), loadEvidence(), loadCases(), loadDocs(),
        loadWorkflowStats(), loadWorkflowPending(), loadForensicRequests(), loadHealth(), loadAiHealth(),
      ]);
      if (!cancelled) setShowSkeleton(false);
    };
    load();
    return () => { cancelled = true; };
  }, [loadEvidenceDashboard, loadEvidence, loadCases, loadDocs, loadWorkflowStats, loadWorkflowPending, loadForensicRequests, loadHealth, loadAiHealth]);

  const recentCustodyEvents = useMemo(() => {
    const all = [];
    Object.values(custodyMap).forEach((events) => {
      (events || []).forEach((ev) => all.push(ev));
    });
    return all.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 12);
  }, [custodyMap]);

  const evSummary = evDashboard;
  const evidenceItems = useMemo(() => evidence?.evidence || [], [evidence]);
  const caseList = useMemo(() => cases?.cases || [], [cases]);
  const docList = useMemo(() => docs?.documents || [], [docs]);
  const wfQueue = useMemo(() => wfPending?.instances || [], [wfPending]);
  const forensicDocs = useMemo(() => docList.filter((d) => d.documentType === 'EVIDENCE_REPORT' || d.documentType === 'FORENSIC_REPORT' || d.documentType === 'INVESTIGATION_REPORT'), [docList]);
  const docsNeedingReview = useMemo(() => docList.filter((d) => d.status === 'PENDING_REVIEW' || d.status === 'CORRECTION_REQUIRED'), [docList]);
  const activeExaminations = useMemo(() => evidenceItems.filter((e) => e.status === 'UNDER_EXAMINATION'), [evidenceItems]);
  const wfActionable = useMemo(() => wfQueue.filter((i) => (i.actionsAllowed || []).length > 0), [wfQueue]);

  const totalEvidence = evSummary?.total ?? evidenceItems.length;
  const wfTotal = wfStats?.total ?? 0;

  const underExaminationCount = evSummary?.underExamination ?? evidenceItems.filter((e) => e.status === 'UNDER_EXAMINATION').length;
  const inCustodyCount = evSummary?.inCustody ?? 0;
  const sealedCount = evSummary?.sealed ?? 0;
  const integrityIssues = evSummary?.integrityIssues ?? 0;
  const integrityChecked = evSummary?.integrityChecked ?? 0;
  const awaitingExaminationCount = inCustodyCount;

  const actionableCount = wfActionable.length;

  const myFrId = user?.id || user?._id;
  const frList = useMemo(() => (frRequests?.requests || []), [frRequests]);
  const frActionable = useMemo(() => frList.filter((r) => {
    if (!['REQUESTED', 'ASSIGNED', 'FINDINGS_RECORDED'].includes(r.status)) return false;
    if (r.status === 'REQUESTED') return !r.assignedTo;
    return r.assignedTo && String(r.assignedTo._id || r.assignedTo) === String(myFrId);
  }), [frList, myFrId]);

  const attentionItems = (() => {
    const items = [];
    if (integrityIssues > 0) items.push({ label: `${integrityIssues} evidence item(s) flagged with integrity issues`, tone: 'red', icon: ShieldExclamationIcon, to: '/evidence', time: attentionTime() });
    if (activeExaminations.length > 0) items.push({ label: `${activeExaminations.length} evidence item(s) under forensic examination`, tone: 'amber', icon: BeakerIcon, to: '/evidence', time: attentionTime() });
    if (actionableCount > 0) items.push({ label: `${actionableCount} forensic workflow action(s) awaiting your decision`, tone: 'amber', icon: ArrowsRightLeftIcon, to: '/workflow', time: attentionTime() });
    if (docsNeedingReview.length > 0) items.push({ label: `${docsNeedingReview.length} document(s) require review or correction`, tone: 'red', icon: DocumentTextIcon, to: '/documents', time: attentionTime() });
    if (awaitingExaminationCount > 0 && activeExaminations.length === 0) items.push({ label: `${awaitingExaminationCount} evidence item(s) awaiting examination`, tone: 'blue', icon: CubeIcon, to: '/evidence', time: attentionTime() });
    if (frActionable.length > 0) items.push({ label: `${frActionable.length} forensic review request(s) awaiting your action`, tone: 'amber', icon: BeakerIcon, to: '/cases', time: attentionTime() });
    return items;
  })();

  const wfStatuses = wfStats?.statusCounts || {};
  const wfItems = Object.entries(WORKFLOW_STATUS_META).map(([key, meta]) => ({ key, label: meta.label, count: wfStatuses[key] || 0, color: meta.color }));

  const recentActivity = (() => {
    const items = [];
    evidenceItems.slice(0, 6).forEach((ev) => {
      if (ev.status === 'UNDER_EXAMINATION') items.push({ kind: 'examining', text: `Examining: ${cut(ev.title, 40)}`, sub: ev.evidenceNumber, to: '/evidence', time: ev.updatedAt });
      else if (ev.status === 'IN_CUSTODY') items.push({ kind: 'custody', text: `In custody: ${cut(ev.title, 40)}`, sub: ev.evidenceNumber, to: '/evidence', time: ev.updatedAt });
      else if (ev.status === 'RELEASED') items.push({ kind: 'released', text: `Released: ${cut(ev.title, 40)}`, sub: ev.evidenceNumber, to: '/evidence', time: ev.updatedAt });
      else items.push({ kind: 'evidence', text: `${ev.evidenceNumber}: ${cut(ev.title, 40)}`, sub: EV_STATUS_META[ev.status]?.label || ev.status, to: '/evidence', time: ev.updatedAt });
    });
    forensicDocs.slice(0, 4).forEach((d) => {
      items.push({ kind: 'doc', text: `${d.documentNumber}: ${cut(d.title, 40)}`, sub: label(d.status), to: '/documents', time: d.uploadedAt || d.updatedAt });
    });
    return items.sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 10);
  })();

  useEffect(() => {
    if (evidence?.evidence) loadCustody(evidence.evidence);
  }, [evidence, loadCustody]);

  const activityMeta = {
    examining: { icon: BeakerIcon, ring: 'bg-amber-500/10 text-amber-400' },
    custody: { icon: ShieldCheckIcon, ring: 'bg-indigo-500/10 text-indigo-400' },
    released: { icon: ArrowRightIcon, ring: 'bg-emerald-500/10 text-emerald-400' },
    evidence: { icon: CubeIcon, ring: 'bg-cyan-500/10 text-cyan-400' },
    doc: { icon: DocumentTextIcon, ring: 'bg-violet-500/10 text-violet-400' },
    workflow: { icon: ArrowsRightLeftIcon, ring: 'bg-amber-500/10 text-amber-400' },
  };

  const qas = useMemo(() => [
    { label: 'Open Evidence', desc: 'View and manage authorized evidence', icon: CubeIcon, to: '/evidence', permission: 'evidence.view' },
    { label: 'Case Overview', desc: 'View authorized case records', icon: FolderOpenIcon, to: '/cases', permission: 'cases.view' },
    { label: 'Review Documents', desc: 'Forensic and evidence reports', icon: DocumentTextIcon, to: '/documents', permission: 'documents.view' },
    { label: 'Review Workflow', desc: 'Forensic workflow and approvals', icon: ArrowsRightLeftIcon, to: '/workflow', permission: 'workflow.view' },
    { label: 'Intelligence Search', desc: 'Authorization-first semantic search', icon: MagnifyingGlassIcon, to: '/search', permission: 'cases.view' },
    { label: 'AI Analysis', desc: 'Advisory document intelligence', icon: CpuChipIcon, to: '/ai-analysis', permission: 'documents.verify' },
  ], []);

  async function handleExamAction(values) {
    if (!examModal) return;
    try {
      if (examModal.type === 'start') {
        await evidenceService.startExamination(examModal.evId, { purpose: values.purpose || 'Examination', notes: values.notes || null });
      } else if (examModal.type === 'complete') {
        await evidenceService.completeExamination(examModal.evId, { notes: values.notes || null, resultReference: values.resultReference || null });
      } else if (examModal.type === 'verifyIntegrity') {
        await evidenceService.verifyIntegrity(examModal.evId);
      } else if (examModal.type === 'verifyChain') {
        await evidenceService.verifyChain(examModal.evId);
      }
      setExamModal(null);
      await Promise.allSettled([loadEvidence(), loadEvidenceDashboard()]);
      if (evidence?.evidence) await loadCustody(evidence.evidence);
    } catch (e) {
      alert(describeApiError ? describeApiError(e) : String(e));
    }
  }

  return (
    <Layout>
      <div className="pointer-events-none fixed inset-0 z-0 opacity-70" aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" />
        <div className="detectra-grid-bg absolute inset-0" />
      </div>

      <div className="relative z-10">
        {/* Hero */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-3 flex-wrap">
              Forensic Evidence Command
              <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">FORENSIC OFFICER</span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">Examine authorized evidence, maintain chain of custody, verify integrity, and manage forensic findings securely.</p>
            <WorkflowChainBanner
              chain={['INVESTIGATION_OFFICER', 'FORENSIC_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'COURT_USER']}
              note="Forensic review is conditional: an IO/Senior/Super Officer requests it, you accept, examine and record findings, then the case returns to the Senior → Super review chain. You never approve or reject the case itself."
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5"><ShieldCheckIcon className="w-3.5 h-3.5" aria-hidden="true" />{user?.name || user?.email || 'Forensic Officer'}</span>
              <span className="inline-flex items-center gap-1.5"><BeakerIcon className="w-3.5 h-3.5" aria-hidden="true" />{systemOverall}</span>
            </div>
          </div>
          <div className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-2"><ClockIcon className="w-4 h-4" aria-hidden="true" />{now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span>
            <span className="hidden sm:inline-flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />{now.toLocaleTimeString()}</span>
            <button onClick={refreshAll} disabled={refreshing} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300 transition-colors disabled:opacity-60" title="Refresh dashboard data">
              <ArrowPathIcon className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />{refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Search entry */}
        {hasPermission('cases.view') && (
          <Link to="/search" className="group flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-4 py-3 mb-6 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/5">
            <MagnifyingGlassIcon className="w-5 h-5 text-emerald-400 flex-shrink-0" aria-hidden="true" />
            <span className="text-sm text-slate-600 dark:text-slate-400 flex-1">Search authorized cases, evidence and documents…</span>
            <span className="text-[11px] text-slate-500 group-hover:text-emerald-300 transition-colors font-medium">Forensic Search <ArrowRightIcon className="inline w-3.5 h-3.5" aria-hidden="true" /></span>
          </Link>
        )}

        {showSkeleton ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">{Array.from({ length: 6 }, (_, i) => <SectionSkeleton key={i} />)}</div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6"><SectionSkeleton /><SectionSkeleton /></div>
          </>
        ) : (
          <>
            <Reveal>
              <ForensicRoleManual casesItems={caseList} frItems={frList} />
            </Reveal>
            {/* Requires Attention */}
            <GlassCard title="Requires Attention" icon={ExclamationTriangleIcon} action={attentionItems.length > 0 ? <SectionLink to="/evidence">Review</SectionLink> : undefined} className={`mb-6 ${attentionItems.length > 0 ? '!border-amber-500/30' : ''}`}>
              {attentionItems.length === 0 ? (
                <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400 py-1"><CheckBadgeIcon className="w-5 h-5 text-emerald-400" aria-hidden="true" />No forensic actions require your attention.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {attentionItems.slice(0, 6).map((item) => (
                    <Link key={`${item.tone}-${item.label}`} to={item.to} className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 transition-colors border-${item.tone === 'red' ? 'red' : item.tone}-500/25 bg-${item.tone === 'red' ? 'red' : item.tone}-500/5 hover:bg-${item.tone === 'red' ? 'red' : item.tone}-500/10`}>
                      <span className={`p-1 rounded-md bg-${item.tone === 'red' ? 'red' : item.tone}-500/15 text-${item.tone === 'red' ? 'red' : item.tone}-400 flex-shrink-0`}><item.icon className="w-4 h-4" aria-hidden="true" /></span>
                      <span className="text-xs text-slate-800 dark:text-slate-200 leading-tight">{item.label}{item.time && <span className="block text-[10px] text-slate-500 mt-0.5">{timeAgo(item.time)}</span>}</span>
                    </Link>
                  ))}
                </div>
              )}
            </GlassCard>

            {/* Metrics */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
              <StatTile label="Assigned Evidence" value={totalEvidence} icon={CubeIcon} tone="emerald" subtext={`${caseList.length} case(s) in scope`} />
              <StatTile label="Awaiting Examination" value={awaitingExaminationCount} icon={ClockIcon} tone="blue" subtext={`${inCustodyCount} in custody`} />
              <StatTile label="Under Examination" value={underExaminationCount} icon={BeakerIcon} tone="amber" subtext="Forensic examination active" />
              <StatTile label="Sealed Evidence" value={sealedCount} icon={LockClosedIcon} tone="orange" subtext="Secured evidence items" />
              <StatTile label="Integrity Issues" value={integrityIssues} icon={ShieldExclamationIcon} tone={integrityIssues > 0 ? 'red' : 'emerald'} subtext={`${integrityChecked} integrity verified`} />
              <StatTile label="Reports Requiring Action" value={docsNeedingReview.length} icon={DocumentTextIcon} tone={docsNeedingReview.length > 0 ? 'violet' : 'slate'} subtext={`${docList.length} authorized document(s)`} />
            </div>

            {/* Forensic Examination Queue + Active Examinations */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-2">
                <GlassCard title="Forensic Examination Queue" icon={BeakerIcon} action={<SectionLink to="/evidence">Open Evidence</SectionLink>}>
                  {evidenceError && !evidence ? (
                    <SectionError message={evidenceError} onRetry={loadEvidence} />
                  ) : evidenceItems.length === 0 ? (
                    <EmptyState message="No evidence is currently accessible for forensic examination." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                          <th className="py-2 pr-3 font-medium">Evidence</th><th className="py-2 pr-3 font-medium">Case</th><th className="py-2 pr-3 font-medium">Type</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium">Integrity</th><th className="py-2 pr-3 font-medium">Updated</th><th className="py-2 font-medium text-right">Action</th>
                        </tr></thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {evidenceItems.slice(0, 10).map((ev) => (
                            <tr key={ev._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[200px]"><span className="block truncate" title={`${ev.evidenceNumber} · ${ev.title}`}><span className="text-emerald-300 font-medium">{ev.evidenceNumber}</span><span className="text-slate-600 dark:text-slate-400"> · {cut(ev.title, 28)}</span></span></td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">{ev.caseId?.caseNumber || '—'}</td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">{label(ev.evidenceType)}</td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={ev.status} /></td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><IntegrityBadge status={ev.integrityStatus} /></td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(ev.updatedAt)}</td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                <div className="flex items-center justify-end gap-2">
                                  <RowLink to="/evidence">View</RowLink>
                                  {ev.access?.canExamine && ev.status !== 'UNDER_EXAMINATION' && (
                                    <button onClick={() => setExamModal({ type: 'start', evId: ev._id, title: ev.evidenceNumber })} className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"><BeakerIcon className="w-3 h-3" aria-hidden="true" />Examine</button>
                                  )}
                                  {ev.access?.canExamine === false && ev.status === 'UNDER_EXAMINATION' && ev.currentCustodian?._id === user?.id && (
                                    <button onClick={() => setExamModal({ type: 'complete', evId: ev._id, title: ev.evidenceNumber })} className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"><CheckBadgeIcon className="w-3 h-3" aria-hidden="true" />Complete</button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-3 text-[11px] text-slate-500">Showing {Math.min(evidenceItems.length, 10)} of {totalEvidence} evidence item(s) authorized for your role. Actions are permission-gated.</p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="Active Examinations" icon={BeakerIcon} action={<SectionLink to="/evidence">Evidence</SectionLink>}>
                  {activeExaminations.length === 0 ? (
                    <EmptyState message="No evidence is currently under forensic examination." />
                  ) : (
                    <div className="space-y-2.5">
                      {activeExaminations.map((ev) => (
                        <div key={ev._id} className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs text-amber-200 font-medium truncate">{cut(ev.title, 36)}</p>
                              <p className="text-[11px] text-slate-500">{ev.evidenceNumber} · {ev.caseId?.caseNumber || '—'}</p>
                              {ev.examination?.purpose && <p className="text-[10px] text-slate-500 mt-0.5 italic">Purpose: {cut(ev.examination.purpose, 50)}</p>}
                            </div>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <StatusBadge status={ev.status} />
                              {ev.currentCustodian?._id === user?.id && (
                                <button onClick={() => setExamModal({ type: 'complete', evId: ev._id, title: ev.evidenceNumber })} className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors">Complete</button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* Evidence Integrity + Chain of Custody */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-1">
                <GlassCard title="Evidence Integrity" icon={ShieldCheckIcon} action={<SectionLink to="/evidence">Evidence</SectionLink>}>
                  <div className="space-y-2.5">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div><p className="text-xs font-medium text-slate-800 dark:text-slate-200">Integrity Status</p><p className="text-[11px] text-slate-500">Overall across authorized evidence</p></div>
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${integrityIssues > 0 ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>{integrityIssues > 0 ? 'ACTION REQUIRED' : 'ALL CLEAR'}</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div><p className="text-xs font-medium text-slate-800 dark:text-slate-200">Verified Intact</p><p className="text-[11px] text-slate-500">Hash match confirmed (backend verification)</p></div>
                      <span className="text-base font-bold text-emerald-300">{integrityChecked}</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div><p className="text-xs font-medium text-slate-800 dark:text-slate-200">Not Yet Checked</p><p className="text-[11px] text-slate-500">Awaiting verification</p></div>
                      <span className="text-base font-bold text-slate-800 dark:text-slate-200">{Math.max(0, totalEvidence - integrityChecked - integrityIssues)}</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 flex items-center justify-between gap-2">
                      <div><p className="text-xs font-medium text-slate-800 dark:text-slate-200">Integrity Issues</p><p className="text-[11px] text-slate-500">Hash mismatch or file missing</p></div>
                      <span className={`text-base font-bold ${integrityIssues > 0 ? 'text-red-300' : 'text-slate-800 dark:text-slate-200'}`}>{integrityIssues}</span>
                    </div>
                  </div>
                  {evError && !evSummary && <SectionError message={evError} onRetry={loadEvidenceDashboard} />}
                  <p className="mt-3 text-[11px] text-slate-500">Integrity verification uses the backend's authoritative SHA-256 hash comparison. No frontend hashing is performed.</p>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05} className="lg:col-span-2">
                <GlassCard title="Chain of Custody Monitor" icon={FingerPrintIcon} action={<SectionLink to="/evidence">View Chain</SectionLink>}>
                  {recentCustodyEvents.length === 0 ? (
                    <EmptyState message="No custody events are currently accessible for your authorized evidence." />
                  ) : (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                            <th className="py-2 pr-3 font-medium">Event</th><th className="py-2 pr-3 font-medium">Actor</th><th className="py-2 pr-3 font-medium">From</th><th className="py-2 pr-3 font-medium">To</th><th className="py-2 pr-3 font-medium">Timestamp</th><th className="py-2 font-medium">Chain Hash</th>
                          </tr></thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {recentCustodyEvents.map((ev) => (
                              <tr key={ev._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                                <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 whitespace-nowrap"><span className="text-[11px] font-medium text-emerald-300">{CUSTODY_LABELS[ev.eventType] || label(ev.eventType)}</span></td>
                                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[140px]"><span className="block truncate" title={ev.performedBy?.name || '—'}>{ev.performedBy?.name || '—'}</span></td>
                                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[120px]"><span className="block truncate" title={ev.fromCustodian?.name || '—'}>{ev.fromCustodian?.name || '—'}</span></td>
                                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[120px]"><span className="block truncate" title={ev.toCustodian?.name || '—'}>{ev.toCustodian?.name || '—'}</span></td>
                                <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(ev.timestamp)}</td>
                                <td className="py-2.5 text-[10px] text-slate-600 font-mono max-w-[140px]"><span className="block truncate" title={ev.eventHash}>{ev.eventHash ? ev.eventHash.slice(0, 16) + '…' : '—'}</span></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="mt-3 text-[11px] text-slate-500">Recent custody events from your authorized evidence. Chain hashes are SHA-256 and include previousEventHash linkage. Open any evidence item to view the full tamper-evident chain.</p>
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* Forensic Workflow + Case Context */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard title="Forensic Workflow" icon={ChartBarIcon} action={<SectionLink to="/workflow">Open Workflow</SectionLink>}>
                  {wfError && !wfStats ? (
                    <SectionError message={wfError} onRetry={loadWorkflowStats} />
                  ) : (
                    <>
                      {wfQueueError && !wfPending && <SectionError message={wfQueueError} onRetry={loadWorkflowPending} />}
                      {actionableCount > 0 && (
                        <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 mb-3">
                          <div><p className="text-sm text-slate-800 dark:text-slate-200 font-medium">Awaiting Your Action</p><p className="text-[11px] text-slate-500">Workflow instances actionable by FORENSIC_OFFICER</p></div>
                          <span className="text-lg font-bold text-amber-300">{actionableCount}</span>
                        </div>
                      )}
                      {wfActionable.length > 0 && (
                        <div className="space-y-2 mb-3">
                          {wfActionable.slice(0, 5).map((inst) => (
                            <div key={inst._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs text-emerald-300 font-medium">{inst.entity?.caseNumber || inst.caseId || '—'}</p>
                                  <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{inst.definitionName} · Step {inst.currentStepNumber}</p>
                                  <p className="text-[10px] text-slate-500">{inst.entity?.entityTitle || '—'}</p>
                                </div>
                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                  <StatusBadge status={inst.status} />
                                  <RowLink to="/workflow">Act</RowLink>
                                </div>
                              </div>
                              <p className="mt-1.5 text-[10px] text-slate-500">Available: {(inst.actionsAllowed || []).join(', ')}</p>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-2 mb-3">
                        {wfItems.map(({ key, label: wfLabel, count, color }) => (
                          <div key={key} className="rounded-lg bg-white/60 dark:bg-slate-900/40 px-2 py-2 text-center" title={`${wfLabel}: ${count}`}><p className="text-base font-bold" style={{ color }}>{count}</p><p className="text-[10px] text-slate-600 dark:text-slate-400 truncate">{wfLabel}</p></div>
                        ))}
                      </div>
                      <StatusStackedBar items={wfItems} total={wfTotal} labelId="Workflow status" />
                      <p className="mt-3 text-[11px] text-slate-500">Workflow statistics scoped to your authorized evidence and cases. Forensic review steps are assigned to the FORENSIC_OFFICER role.</p>
                    </>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="Case Context" icon={FolderOpenIcon} action={<SectionLink to="/cases">View All Cases</SectionLink>}>
                  {casesError && !cases ? (
                    <SectionError message={casesError} onRetry={loadCases} />
                  ) : caseList.length === 0 ? (
                    <EmptyState message="No cases are currently accessible within your authorization." />
                  ) : (
                    <div className="space-y-2">
                      {caseList.slice(0, 6).map((c) => (
                        <Link key={c._id} to={`/cases/${c._id}`} className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0"><p className="text-xs text-emerald-300 font-medium">{c.caseNumber}</p><p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{cut(c.title, 50)}</p></div>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <StatusBadge status={c.status} />
                              <SensitivityBadge level={c.sensitivity} />
                            </div>
                          </div>
                          <p className="mt-1 text-[10px] text-slate-500">{c.assignedOfficers?.length || 0} assigned · {c.priority || 'Medium'}</p>
                        </Link>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* Forensic Review Requests */}
            <div className="grid grid-cols-1 gap-5 mb-6">
              <Reveal>
                <GlassCard title="Forensic Review Requests" icon={BeakerIcon} action={<SectionLink to="/cases">Open Cases</SectionLink>}>
                  {frError && !frRequests ? (
                    <SectionError message={frError} onRetry={loadForensicRequests} />
                  ) : frList.length === 0 ? (
                    <EmptyState message="No forensic review requests are currently accessible within your case scope." />
                  ) : (
                    <>
                      {frActionable.length > 0 && (
                        <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 mb-3">
                          <div><p className="text-sm text-slate-800 dark:text-slate-200 font-medium">Awaiting Your Action</p><p className="text-[11px] text-slate-500">Requests you can accept, start or complete</p></div>
                          <span className="text-lg font-bold text-amber-300">{frActionable.length}</span>
                        </div>
                      )}
                      {frActionable.slice(0, 4).map((r) => (
                        <div key={r._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 mb-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs text-emerald-300 font-medium">{r.requestNumber} · {r.caseNumber || '—'}</p>
                              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{cut(r.reason, 70)}</p>
                            </div>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <StatusBadge status={r.status} />
                              {r.caseId ? <RowLink to={`/cases/${r.caseId}`}>Open Case</RowLink> : <RowLink to="/cases">Cases</RowLink>}
                            </div>
                          </div>
                        </div>
                      ))}
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                            <th className="py-2 pr-3 font-medium">Request</th><th className="py-2 pr-3 font-medium">Case</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium">Requested By</th><th className="py-2 pr-3 font-medium">Assigned To</th><th className="py-2 font-medium text-right">Action</th>
                          </tr></thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {frList.slice(0, 8).map((r) => (
                              <tr key={r._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                                <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">{r.requestNumber}</td>
                                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[120px]"><span className="block truncate">{r.caseNumber || '—'}</span></td>
                                <td className="py-2.5 pr-3 whitespace-nowrap">
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium" style={{ color: FR_STATUS_META[r.status]?.color, border: `1px solid ${FR_STATUS_META[r.status]?.color}33` }}>{FR_STATUS_META[r.status]?.label || r.status}</span>
                                </td>
                                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[140px]"><span className="block truncate">{r.requestedBy?.name || '—'}</span></td>
                                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 max-w-[140px]"><span className="block truncate">{r.assignedTo?.name || '—'}</span></td>
                                <td className="py-2.5 text-right whitespace-nowrap">
                                  {r.caseId ? <RowLink to={`/cases/${r.caseId}`}>Open Case</RowLink> : <RowLink to="/cases">Cases</RowLink>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="mt-3 text-[11px] text-slate-500">Forensic review is conditional and human-initiated — a request appears here only when an authorized investigator raised it for a case you can access. Completing a review never closes the case, and AI never triggers a request automatically.</p>
                    </>
                  )}
                </GlassCard>
              </Reveal>
            </div>

            {/* Forensic Documents + Sensitive Evidence */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
              <Reveal>
                <GlassCard title="Forensic Documents" icon={DocumentTextIcon} action={<SectionLink to="/documents">Open Documents</SectionLink>}>
                  {docsError && !docs ? (
                    <SectionError message={docsError} onRetry={loadDocs} />
                  ) : forensicDocs.length === 0 ? (
                    <EmptyState message="No forensic or evidence report documents are currently authorized for your role." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
                          <th className="py-2 pr-3 font-medium">Document</th><th className="py-2 pr-3 font-medium">Case</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium">Updated</th><th className="py-2 font-medium text-right">Action</th>
                        </tr></thead>
                        <tbody className="divide-y divide-slate-800/50">
                          {forensicDocs.slice(0, 6).map((d) => (
                            <tr key={d._id} className="hover:bg-slate-100 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 max-w-[180px]"><span className="block truncate" title={`${d.documentNumber} · ${d.title}`}><span className="text-emerald-300 font-medium">{label(d.documentType)}</span><span className="text-slate-600 dark:text-slate-400"> · {cut(d.title, 22)}</span></span></td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">{d.caseId?.caseNumber || '—'}</td>
                              <td className="py-2.5 pr-3 whitespace-nowrap"><StatusBadge status={d.status} /></td>
                              <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">{timeAgo(d.uploadedAt || d.updatedAt)}</td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                {d.caseId?._id ? <RowLink to={`/cases/${d.caseId._id}`}>Open Case</RowLink> : <RowLink to="/documents">Documents</RowLink>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-3 text-[11px] text-slate-500">{forensicDocs.length} evidence/forensic report document(s) are accessible within your case scope.</p>
                    </div>
                  )}
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05}>
                <GlassCard title="Sensitive Evidence" icon={LockClosedIcon} action={<SectionLink to="/cases">Open Cases</SectionLink>}>
                  <EmptyState message="FORENSIC_OFFICER clearance covers NORMAL records only. CONFIDENTIAL, SENSITIVE and HIGHLY_CLASSIFIED evidence is not accessible at your clearance level. Sensitive evidence is never displayed without appropriate clearance." />
                  <p className="mt-2 text-[11px] text-slate-500">Evidence sensitivity is enforced by both backend ACL and frontend display rules. The evidence dashboard summary above reflects only your authorized, clearance-scoped items.</p>
                </GlassCard>
              </Reveal>
            </div>

            {/* Investigation Intelligence + Recent Activity */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-1">
                <GlassCard title="Investigation Intelligence" icon={CpuChipIcon} action={hasPermission('documents.view') ? <SectionLink to="/search">Open Intelligence</SectionLink> : undefined}>
                  <div className={`mb-3 rounded-lg border p-3 flex items-center gap-3 ${aiOnline ? 'border-emerald-500/20 bg-emerald-500/5' : aiDegraded ? 'border-amber-500/30 bg-amber-500/10' : 'border-red-500/30 bg-red-500/10'}`}>
                    {aiOnline ? <CheckBadgeIcon className="w-5 h-5 text-emerald-400 flex-shrink-0" /> : <ExclamationTriangleIcon className="w-5 h-5 text-red-400 flex-shrink-0" />}
                    <div>
                      <p className={`text-sm font-semibold ${aiOnline ? 'text-emerald-300' : 'text-red-300'}`}>{aiOnline ? 'AI Service Online' : aiDegraded ? 'AI Service Degraded' : 'AI Service Unavailable'}</p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">{aiOnline ? 'Semantic search & advisory analysis ready' : aiDegraded ? 'Partial capability' : 'Intelligence services are offline'}</p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-3">Search authorized cases, evidence and documents using the existing authorization-first semantic search.</p>
                  <Link to="/search" className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 text-xs text-emerald-400 hover:border-emerald-500/40 hover:bg-emerald-500/5 transition-colors">Open Forensic Search</Link>
                  {hasPermission('documents.verify') && (
                    <Link to="/ai-analysis" className="mt-2 block rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 text-xs text-emerald-400 hover:border-emerald-500/40 hover:bg-emerald-500/5 transition-colors">Open AI Document Analysis</Link>
                  )}
                  <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">AI is advisory only — it never replaces forensic examination, proves authenticity, or makes final forensic conclusions.</p>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05} className="lg:col-span-2">
                <GlassCard title="Recent Forensic Activity" icon={ClockIcon} action={<SectionLink to="/evidence">All Evidence</SectionLink>}>
                  {recentActivity.length === 0 ? (
                    <EmptyState message="No recent activity within your authorized evidence and documents." />
                  ) : (
                    <ul className="space-y-2.5">
                      {recentActivity.map((a) => {
                        const meta = activityMeta[a.kind] || activityMeta.evidence;
                        return (
                          <li key={`${a.kind}-${a.text}-${a.time}`}>
                            <Link to={a.to} className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/5">
                              <span className={`p-1.5 rounded-md ${meta.ring} flex-shrink-0`}><meta.icon className="w-4 h-4" aria-hidden="true" /></span>
                              <span className="min-w-0 flex-1"><span className="block text-xs text-slate-800 dark:text-slate-200 font-medium truncate">{a.text}</span><span className="block text-[11px] text-slate-500 truncate">{a.sub}</span></span>
                              <span className="text-[11px] text-slate-500 whitespace-nowrap flex-shrink-0">{timeAgo(a.time)}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="mt-3 text-[11px] text-slate-500">Activity derived from your authorized evidence, documents and workflow progress — no global audit data is exposed.</p>
                </GlassCard>
              </Reveal>
            </div>

            {/* Quick Actions + System Health */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
              <Reveal className="lg:col-span-1">
                <GlassCard title="Quick Actions" icon={ArrowPathIcon}>
                  {qas.length === 0 ? (
                    <EmptyState message="No quick actions available for your role right now." />
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5">
                      {qas.map((a) => (
                        <Link key={a.label} to={a.to} className="flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/5">
                          <span className="p-1.5 rounded-md bg-emerald-500/10 text-emerald-400 flex-shrink-0"><a.icon className="w-4 h-4" aria-hidden="true" /></span>
                          <span className="min-w-0"><span className="block text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{a.label}</span><span className="block text-[10px] text-slate-500 truncate">{a.desc}</span></span>
                        </Link>
                      ))}
                    </div>
                  )}
                  <p className="mt-3 text-[11px] text-slate-500">FORENSIC_OFFICER has no user administration, permission management, or security-configuration controls. This view is evidence-focused.</p>
                </GlassCard>
              </Reveal>

              <Reveal delay={0.05} className="lg:col-span-2">
                <GlassCard title="System Health" icon={ArrowPathIcon}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y divide-slate-200 dark:divide-slate-800/60 sm:divide-y-0">
                    <HealthIndicator label="Backend API" state={health?.backend || 'UNKNOWN'} sub={health?.uptime ? `Uptime ${Math.floor(health.uptime)}s` : undefined} />
                    <HealthIndicator label="Database" state={health?.database || 'UNKNOWN'} sub="MongoDB · DETECTRA" />
                    <HealthIndicator label="AI Service" state={aiHealth ? (aiHealth.state === 'ONLINE' ? 'ONLINE' : aiHealth.state === 'DEGRADED' ? 'DEGRADED' : 'OFFLINE') : 'UNKNOWN'} sub={aiOnline ? 'Advisory intelligence ready' : aiDegraded ? 'Partial capability' : aiHealth?.state === 'OFFLINE' ? 'AI Service Unavailable' : undefined} />
                    <HealthIndicator label="Authentication" state={health?.authentication || 'UNKNOWN'} sub="Firebase Auth" />
                  </div>
                </GlassCard>
              </Reveal>
            </div>

            <p className="text-[11px] text-slate-600 text-center pb-2">DETECTRA · Forensic Evidence Command · Data shown is scoped to the records and permissions authorized for your role</p>
          </>
        )}
      </div>

      {examModal && (
        <ExamFormModal
          title={examModal.type === 'start' ? `Begin Examination — ${examModal.title}` : examModal.type === 'complete' ? `Complete Examination — ${examModal.title}` : examModal.type === 'verifyIntegrity' ? `Verify Integrity — ${examModal.title}` : `Verify Chain — ${examModal.title}`}
          onClose={() => setExamModal(null)}
          onSubmit={handleExamAction}
          fields={
            examModal.type === 'start' ? [
              { key: 'purpose', label: 'Examination Purpose', type: 'text', default: 'Forensic examination' },
              { key: 'notes', label: 'Initial Notes (optional)', type: 'textarea' },
            ] : examModal.type === 'complete' ? [
              { key: 'notes', label: 'Examination Notes', type: 'textarea' },
              { key: 'resultReference', label: 'Result Reference (optional)', type: 'text' },
            ] : []
          }
        />
      )}
    </Layout>
  );
}
