import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../../components/common/Layout';
import useAuth from '../../hooks/useAuth';
import auditService from '../../services/audit.service';
import securityService from '../../services/security.service';
import aiSearchService from '../../services/aiSearch.service';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import evidenceService from '../../services/evidence.service';
import workflowService from '../../services/workflow.service';
import { describeApiError } from '../../utils/requestErrors';
import Reveal from '../../components/common/Reveal';
import WorkflowChainBanner from '../../components/common/WorkflowChainBanner';
import AuditorRoleManual from '../../components/common/AuditorRoleManual';
import {
  ArrowPathIcon,
  ShieldCheckIcon,
  ShieldExclamationIcon,
  ClipboardDocumentListIcon,
  FingerPrintIcon,
  LockClosedIcon,
  ChartBarIcon,
  MagnifyingGlassIcon,
  ExclamationTriangleIcon,
  ClockIcon,
  FolderOpenIcon,
  DocumentTextIcon,
  CubeIcon,
  ArrowsRightLeftIcon,
  CheckCircleIcon,
  XCircleIcon,
  ScaleIcon,
  CalendarDaysIcon,
  EyeIcon,
  BellAlertIcon,
  DocumentMagnifyingGlassIcon,
  XMarkIcon,
  CpuChipIcon,
} from '@heroicons/react/24/outline';

const SEVERITY_META = {
  INFO: { label: 'Info', color: '#64748b', badge: 'border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300' },
  LOW: { label: 'Low', color: '#3b82f6', badge: 'border-blue-500/40 bg-blue-500/10 text-blue-300' },
  MEDIUM: { label: 'Medium', color: '#f59e0b', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  HIGH: { label: 'High', color: '#fb923c', badge: 'border-orange-500/40 bg-orange-500/10 text-orange-300' },
  CRITICAL: { label: 'Critical', color: '#ef4444', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
};

const SENSITIVITY_META = {
  NORMAL: { label: 'Normal', badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' },
  CONFIDENTIAL: { label: 'Confidential', badge: 'border-blue-500/40 bg-blue-500/10 text-blue-300' },
  SENSITIVE: { label: 'Sensitive', badge: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  HIGHLY_CLASSIFIED: { label: 'Highly Classified', badge: 'border-red-500/40 bg-red-500/10 text-red-300' },
};

const ACCESS_PANEL = {
  granted: [
    { perm: 'audit.view', label: 'Audit log & chain integrity', note: 'Read + verify' },
    { perm: 'cases.view', label: 'Case records', note: 'Clearance-scoped' },
    { perm: 'documents.view', label: 'Document records', note: 'Preview only' },
    { perm: 'evidence.view', label: 'Evidence records', note: 'Read + activity' },
    { perm: 'workflow.view', label: 'Workflow progress', note: 'View only' },
    { perm: 'security alert actions', label: 'Security alerts', note: 'Acknowledge / resolve' },
  ],
  denied: [
    { perm: 'documents.download', label: 'Document downloads', note: '403' },
    { perm: 'documents.integrity', label: 'Verify re-runs', note: '403' },
    { perm: 'evidence.transfer', label: 'Evidence operations', note: '403' },
    { perm: 'workflow.approve', label: 'Workflow actions', note: '403' },
    { perm: 'users.view', label: 'User administration', note: '403' },
    { perm: 'security config', label: 'Security configuration', note: '403' },
    { perm: 'breakglass', label: 'Break-glass control', note: '403' },
  ],
};

const EVENT_CATEGORY_COLORS = {
  AUTHENTICATION: '#34d399',
  AUTHORIZATION: '#f43f5e',
  CASE_MANAGEMENT: '#818cf8',
  DOCUMENT_MANAGEMENT: '#38bdf8',
  EVIDENCE_MANAGEMENT: '#fbbf24',
  WORKFLOW_MANAGEMENT: '#c084fc',
  AI_SERVICES: '#22d3ee',
  USER_MANAGEMENT: '#a78bfa',
  SECURITY: '#fb7185',
  SYSTEM: '#64748b',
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
function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function label(v) { return v ? v.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : '—'; }
function shortId(v) { return v ? String(v).slice(-8) : '—'; }

const SECRET_KEYS = /password|passwd|pwd|secret|token|apikey|api_key|authorization|cookie|credential|cred|jwt|refresh|otp|pincode|pin|otpcode|private|seed|salt|hash|key\b/i;

function sanitizeDetails(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null;
  const safe = {};
  Object.keys(details).forEach((k) => {
    if (SECRET_KEYS.test(k)) {
      safe[k] = '[REDACTED]';
      return;
    }
    let v = details[k];
    if (typeof v === 'string' && v.length > 90) v = cut(v, 90);
    if (typeof v === 'object' && !(v instanceof Date)) v = JSON.stringify(v);
    safe[k] = v;
  });
  return Object.keys(safe).length ? safe : null;
}

function SeverityBadge({ level }) {
  const meta = SEVERITY_META[level] || { label: level, badge: 'border-slate-300 dark:border-slate-700/60 bg-slate-100 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300' };
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>{meta.label}</span>;
}

function SensitivityBadge({ level }) {
  const meta = SENSITIVITY_META[level] || { label: label(level), badge: 'border-slate-300 dark:border-slate-600/40 bg-slate-700/30 text-slate-700 dark:text-slate-300' };
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>{meta.label}</span>;
}

function GlassCard({ title, icon: Icon, children, action, className = '', tone = 'amber', id }) {
  const accent = tone === 'red' ? 'text-red-400' : 'text-amber-400';
  return (
    <section id={id} className={`detectra-glass-card rounded-xl p-5 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {Icon && <Icon className={`w-4.5 h-4.5 ${accent}`} />}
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
    indigo: { iconBg: 'bg-indigo-500/10 text-indigo-400', border: 'border-indigo-500/20' },
    blue: { iconBg: 'bg-blue-500/10 text-blue-400', border: 'border-blue-500/20' },
    emerald: { iconBg: 'bg-emerald-500/10 text-emerald-400', border: 'border-emerald-500/20' },
    red: { iconBg: 'bg-red-500/10 text-red-400', border: 'border-red-500/20' },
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

function SectionLink({ to, children }) {
  return <Link to={to} className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:border-amber-500/40 hover:text-amber-300 transition-colors">{children} <MagnifyingGlassIcon className="w-3 h-3" /></Link>;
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

function IntegrityBanner({ result, loading, error, onRetry }) {
  if (loading) {
    return <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-4"><div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-2/3 animate-pulse" /></div>;
  }
  if (error) {
    return (
      <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <ExclamationTriangleIcon className="w-5 h-5 text-amber-400" aria-hidden="true" />
            <p className="text-sm font-semibold text-amber-200">Verification Unavailable</p>
          </div>
          {onRetry && <button onClick={onRetry} className="text-xs text-amber-300 border border-amber-500/30 rounded px-2 py-1">Retry</button>}
        </div>
        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-2">{describeApiError(error)}</p>
      </div>
    );
  }
  if (!result) return null;
  const valid = result.valid === true;
  return (
    <div className={`rounded-lg border p-4 ${valid ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-red-500/50 bg-red-500/5'}`}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          {valid ? (
            <CheckCircleIcon className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          ) : (
            <XCircleIcon className="w-5 h-5 text-red-400" aria-hidden="true" />
          )}
          <p className={`text-sm font-semibold ${valid ? 'text-emerald-200' : 'text-red-200'}`}>
            {valid ? 'Integrity Valid' : 'Integrity Compromised'}
          </p>
        </div>
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${valid ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-red-500/40 bg-red-500/10 text-red-300'}`}>
          {valid ? 'VALID' : 'COMPROMISED'}
        </span>
      </div>
      <p className="text-xs text-slate-700 dark:text-slate-300 mt-2 font-mono">{result.reason || 'No detail provided'}</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
          <p className="text-[10px] text-slate-500">Events checked</p>
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{result.checked ?? '—'}</p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
          <p className="text-[10px] text-slate-500">Fully verified</p>
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{result.fullyVerified ? 'Yes' : 'No'}</p>
        </div>
        {result.firstBrokenEvent && (
          <>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
              <p className="text-[10px] text-slate-500">Broken at sequence</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">#{result.firstBrokenEvent.sequence}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
              <p className="text-[10px] text-slate-500">Broken event action</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{label(result.firstBrokenEvent.action)}</p>
            </div>
          </>
        )}
      </div>
      {!valid && (
        <p className="text-[11px] text-red-300/80 mt-3 border-t border-red-500/20 pt-2">
          This is the authoritative result returned by the backend tamper-evident chain verification. The historical chain
          is <span className="font-semibold">not</span> altered or repaired by this dashboard — it is reported exactly as
          verified. Only the backend can issue corrective writes.
        </p>
      )}
    </div>
  );
}

function AlertStatusBadge({ status }) {
  const map = {
    OPEN: 'border-red-500/40 bg-red-500/10 text-red-300',
    ACKNOWLEDGED: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    INVESTIGATING: 'border-blue-500/40 bg-blue-500/10 text-blue-300',
    RESOLVED: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    FALSE_POSITIVE: 'border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  };
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${map[status] || 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'}`}>{status === 'FALSE_POSITIVE' ? 'False Positive' : label(status)}</span>;
}

export default function AuditorDashboard() {
  const { user } = useAuth();
  const [now, setNow] = useState(new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);

  const [health, setHealth] = useState(null);
  const [aiHealth, setAiHealth] = useState(null);
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState(null);
  const [integrity, setIntegrity] = useState(null);
  const [integrityLoading, setIntegrityLoading] = useState(true);
  const [integrityError, setIntegrityError] = useState(null);
  const [alerts, setAlerts] = useState(null);
  const [alertsError, setAlertsError] = useState(null);
  const [openAlertsCount, setOpenAlertsCount] = useState(null);

  const [events, setEvents] = useState(null);
  const [eventsError, setEventsError] = useState(null);
  const [eventFilters, setEventFilters] = useState({ page: 1, limit: 15 });
  const [detailEvent, setDetailEvent] = useState(null);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditSearching, setAuditSearching] = useState(false);
  const [intelQuery, setIntelQuery] = useState('');
  const [intelResults, setIntelResults] = useState(null);
  const [intelError, setIntelError] = useState(null);
  const [intelSearching, setIntelSearching] = useState(false);

  const [casesList, setCasesList] = useState([]);
  const [docsList, setDocsList] = useState([]);
  const [evidenceList, setEvidenceList] = useState([]);
  const [wfList, setWfList] = useState([]);
  const [trailTab, setTrailTab] = useState('case');
  const [trailResource, setTrailResource] = useState(null);
  const [trailData, setTrailData] = useState([]);
  const [trailLoading, setTrailLoading] = useState(false);
  const [trailError, setTrailError] = useState(null);

  const [legalHoldState, setLegalHoldState] = useState(null);
  const [breakGlassEvents, setBreakGlassEvents] = useState(null);
  const [legalHoldEvents, setLegalHoldEvents] = useState(null);
  const [auxError, setAuxError] = useState(null);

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

  const loadStats = useCallback(async () => {
    try { const r = await auditService.getStats(); setStats(r.data.data || null); setStatsError(null); }
    catch (e) { setStatsError(e); setStats(null); }
  }, []);

  const loadIntegrity = useCallback(async () => {
    setIntegrityLoading(true);
    setIntegrityError(null);
    try {
      const r = await auditService.getIntegrity();
      setIntegrity(r.data.data || null);
    } catch (e) {
      setIntegrity(null);
      setIntegrityError(e);
    } finally {
      setIntegrityLoading(false);
    }
  }, []);

  const loadAlerts = useCallback(async (status) => {
    try {
      const params = { limit: 25 };
      if (status) params.status = status;
      const r = await securityService.getAlerts(params);
      setAlerts(r.data.data || null);
      setAlertsError(null);
    } catch (e) {
      setAlerts(null);
      setAlertsError(e);
    }
  }, []);

  const loadOpenAlertCount = useCallback(async () => {
    try {
      const r = await securityService.getAlerts({ status: 'OPEN', limit: 1 });
      const pg = r.data.data?.pagination;
      if (pg) setOpenAlertsCount(pg.total);
    } catch { setOpenAlertsCount(null); }
  }, []);

  const loadEvents = useCallback(async () => {
    try {
      const r = await auditService.getLogs(eventFilters);
      setEvents(r.data.data || null);
      setEventsError(null);
    } catch (e) {
      setEvents(null);
      setEventsError(e);
    }
  }, [eventFilters]);

  const loadAux = useCallback(async () => {
    setAuxError(null);
    try {
      const [bg, lh] = await Promise.all([
        auditService.getLogs({ search: 'BREAK_GLASS', limit: 50 }),
        auditService.getLogs({ search: 'LEGAL_HOLD', limit: 50 }),
      ]);
      const bgAll = bg.data?.data?.logs || [];
      const lhAll = lh.data?.data?.logs || [];
      setBreakGlassEvents(bgAll.filter((e) => /^BREAK_GLASS/.test(e.action || '')));
      setLegalHoldEvents(lhAll.filter((e) => /^LEGAL_HOLD/.test(e.action || '')));
    } catch (e) {
      setAuxError(e);
    }
  }, []);

  const loadCases = useCallback(async () => {
    try { const r = await caseService.getAll({ limit: 100, sortBy: '-updatedAt' }); setCasesList(r.data.data?.cases || []); }
    catch (e) { setCasesList([]); }
  }, []);

  const loadDocs = useCallback(async () => {
    try { const r = await documentService.getAll({ limit: 50 }); setDocsList(r.data.data?.documents || []); }
    catch (e) { setDocsList([]); }
  }, []);

  const loadEvidence = useCallback(async () => {
    try { const r = await evidenceService.getAll({ limit: 50 }); setEvidenceList(r.data.data?.evidence || []); }
    catch (e) { setEvidenceList([]); }
  }, []);

  const loadWorkflows = useCallback(async () => {
    try { const r = await workflowService.listInstances({ limit: 50 }); setWfList(r.data.data?.instances || []); }
    catch (e) { setWfList([]); }
  }, []);

  const loadLegalHold = useCallback(async () => {
    try {
      const r = await caseService.getAll({ limit: 100 });
      const list = r.data.data?.cases || [];
      const active = list.filter((c) => c.legalHold === true);
      setLegalHoldState({ active, activeCount: active.length, scanned: list.length, unavailable: false });
    } catch (e) {
      setLegalHoldState({ active: [], activeCount: 0, scanned: 0, unavailable: true });
    }
  }, []);

  const loadData = useCallback(() => {
    setRefreshing(true);
    Promise.all([
      loadStats(), loadIntegrity(), loadEvents(), loadAlerts(), loadOpenAlertCount(),
      loadHealth(), loadAiHealth(), loadAux(), loadCases(), loadDocs(), loadEvidence(),
      loadWorkflows(), loadLegalHold(),
    ]).finally(() => {
      setShowSkeleton(false);
      setRefreshing(false);
    });
  }, [loadStats, loadIntegrity, loadEvents, loadAlerts, loadOpenAlertCount, loadHealth, loadAiHealth, loadAux, loadCases, loadDocs, loadEvidence, loadWorkflows, loadLegalHold]);

  useEffect(() => { loadData(); }, [loadData]);

  const eventsParamKey = JSON.stringify(eventFilters);
  useEffect(() => { if (!showSkeleton) loadEvents(); }, [eventsParamKey, showSkeleton, loadEvents]);

  const setEventFilter = useCallback((patch) => {
    setEventFilters((prev) => ({ ...prev, ...patch, page: patch.page || (patch.action || patch.severity || patch.result || patch.eventCategory ? 1 : prev.page) }));
  }, []);

  const auditSearchNow = useCallback(async (e) => {
    if (e) e.preventDefault();
    const q = (auditSearch || '').trim();
    if (!q) { setEventFilters((prev) => ({ ...prev, search: undefined, page: 1 })); return; }
    setAuditSearching(true);
    try { await auditService.getLogs({ search: q, limit: 1 }); } catch { /* surfaced by table */ } finally { setAuditSearching(false); }
    setEventFilters((prev) => ({ ...prev, search: q, page: 1 }));
  }, [auditSearch]);

  const intelSearch = useCallback(async (e) => {
    if (e) e.preventDefault();
    const q = (intelQuery || '').trim();
    if (!q) { setIntelResults([]); return; }
    setIntelSearching(true);
    setIntelError(null);
    try {
      const res = await aiSearchService.search(q, { page: 1, limit: 6 });
      setIntelResults(res.data?.results || []);
    } catch (err) {
      setIntelError(err);
      setIntelResults([]);
    } finally {
      setIntelSearching(false);
    }
  }, [intelQuery]);

  const runTrail = useCallback(async (resource) => {
    if (!resource) { setTrailData([]); return; }
    setTrailLoading(true);
    setTrailError(null);
    let req;
    if (trailTab === 'case') req = caseService.getTimeline(resource._id);
    else if (trailTab === 'document') req = documentService.getActivity(resource._id);
    else if (trailTab === 'evidence') req = evidenceService.getActivity(resource._id);
    else if (trailTab === 'workflow') req = workflowService.getHistory(resource._id);
    try {
      const r = await req;
      setTrailData(Array.isArray(r.data?.data) ? r.data.data : []);
    } catch (e) {
      setTrailError(e);
      setTrailData([]);
    } finally {
      setTrailLoading(false);
    }
  }, [trailTab]);

  const switchTrailTab = useCallback((tab) => {
    setTrailTab(tab);
    const list = tab === 'case' ? casesList : tab === 'document' ? docsList : tab === 'evidence' ? evidenceList : wfList;
    const first = list[0] || null;
    setTrailResource(first);
    runTrail(first);
  }, [casesList, docsList, evidenceList, wfList, runTrail]);

  const openAlertAction = useCallback(async (id, type) => {
    try {
      if (type === 'acknowledge') {
        await securityService.acknowledgeAlert(id);
      } else {
        const resolution = window.prompt('Resolution note for this security alert:');
        if (resolution === null) return;
        await securityService.resolveAlert(id, resolution || 'Resolved by auditor');
      }
      await Promise.all([loadAlerts(), loadOpenAlertCount()]);
    } catch (e) {
      window.alert(`Action failed: ${describeApiError(e)}`);
    }
  }, [loadAlerts, loadOpenAlertCount]);

  const pagination = events?.pagination || { total: 0, pages: 0, page: 1 };
  const bySeverity = stats?.bySeverity || {};
  const severityItems = Object.keys(SEVERITY_META).map((k) => ({ key: k, count: bySeverity[k] || 0, color: SEVERITY_META[k].color }));

  const attentionItems = useMemo(() => {
    const items = [];
    if (integrity && integrity.valid === false) {
      items.push({ label: `Audit chain integrity check FAILED — ${integrity.reason || 'chain broken'}`, tone: 'red', icon: XCircleIcon, target: 'integrity' });
    }
    if (openAlertsCount && openAlertsCount > 0) {
      items.push({ label: `${openAlertsCount} open security alert(s) requiring review`, tone: 'amber', icon: BellAlertIcon, target: 'security' });
    }
    if (stats && stats.failedLogins > 0) {
      items.push({ label: `${stats.failedLogins} failed login(s) in the monitoring window`, tone: 'amber', icon: ShieldExclamationIcon, target: 'security' });
    }
    if (stats && stats.unauthorizedAttempts > 0) {
      items.push({ label: `${stats.unauthorizedAttempts} unauthorized / denied attempt(s) in the monitoring window`, tone: 'amber', icon: LockClosedIcon, target: 'explorer' });
    }
    if (breakGlassEvents && breakGlassEvents.length > 0) {
      items.push({ label: `${breakGlassEvents.length} break-glass event(s) recorded in the audit chain`, tone: 'blue', icon: ExclamationTriangleIcon, target: 'explorer' });
    }
    if (legalHoldEvents && legalHoldEvents.length > 0) {
      items.push({ label: `${legalHoldEvents.length} legal-hold freez/unfreeze event(s) recorded`, tone: 'blue', icon: ScaleIcon, target: 'legalhold' });
    }
    return items;
  }, [integrity, openAlertsCount, stats, breakGlassEvents, legalHoldEvents]);

  const recentActivity = useMemo(() => {
    if (!events) return [];
    return (events.logs || [])
      .filter((e) => e.action !== 'LOGIN_FAILED' || true)
      .slice(0, 12);
  }, [events]);

  let totalAudit = '—';
  if (events && events.pagination) totalAudit = events.pagination.total;
  else if (stats) totalAudit = stats.total;

  const trailListFor = trailTab === 'case' ? casesList : trailTab === 'document' ? docsList : trailTab === 'evidence' ? evidenceList : wfList;
  const caseRef = (x) => {
    if (!x) return '—';
    if (typeof x === 'object') return x.caseNumber || x.title || x._id || '—';
    return x;
  };

  const QUICK_ACTIONS = [
    { label: 'Audit Logs', desc: 'Tamper-evident event chain', icon: ClipboardDocumentListIcon, to: '/audit' },
    { label: 'Integrity Check', desc: 'Verify chain validity', icon: FingerPrintIcon, to: '/audit' },
    { label: 'Security Activity', desc: 'Alerts & denials', icon: ShieldExclamationIcon, to: '/security' },
    { label: 'Search Audit Records', desc: 'Server-side audit search', icon: MagnifyingGlassIcon, to: '/audit' },
    { label: 'Compliance Review', desc: 'Open audit explorer', icon: DocumentMagnifyingGlassIcon, to: '/audit' },
  ];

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
                  <ShieldCheckIcon className="w-7 h-7 text-amber-400" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50 flex items-center gap-3">
                    Audit Command
                    <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">AUDITOR</span>
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">Compliance, Integrity &amp; Security Monitoring</p>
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
              chain={['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'COURT_USER', 'CLOSED', 'ARCHIVED']}
              title="Chain under audit"
              note="AUDITOR is read-only oversight — you monitor every step of the chain, verify audit integrity and review alerts, but never approve or mutate anything."
            />
          </header>
        </Reveal>

        <AuditorRoleManual stats={stats} integrity={integrity} alerts={alerts} openAlertsCount={openAlertsCount} />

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
                <ShieldCheckIcon className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                Clearance SENSITIVE
              </span>
            </div>
          </section>
        </Reveal>

        <Reveal delay={120}>
          <GlassCard
            title="Requires Attention"
            icon={ExclamationTriangleIcon}
            className={`mb-6 ${attentionItems.length > 0 ? '!border-red-500/40' : ''}`}
          >
            {attentionItems.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Nothing requires audit attention. Audit chain integrity is valid, no unresolved security alerts, and no
                compliance-relevant activity has been flagged within the monitoring window.
              </p>
            ) : (
              <ul className="space-y-2">
                {attentionItems.map((item, i) => (
                  <li key={i}>
                    <button
                      onClick={() => {
                        if (item.target === 'integrity') document.getElementById('audit-integrity')?.scrollIntoView({ behavior: 'smooth' });
                        else if (item.target === 'security') document.getElementById('security-activity')?.scrollIntoView({ behavior: 'smooth' });
                        else if (item.target === 'explorer') document.getElementById('audit-explorer')?.scrollIntoView({ behavior: 'smooth' });
                        else if (item.target === 'legalhold') document.getElementById('legal-hold')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300 hover:text-amber-300 transition-colors w-full text-left"
                    >
                      <item.icon className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                      <span className="ml-auto text-[10px] text-slate-500 shrink-0">now</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
          <StatTile label="Total Audit Events" value={totalAudit} icon={ClipboardDocumentListIcon} tone="indigo" subtext="Across the full chain" />
          <StatTile label="Events (24h window)" value={stats ? stats.total : '—'} icon={CalendarDaysIcon} tone="blue" subtext="Monitoring window" />
          <StatTile label="Failed / Denied Actions" value={stats ? stats.unauthorizedAttempts : '—'} icon={XCircleIcon} tone="red" subtext="Authorization & auth failures" />
          <StatTile label="Failed Logins" value={stats ? stats.failedLogins : '—'} icon={LockClosedIcon} tone="amber" subtext="Last 24h" />
          <StatTile label="High / Critical Events" value={stats ? stats.highCritical : '—'} icon={ShieldExclamationIcon} tone={stats && stats.highCritical > 0 ? 'red' : 'emerald'} subtext="Severity HIGH+ in window" />
          <StatTile
            label="Integrity Status"
            value={integrity ? (integrity.valid ? 'Valid' : 'Compromised') : integrityError ? 'Unavailable' : '…'}
            icon={FingerPrintIcon}
            tone={integrity ? (integrity.valid ? 'emerald' : 'red') : 'slate'}
            subtext={integrity ? `Chain verified → event #${integrity.checked || 0}` : '—'}
          />
        </div>

        <Reveal delay={160} id="audit-integrity">
          <GlassCard title="Audit Integrity" icon={FingerPrintIcon} className="mb-8 !border-amber-500/30" tone="red">
            <IntegrityBanner result={integrity} loading={integrityLoading} error={integrityError} onRetry={loadIntegrity} />
            <div className="flex items-start gap-3 mt-4 border-t border-slate-200 dark:border-slate-800 pt-3">
              <LockClosedIcon className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
              <p className="text-[11px] text-slate-500">
                Integrity is computed server-side over the stored <span className="font-mono">previousEventHash</span> →{' '}
                <span className="font-mono">eventHash</span> linkage from the genesis record. The backend is the sole
                authority; this dashboard never fabricates or smooths the verification result, and a compromised chain is
                shown exactly as reported.
              </p>
            </div>
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-8">
          <Reveal delay={200} className="lg:col-span-2">
            <GlassCard title="Security Metrics (24h)" icon={ChartBarIcon}>
              {statsError ? (
                <SectionError message={statsError} onRetry={loadStats} />
              ) : !stats ? (
                <EmptyState message="Security statistics unavailable from the backend." />
              ) : (
                <>
                  <StatusStackedBar items={severityItems} total={stats.total} labelId="Severity" />
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3">
                    {severityItems.map((s) => (
                      <div key={s.key} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2 py-2 text-center">
                        <p className="text-base font-bold text-slate-900 dark:text-slate-100">{s.count}</p>
                        <p className="text-[10px] text-slate-500">{s.key}</p>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100">{stats.unauthorizedAttempts}</p>
                      <p className="text-[10px] text-slate-500">Failed / denied actions</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-2.5 py-2">
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100">{stats.failedLogins}</p>
                      <p className="text-[10px] text-slate-500">Failed logins</p>
                    </div>
                  </div>
                  {breakGlassEvents && breakGlassEvents.length > 0 && (
                    <div className="rounded-lg border border-red-500/30 bg-red-500/5 px-2.5 py-2 mt-3">
                      <p className="text-xs text-red-200 font-semibold">{breakGlassEvents.length} break-glass event(s) in chain</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {breakGlassEvents.slice(0, 6).map((e) => label(e.action)).join(' · ')}
                      </p>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500 mt-3">
                    Break-glass records appear here solely as audit/security events. The AUDITOR role holds no break-glass
                    control — the associated endpoints require SUPER_ADMIN and return 403 for this role.
                  </p>
                </>
              )}
            </GlassCard>
          </Reveal>

          <Reveal delay={260} className="lg:col-span-3" id="security-activity">
            <GlassCard title="Security Activity" icon={ShieldExclamationIcon} action={alertsError ? undefined : <SectionLink to="/security">Security Module</SectionLink>}>
              {alertsError ? (
                <SectionError message={alertsError} onRetry={loadAlerts} />
              ) : !alerts ? (
                <EmptyState message="Security alerts unavailable from the backend." />
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 mb-3">
                    <button onClick={() => loadAlerts()} className="rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[10px] text-slate-700 dark:text-slate-300 hover:border-amber-500/40">All</button>
                    <button onClick={() => loadAlerts('OPEN')} className="rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[10px] text-red-300 hover:border-red-500/40">Open</button>
                    <button onClick={() => loadAlerts('ACKNOWLEDGED')} className="rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[10px] text-amber-300 hover:border-amber-500/40">Acknowledged</button>
                    <button onClick={() => loadAlerts('RESOLVED')} className="rounded-full border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-1 text-[10px] text-emerald-300 hover:border-emerald-500/40">Resolved</button>
                    {openAlertsCount !== null && (
                      <span className="ml-auto rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 text-[10px] font-semibold text-red-300">
                        {openAlertsCount} open
                      </span>
                    )}
                  </div>
                  {alerts.alerts && alerts.alerts.length === 0 ? (
                    <EmptyState message="No security alerts match the selected filter." />
                  ) : (
                    <div className="space-y-2">
                      {(alerts.alerts || []).map((a) => (
                        <div key={a._id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <SeverityBadge level={a.severity} />
                              <AlertStatusBadge status={a.status} />
                              <span className="font-mono text-[10px] text-amber-300/80 truncate">{a.type}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {a.status !== 'RESOLVED' && a.status !== 'FALSE_POSITIVE' && (
                                <>
                                  <button
                                    onClick={() => openAlertAction(a._id, 'acknowledge')}
                                    disabled={a.status === 'ACKNOWLEDGED'}
                                    className="text-[10px] font-semibold rounded border border-amber-500/30 px-2 py-1 text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
                                  >
                                    Acknowledge
                                  </button>
                                  <button
                                    onClick={() => openAlertAction(a._id, 'resolve')}
                                    className="text-[10px] font-semibold rounded border border-emerald-500/30 px-2 py-1 text-emerald-300 hover:bg-emerald-500/10"
                                  >
                                    Resolve
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-1.5">{cut(a.reason || 'Security alert', 90)}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            {a.actorId?.name || a.actorEmail || 'system account'} · {timeAgo(a.createdAt)}
                            {a.acknowledgedBy && ` · ack ${timeAgo(a.acknowledgedAt)}`}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  {alerts.pagination && (
                    <p className="text-[10px] text-slate-500 mt-3">
                      {alerts.pagination.total} alert(s) recorded by the security system. Acknowledge / resolve actions are
                      granted to the AUDITOR role by the backend (POST /security/alerts/:id/acknowledge|resolve) and are
                      themselves written into the audit chain.
                    </p>
                  )}
                </>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <Reveal delay={300} id="audit-explorer">
          <GlassCard title="Audit Event Explorer" icon={ClipboardDocumentListIcon} className="mb-8" action={<Link to="/audit" className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:border-amber-500/40 transition-colors">Full Audit Log <MagnifyingGlassIcon className="w-3 h-3" /></Link>}>
            <form onSubmit={auditSearchNow} className="flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-2 mb-3 focus-within:border-amber-500/40">
              <MagnifyingGlassIcon className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search audit chain (action, reason, resource, request ID)…"
                className="flex-1 bg-transparent text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-600 outline-none"
                aria-label="Search audit records"
              />
              <button type="submit" disabled={auditSearching} className="text-[10px] font-semibold text-amber-300 disabled:opacity-50">Search</button>
              {eventFilters.search && (
                <button type="button" onClick={() => setEventFilter({ search: undefined })} className="text-[10px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300" aria-label="Clear audit search">Clear</button>
              )}
            </form>

            <div className="flex flex-wrap items-center gap-2 mb-3">
              <select
                value={eventFilters.severity || ''}
                onChange={(e) => setEventFilter({ severity: e.target.value || undefined })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500/40"
                aria-label="Severity filter"
              >
                <option value="">All severities</option>
                {Object.keys(SEVERITY_META).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select
                value={eventFilters.result || ''}
                onChange={(e) => setEventFilter({ result: e.target.value || undefined })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500/40"
                aria-label="Result filter"
              >
                <option value="">All results</option>
                <option value="SUCCESS">Success</option>
                <option value="FAILURE">Failure</option>
              </select>
              <select
                value={eventFilters.eventCategory || ''}
                onChange={(e) => setEventFilter({ eventCategory: e.target.value || undefined })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500/40"
                aria-label="Category filter"
              >
                <option value="">All categories</option>
                {Object.keys(EVENT_CATEGORY_COLORS).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input
                type="text"
                value={eventFilters.actorRole || ''}
                onChange={(e) => setEventFilter({ actorRole: e.target.value || undefined })}
                placeholder="Actor role (e.g. SUPER_ADMIN)"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500/40 w-40"
                aria-label="Actor role filter"
              />
              <input
                type="date"
                value={eventFilters.dateFrom || ''}
                onChange={(e) => setEventFilter({ dateFrom: e.target.value || undefined })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500/40"
                aria-label="From date"
              />
              <input
                type="date"
                value={eventFilters.dateTo || ''}
                onChange={(e) => setEventFilter({ dateTo: e.target.value || undefined })}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500/40"
                aria-label="To date"
              />
              <span className="ml-auto text-[11px] text-slate-500">Page {pagination.page || 1} of {Math.max(1, pagination.pages || 1)} · {pagination.total || 0} event(s)</span>
            </div>

            {eventsError ? (
              <SectionError message={eventsError} onRetry={loadEvents} />
            ) : !events || !events.logs || events.logs.length === 0 ? (
              <EmptyState message="No audit events match these filters. The full chain is available via /audit with server-side filtering — nothing is loaded wholesale into the browser." />
            ) : (
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full min-w-[840px] text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="pb-2 pr-3">Time</th>
                      <th className="pb-2 pr-3">Actor</th>
                      <th className="pb-2 pr-3">Role</th>
                      <th className="pb-2 pr-3">Event</th>
                      <th className="pb-2 pr-3">Resource</th>
                      <th className="pb-2 pr-3">Result</th>
                      <th className="pb-2 pr-3">Severity</th>
                      <th className="pb-2 pr-3">Request ID</th>
                      <th className="pb-2">Chain</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.logs.map((e) => (
                      <tr key={e._id || e.sequence} className="border-b border-slate-200 dark:border-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                        <td className="py-2.5 pr-3 text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">{timeAgo(e.timestamp)}</td>
                        <td className="py-2.5 pr-3">
                          <p className="text-slate-800 dark:text-slate-200">{e.performedBy?.name || 'system'}</p>
                          <p className="text-[10px] text-slate-500">{e.performedBy?.email || '—'}</p>
                        </td>
                        <td className="py-2.5 pr-3"><span className="font-mono text-[10px]">{e.actorRole || e.performedBy?.role || '—'}</span></td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-slate-800 dark:text-slate-200">{label(e.action)}</p>
                          <p className="text-[10px] text-slate-500">{e.eventCategory || '—'}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-mono text-[10px] text-amber-300/80">{e.resourceType || '—'}</p>
                          <p className="text-[10px] text-slate-500 font-mono">{cut(String(e.resourceId || e.targetId || ''), 16)}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${e.result === 'FAILURE' ? 'bg-red-500/10 text-red-300' : 'bg-emerald-500/10 text-emerald-300'}`}>{e.result || '—'}</span>
                        </td>
                        <td className="py-2.5 pr-3"><SeverityBadge level={e.severity} /></td>
                        <td className="py-2.5 pr-3 font-mono text-[10px] text-slate-500">{shortId(e.requestId)}</td>
                        <td className="py-2.5">
                          <button
                            onClick={() => setDetailEvent(e)}
                            className="text-[10px] font-semibold rounded border border-amber-500/30 px-2 py-1 text-amber-300 hover:bg-amber-500/10"
                          >
                            Detail
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-between mt-3 flex-wrap gap-2">
              <p className="text-[10px] text-slate-500">
                Hash linkage: each event stores its <span className="font-mono">previousEventHash</span> and{' '}
                <span className="font-mono">eventHash</span>. Integrity over the whole chain is verified by the backend
                (see Audit Integrity above) — never client-side.
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEventFilter({ page: Math.max(1, pagination.page - 1) })}
                  disabled={pagination.page <= 1}
                  className="text-[10px] font-semibold rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-slate-700 dark:text-slate-300 hover:border-amber-500/40 disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  onClick={() => setEventFilter({ page: pagination.page + 1 })}
                  disabled={pagination.page >= pagination.pages}
                  className="text-[10px] font-semibold rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-slate-700 dark:text-slate-300 hover:border-amber-500/40 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={340}>
            <GlassCard title="Recent Audit Activity" icon={ClockIcon} action={<Link to="/audit" className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:border-amber-500/40 transition-colors">Full Log <MagnifyingGlassIcon className="w-3 h-3" /></Link>}>
              {recentActivity.length === 0 ? (
                <EmptyState message="No recent audit activity available." />
              ) : (
                <ul className="space-y-2.5">
                  {recentActivity.map((e) => (
                    <li key={e._id || e.sequence}>
                      <button
                        onClick={() => setDetailEvent(e)}
                        className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 hover:text-amber-300 transition-colors w-full text-left"
                      >
                        <span
                          className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: EVENT_CATEGORY_COLORS[e.eventCategory] || '#64748b' }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{label(e.action)}</span>
                          <span className="text-[10px] text-slate-500">
                            {e.performedBy?.name || 'system'} · {e.eventCategory || '—'} · {e.result || '—'} · seq #{e.sequence}
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0">{timeAgo(e.timestamp)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </GlassCard>
          </Reveal>

          <div className="space-y-6">
            <Reveal delay={400} id="legal-hold">
              <GlassCard title="Legal Hold" icon={ScaleIcon} tone="indigo">
                {legalHoldState?.unavailable ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Legal-hold state is currently <span className="font-semibold text-amber-300">unavailable</span> — the
                    case API did not respond. No modifications are attempted from this dashboard.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
                        <p className="text-base font-bold text-emerald-300">{legalHoldState?.activeCount ?? '—'}</p>
                        <p className="text-[10px] text-slate-500">Active legal hold (case-level)</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                        <p className="text-base font-bold text-slate-900 dark:text-slate-100">{legalHoldState ? Math.max(0, (legalHoldState.scanned || 0) - (legalHoldState.activeCount || 0)) : '—'}</p>
                        <p className="text-[10px] text-slate-500">No active legal hold</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                        <p className="text-base font-bold text-slate-900 dark:text-slate-100">{legalHoldState?.scanned ?? '—'}</p>
                        <p className="text-[10px] text-slate-500">Cases scanned (clearance-scoped)</p>
                      </div>
                    </div>
                    {legalHoldState?.active && legalHoldState.active.length > 0 ? (
                      <ul className="space-y-1.5">
                        {legalHoldState.active.slice(0, 6).map((c) => (
                          <li key={c._id} className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
                            <span className="font-mono text-[11px] text-red-300">{c.caseNumber}</span>
                            <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">{cut(c.legalHoldReason || 'Court / legal hold', 36)}</span>
                            {c.legalHoldPlacedAt && <span className="text-[10px] text-slate-500 shrink-0">{timeAgo(c.legalHoldPlacedAt)}</span>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        No cases in this role's clearance currently carry an active legal-hold freeze.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
                      <ScaleIcon className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />
                      <p className="text-[11px] text-slate-500">
                        Placing / removing legal holds requires SUPER_ADMIN (403 for AUDITOR — verified). Holding is read-only
                        here; it is surfaced through audit events ({legalHoldEvents ? legalHoldEvents.length : 0} recorded
                        freez/unfreeze event(s) in the chain).
                      </p>
                    </div>
                  </>
                )}
              </GlassCard>
            </Reveal>

            <Reveal delay={460}>
              <GlassCard title="Break-Glass Oversight" icon={ExclamationTriangleIcon}>
                {auxError ? (
                  <SectionError message={auxError} onRetry={loadAux} />
                ) : !breakGlassEvents ? (
                  <EmptyState message="Break-glass chain query pending." />
                ) : breakGlassEvents.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">No break-glass activity is recorded in the audit chain.</p>
                ) : (
                  <>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mb-2">
                      {breakGlassEvents.length} break-glass event(s) are visible in the tamper-evident chain and are
                      treated as security events for audit review:
                    </p>
                    <ul className="space-y-1.5">
                      {breakGlassEvents.map((e) => (
                        <li key={e._id || e.sequence} className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
                          <span className="font-medium text-red-200">{label(e.action)}</span>
                          <span className="text-[10px] text-slate-600 dark:text-slate-400">by {(e.performedBy && e.performedBy.name) || e.actorRole || 'system'}</span>
                          <span className="text-[10px] text-slate-500 shrink-0">{timeAgo(e.timestamp)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-slate-500 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
                      View-only. Emergency access requires SUPER_ADMIN break-glass endpoints (request / decide / revoke),
                      which return 403 for the AUDITOR role — the dashboard only surfaces the resulting chain records.
                    </p>
                  </>
                )}
              </GlassCard>
            </Reveal>
          </div>
        </div>

        <Reveal delay={500}>
          <GlassCard title="Resource Audit Trails" icon={ArrowsRightLeftIcon} className="mb-8">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              {[
                { key: 'case', label: 'Case', icon: FolderOpenIcon },
                { key: 'document', label: 'Document', icon: DocumentTextIcon },
                { key: 'evidence', label: 'Evidence', icon: CubeIcon },
                { key: 'workflow', label: 'Workflow', icon: ArrowsRightLeftIcon },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => switchTrailTab(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-colors ${trailTab === t.key ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 hover:border-amber-500/30'}`}
                >
                  <t.icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {t.label} Trail
                </button>
              ))}
              <select
                value={trailResource?._id || ''}
                onChange={(e) => {
                  const found = trailListFor.find((r) => r._id === e.target.value) || null;
                  setTrailResource(found);
                  runTrail(found);
                }}
                className="ml-auto rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500/40 max-w-[240px]"
                aria-label="Select record for audit trail"
              >
                <option value="">Select a {trailTab}…</option>
                {trailListFor.map((r) => (
                  <option key={r._id} value={r._id}>
                    {caseRef(r.caseId) || r.caseNumber || r.documentNumber || r.evidenceNumber || r.definitionName || cut(r.title, 40)}
                  </option>
                ))}
              </select>
            </div>

            {trailError ? (
              <SectionError message={trailError} onRetry={() => runTrail(trailResource)} />
            ) : trailLoading ? (
              <div className="space-y-2">
                {[...Array(4)].map((_, i) => <div key={i} className="h-8 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />)}
              </div>
            ) : !trailResource ? (
              <EmptyState message="Select a record above to inspect its recorded history. Only records this role is authorized to read are listed." />
            ) : trailData.length === 0 ? (
              <EmptyState message={`No ${trailTab} history events are recorded for this record yet.`} />
            ) : (
              <ol className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {trailData.map((ev, i) => (
                  <li key={ev._id || i} className="flex items-start gap-3 text-xs">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-400/70 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="text-slate-800 dark:text-slate-200 font-medium">{label(ev.type || ev.action || ev.eventType)}</span>
                      <span className="block text-[10px] text-slate-500">
                        {cut(ev.description || ev.details || '', 100)} · by {ev.performedBy?.name || ev.actorRole || 'system'}
                      </span>
                    </span>
                    <span className="text-[10px] text-slate-500 shrink-0">{timeAgo(ev.timestamp || ev.createdAt || ev.recordedAt)}</span>
                  </li>
                ))}
              </ol>
            )}
            <p className="text-[11px] text-slate-500 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
              Trails use verified read-only endpoints — case timeline, document activity, evidence activity and workflow
              instance history — all authorization-checked by the backend for this role. No modification endpoints are used.
            </p>
          </GlassCard>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={540}>
            <GlassCard title="Search Audit Records" icon={MagnifyingGlassIcon}>
              <form
                onSubmit={auditSearchNow}
                className="flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-2 focus-within:border-amber-500/40"
              >
                <MagnifyingGlassIcon className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search action / reason / resource / request ID…"
                  className="flex-1 bg-transparent text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-600 outline-none"
                  aria-label="Search audit records"
                />
                <button type="submit" disabled={auditSearching} className="text-[10px] font-semibold text-amber-300 disabled:opacity-50">Search</button>
              </form>
              <p className="text-[11px] text-slate-500 mt-3">
                Server-side, case-insensitive match across action, reason, resource type and request ID — never a wholesale
                log download. Results appear in the Audit Event Explorer above; combined with the explorer's severity,
                result, category, role and date filters.
              </p>
            </GlassCard>
          </Reveal>

          <Reveal delay={600}>
            <GlassCard title="Audit Intelligence" icon={ShieldCheckIcon}>
              <form
                onSubmit={intelSearch}
                className="flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-3 py-2 focus-within:border-amber-500/40"
              >
                <EyeIcon className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <input
                  type="text"
                  value={intelQuery}
                  onChange={(e) => setIntelQuery(e.target.value)}
                  placeholder="Ask over authorized records (advisory)…"
                  className="flex-1 bg-transparent text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-600 outline-none"
                  aria-label="Ask DETECTRA intelligence"
                />
                <button type="submit" disabled={intelSearching} className="text-[10px] font-semibold text-amber-300 disabled:opacity-50">Ask</button>
              </form>
              <div className="flex items-center gap-2 mt-3">
                <CpuChipIcon className={`w-4 h-4 ${aiOnline ? 'text-emerald-400' : aiDegraded ? 'text-amber-400' : 'text-red-400'}`} aria-hidden="true" />
                <p className="text-xs text-slate-700 dark:text-slate-300">AI/RAG assistant — advisory only</p>
              </div>
              {intelError ? (
                <p className="text-[11px] text-red-400 mt-2">{describeApiError(intelError)}</p>
              ) : intelResults ? (
                intelResults.length === 0 ? (
                  <p className="text-[11px] text-slate-500 italic mt-2">No authorized matches returned.</p>
                ) : (
                  <ul className="space-y-2 mt-2 max-h-52 overflow-y-auto pr-1">
                    {intelResults.map((r, i) => {
                      const typeColor = EVENT_CATEGORY_COLORS[r.sourceType] ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300' : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300';
                      return (
                        <li key={i} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${typeColor}`}>
                              {r.sourceType === 'EVIDENCE' ? 'Evidence' : r.sourceType === 'DOCUMENT' ? 'Document' : r.sourceType === 'CASE' ? 'Case' : r.sourceType}
                            </span>
                            <span className="flex items-center gap-2">
                              {r.sensitivity && <SensitivityBadge level={r.sensitivity} />}
                              <span className="text-[10px] text-slate-500">score {r.score}</span>
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 mt-1.5">{cut(r.title, 70)}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5">{cut(String(r.snippet || '').replace(/\n/g, ' '), 130)}</p>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : (
                <p className={`text-[11px] mt-2 ${aiOnline ? 'text-emerald-300/80' : 'text-red-300/80'}`}>
                  {aiOnline
                    ? 'AI service online. Advisory answers are bounded by this role\u2019s ACL and clearance — HIGHLY_CLASSIFIED records are never returned.'
                    : 'AI service is currently unavailable — advisory analysis remains offline until the service restores. No fabricated results are shown.'}
                </p>
              )}
            </GlassCard>
          </Reveal>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <Reveal delay={640}>
            <GlassCard title="Sensitivity & Data Isolation" icon={LockClosedIcon} className="!border-amber-500/30">
              <p className="text-xs text-slate-700 dark:text-slate-300 mb-3">
                This role carries <span className="text-amber-300 font-medium">SENSITIVE</span> clearance (NORMAL,
                CONFIDENTIAL, SENSITIVE). HIGHLY_CLASSIFIED records are excluded by backend authorization, on every
                surface — case lists, documents, evidence, search, AI/RAG context and audit-linked content — and never
                reflected in dashboard counts.
              </p>
              <div className="grid grid-cols-2 gap-2 mb-4">
                {Object.keys(SENSITIVITY_META).map((level) => (
                  <div key={level} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                    <div className="flex items-center justify-between">
                      <SensitivityBadge level={level} />
                      <span className={`text-[10px] font-semibold ${level !== 'HIGHLY_CLASSIFIED' ? 'text-emerald-300' : 'text-red-300'}`}>
                        {level !== 'HIGHLY_CLASSIFIED' ? 'Cleared' : 'Blocked'}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      {level === 'HIGHLY_CLASSIFIED'
                        ? 'excluded (403 on direct access)'
                        : `${casesList.filter((c) => c.sensitivity === level).length} case(s) in scope`}
                    </p>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 mb-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100">{casesList.length}</p>
                  <p className="text-[10px] text-slate-500">Cases in scope</p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100">{evidenceList.length}</p>
                  <p className="text-[10px] text-slate-500">Evidence records in scope</p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Audit events expose accountability metadata (actor, action, resource identifiers, timestamps) across the
                whole chain to SUPER_ADMIN and AUDITOR — that is the designed audit channel. They never expose record
                contents: direct content access to out-of-scope records returns an explicit 403.
              </p>
            </GlassCard>
          </Reveal>

          <Reveal delay={700}>
            <GlassCard title="Backend Authorization Scope" icon={ShieldCheckIcon}>
              <p className="text-xs text-slate-600 dark:text-slate-400 mb-3">
                Access is enforced authoritatively by the backend. The dashboard renders only what role-based ACL,
                clearance and the tamper-evident audit channel allow.
              </p>
              <div className="space-y-2">
                {ACCESS_PANEL.granted.map((a) => <AccessChip key={a.perm} label={`${a.label} (${a.perm})`} note={a.note} granted />)}
                {ACCESS_PANEL.denied.map((a) => <AccessChip key={a.perm} label={`${a.label} (${a.perm})`} note={a.note} granted={false} />)}
              </div>
              <div className="flex items-center gap-2 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
                <FingerPrintIcon className="w-4 h-4 text-amber-400" aria-hidden="true" />
                <p className="text-[11px] text-slate-500">Denied modules return 403 at the API — verified by direct probes, never bypassed by the UI.</p>
              </div>
            </GlassCard>
          </Reveal>
        </div>

        <Reveal delay={760}>
          <GlassCard title="Quick Actions" icon={ArrowPathIcon}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {QUICK_ACTIONS.map((a) => (
                <Link key={a.label} to={a.to} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3.5 hover:border-amber-500/40 transition-colors">
                  <a.icon className="w-5 h-5 text-amber-400 mb-2" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{a.label}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{a.desc}</p>
                </Link>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-3 border-t border-slate-200 dark:border-slate-800 pt-3">
              User management, role management, case editing, evidence operations, workflow approvals, safety response and
              SUPER_ADMIN configuration are intentionally absent — none are granted to the AUDITOR role.
            </p>
          </GlassCard>
        </Reveal>
      </div>

      {detailEvent && (
        <EventDetailModal event={detailEvent} onClose={() => setDetailEvent(null)} integrityValid={integrity?.valid} />
      )}
    </Layout>
  );
}

function AccessChip({ label, note, granted }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 px-3 py-2">
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${granted ? 'bg-emerald-400' : 'bg-red-400'}`} aria-hidden="true" />
      <span className="text-[11px] text-slate-700 dark:text-slate-300">{label}</span>
      <span className="text-[10px] text-slate-500 ml-1">{note}</span>
      <span className={`ml-auto text-[10px] font-semibold shrink-0 ${granted ? 'text-emerald-300' : 'text-red-300'}`}>{granted ? 'Granted' : 'Denied'}</span>
    </div>
  );
}

function MetaRow({ label: l, value, mono }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-200 dark:border-slate-800/60">
      <span className="text-[11px] text-slate-500 shrink-0">{l}</span>
      <span className={`text-[11px] text-slate-800 dark:text-slate-200 text-right break-all min-w-0 ${mono ? 'font-mono' : ''}`}>{value}</span>
    </div>
  );
}

function EventDetailModal({ event, onClose, integrityValid }) {
  const safeDetails = sanitizeDetails(event.details);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label="Audit event detail"
      onClick={onClose}
    >
      <div className="detectra-glass-card rounded-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ClipboardDocumentListIcon className="w-5 h-5 text-amber-400" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label(event.action)}</h3>
            <SeverityBadge level={event.severity} />
          </div>
          <button onClick={onClose} className="text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200" aria-label="Close event detail">
            <XMarkIcon className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3 mb-3">
          <MetaRow label="Event ID" value={String(event._id)} mono />
          <MetaRow label="Sequence" value={`#${event.sequence}`} mono />
          <MetaRow label="Timestamp" value={fmtDateTime(event.timestamp)} />
          <MetaRow label="Actor" value={event.performedBy?.name || 'system'} />
          <MetaRow label="Actor email" value={event.performedBy?.email || '—'} mono />
          <MetaRow label="Actor role" value={event.actorRole || event.performedBy?.role || '—'} mono />
          <MetaRow label="Event type" value={event.eventType || event.action} />
          <MetaRow label="Category" value={event.eventCategory || '—'} />
          <MetaRow label="Result" value={event.result || '—'} />
          <MetaRow label="Reason" value={cut(event.reason, 160) || '—'} />
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3 mb-3">
          <MetaRow label="Resource type" value={event.resourceType || event.targetType || '—'} />
          <MetaRow label="Resource ID" value={event.resourceId || event.targetId || '—'} mono />
          <MetaRow label="Case ID" value={event.caseId || '—'} mono />
          <MetaRow label="Document ID" value={event.documentId || '—'} mono />
          <MetaRow label="Evidence ID" value={event.evidenceId || '—'} mono />
          <MetaRow label="Workflow ID" value={event.workflowId || '—'} mono />
          <MetaRow label="Request ID" value={event.requestId || '—'} mono />
          <MetaRow label="IP address" value={event.ipAddress || '—'} mono />
          <MetaRow label="User agent" value={cut(event.userAgent, 60) || '—'} />
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3 mb-3">
          <MetaRow label="Previous event hash" value={cut(event.previousEventHash, 40)} mono />
          <MetaRow label="Event hash" value={cut(event.eventHash, 40)} mono />
          <MetaRow label="Chain status" value={integrityValid ? 'Global chain: valid (this event within verified span)' : `Global chain: compromised — see Audit Integrity (#${event.sequence})`} />
        </div>
        {safeDetails && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3">
            <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Event metadata (sanitized)</p>
            {Object.entries(safeDetails).map(([k, v]) => (
              <MetaRow key={k} label={k} value={typeof v === 'string' ? cut(v, 110) : JSON.stringify(v)} mono />
            ))}
            <p className="text-[10px] text-slate-500 mt-2">
              Secret-bearing fields (passwords, tokens, credentials) are redacted by the dashboard before display; raw
              values are never rendered.
            </p>
          </div>
        )}
        <div className="flex items-center justify-end mt-4">
          <button onClick={onClose} className="text-xs font-semibold rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-slate-700 dark:text-slate-300 hover:border-amber-500/40">Close</button>
        </div>
      </div>
    </div>
  );
}