import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import Modal from '../common/Modal';
import WorkflowInstancePanel from './WorkflowInstancePanel';
import workflowService from '../../services/workflow.service';
import {
  workflowStatusLabel,
  workflowStatusColor,
  workflowEntityTypeLabel,
  workflowActionLabel,
} from '../../utils/workflowOptions';
import { formatDateTime, personName } from '../../utils/caseOptions';
import { describeApiError } from '../../utils/requestErrors';
import useAuth from '../../hooks/useAuth';
import userService from '../../services/user.service';

const START_ROLES = ['SUPER_ADMIN', 'INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'FORENSIC_OFFICER'];
const ENTITY_TYPES = ['CASE', 'DOCUMENT', 'EVIDENCE'];

const btnPrimary =
  'px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg disabled:opacity-50 shadow-sm shadow-indigo-500/30 transition-colors';
const btnSecondary =
  'px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-50 transition-colors';
const inputClass =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder-slate-400 dark:placeholder-slate-500';

function StatusPill({ label, color }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${color}`}>
      {label}
    </span>
  );
}

export default function WorkflowBoard() {
  const { user } = useAuth();
  const canStart = START_ROLES.includes(user?.role);
  const [tab, setTab] = useState(canStart ? 'startable' : 'queue');
  const [instances, setInstances] = useState([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);

  const [startEntityTypeFilter, setStartEntityTypeFilter] = useState('ALL');
  const [startables, setStartables] = useState([]);
  const [startableTotal, setStartableTotal] = useState(0);
  const [startableLoading, setStartableLoading] = useState(false);
  const [startingId, setStartingId] = useState(null);

  const [startOpen, setStartOpen] = useState(false);
  const [startEntityType, setStartEntityType] = useState('CASE');
  const [startEntityId, setStartEntityId] = useState('');
  const [startPickList, setStartPickList] = useState([]);
  const [startBusy, setStartBusy] = useState(false);

  const [delegateOpen, setDelegateOpen] = useState(false);
  const [delegations, setDelegations] = useState([]);
  const [users, setUsers] = useState([]);
  const [delEntityType, setDelEntityType] = useState('');
  const [delEntityId, setDelEntityId] = useState('');
  const [delActions, setDelActions] = useState('');
  const [delExpires, setDelExpires] = useState('');
  const [delReason, setDelReason] = useState('');
  const [delTo, setDelTo] = useState('');
  const [delBusy, setDelBusy] = useState(false);

  const loadInstances = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const resp = tab === 'queue'
        ? await workflowService.listPending({ page, limit: 10 })
        : await workflowService.listInstances({ page, limit: 10 });
      const data = resp.data.data;
      setInstances(data?.instances || []);
      setTotal(data?.total || 0);
      setPagination(data?.pagination || null);
    } catch (error) {
      const detail = describeApiError(error, 'Failed to load workflows');
      setLoadError(detail);
      toast.error(detail);
      setInstances([]);
    } finally {
      setLoading(false);
    }
  }, [tab, page]);

  const loadStartables = useCallback(async () => {
    setStartableLoading(true);
    setLoadError(null);
    try {
      const params = { page, limit: 10 };
      if (startEntityTypeFilter !== 'ALL') params.entityType = startEntityTypeFilter;
      const resp = await workflowService.listStartable(params);
      const data = resp.data.data;
      setStartables(data?.entities || []);
      setStartableTotal(data?.total || 0);
      setTotal(data?.total || 0);
      setPagination(data?.pagination || null);
    } catch (error) {
      const detail = describeApiError(error, 'Failed to load startable entities');
      setLoadError(detail);
      toast.error(detail);
      setStartables([]);
    } finally {
      setStartableLoading(false);
    }
  }, [page, startEntityTypeFilter]);

  const loadStartPickList = useCallback(async () => {
    try {
      const resp = await workflowService.listStartable({ entityType: startEntityType, limit: 100 });
      setStartPickList(resp.data.data?.entities || []);
    } catch {
      setStartPickList([]);
    }
  }, [startEntityType]);

  const loadStats = useCallback(async () => {
    try {
      const resp = await workflowService.getStats();
      setStats(resp.data.data || null);
    } catch {
      setStats(null);
    }
  }, []);

  useEffect(() => {
    if (tab === 'startable') {
      loadStartables();
    } else {
      loadInstances();
    }
  }, [tab, loadInstances, loadStartables]);

  useEffect(() => {
    loadStats();
    const timer = setInterval(loadStats, 60000);
    return () => clearInterval(timer);
  }, [loadStats]);

  useEffect(() => {
    if (startOpen) {
      setStartEntityId('');
      loadStartPickList();
    }
  }, [startOpen, startEntityType, loadStartPickList]);

  const loadDelegations = useCallback(async () => {
    try {
      const resp = await workflowService.listDelegations();
      setDelegations(resp.data.data || []);
    } catch {
      setDelegations([]);
    }
  }, []);

  useEffect(() => {
    if (delegateOpen) {
      loadDelegations();
      if (user?.role === 'SUPER_ADMIN') {
        userService
          .getAll({ limit: 100 })
          .then((r) => setUsers(r.data.data?.users || []))
          .catch(() => setUsers([]));
      }
    }
  }, [delegateOpen, user?.role, loadDelegations]);

  const submitStart = async () => {
    if (!startEntityId.trim()) {
      toast.error('Select an entity to start a workflow for.');
      return;
    }
    setStartBusy(true);
    try {
      await workflowService.startWorkflow(startEntityType, startEntityId.trim());
      toast.success('Workflow started');
      setStartOpen(false);
      setStartEntityId('');
      setPage(1);
      setTab('all');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to start workflow');
    } finally {
      setStartBusy(false);
    }
  };

  const startFromList = async (entityType, entityId) => {
    setStartingId(entityId);
    try {
      const resp = await workflowService.startWorkflow(entityType, entityId);
      toast.success(`Workflow started — ${resp.data?.data?.workflowId || 'see All Instances'}`);
      setPage(1);
      setTab('all');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to start workflow');
    } finally {
      setStartingId(null);
    }
  };

  const submitDelegate = async () => {
    if (!delTo.trim()) {
      toast.error('Choose a delegate user.');
      return;
    }
    setDelBusy(true);
    try {
      const body = {
        toUser: delTo.trim(),
        entityType: delEntityType || undefined,
        entityId: delEntityId || undefined,
        actions: delActions.split(',').map((a) => a.trim()).filter(Boolean).length ? delActions.split(',').map((a) => a.trim()).filter(Boolean) : undefined,
        expiresAt: delExpires || undefined,
        reason: delReason.trim() || undefined,
      };
      await workflowService.delegateWorkflow(body);
      toast.success('Delegation created');
      setDelegateOpen(false);
      setDelTo('');
      setDelEntityType('');
      setDelEntityId('');
      setDelActions('');
      setDelExpires('');
      setDelReason('');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to create delegation');
    } finally {
      setDelBusy(false);
    }
  };

  const revoke = async (id) => {
    try {
      await workflowService.revokeDelegation(id);
      toast.success('Delegation revoked');
      await loadDelegations();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to revoke delegation');
    }
  };

  const counts = stats?.statusCounts || {};
  const statTotal = stats?.total || total;
  const queueTotal = stats?.queueTotal != null ? stats.queueTotal : total;

  const tabs = [
    { key: 'queue', label: 'My Approval Queue' },
    { key: 'all', label: 'All Instances' },
    ...(canStart ? [{ key: 'startable', label: 'Start New Workflows' }] : []),
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="detectra-glass-card rounded-xl px-4 py-3">
          <p className="text-xs text-slate-600 dark:text-slate-400 tracking-wide">Active Workflows</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{statTotal}</p>
        </div>
        <div className="detectra-glass-card rounded-xl px-4 py-3">
          <p className="text-xs text-amber-300/90 tracking-wide">Waiting Approval</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{counts.WAITING_APPROVAL ?? 0}</p>
        </div>
        <div className="detectra-glass-card rounded-xl px-4 py-3">
          <p className="text-xs text-orange-300/90 tracking-wide">Sent Back / Corrections</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {(counts.SENT_BACK ?? 0) + (counts.CORRECTION_REQUIRED ?? 0)}
          </p>
        </div>
        <div className="detectra-glass-card rounded-xl px-4 py-3">
          <p className="text-xs text-emerald-300/90 tracking-wide">Approved</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{counts.APPROVED ?? 0}</p>
        </div>
        <div className="detectra-glass-card rounded-xl px-4 py-3">
          <p className="text-xs text-sky-300/90 tracking-wide">My Queue</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{queueTotal}</p>
        </div>
      </div>

      <div className="detectra-glass-card rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 p-1">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => { setTab(t.key); setPage(1); }}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                  tab === t.key
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            {canStart && <button className={btnPrimary} onClick={() => setStartOpen(true)}>Start Workflow</button>}
            <button className={btnSecondary} onClick={() => setDelegateOpen(true)}>Delegations</button>
          </div>
        </div>

        {tab === 'startable' && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800/80">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Filter entity type:</span>
              <div className="flex gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 p-0.5">
                {['ALL', ...ENTITY_TYPES].map((t) => (
                  <button
                    key={t}
                    onClick={() => { setStartEntityTypeFilter(t); setPage(1); }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                      startEntityTypeFilter === t
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <span className="text-xs text-slate-500">{startableTotal} eligible entities</span>
          </div>
        )}

        {loadError && (
          <div className="mx-5 mt-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3" role="alert">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm text-red-300">
                <span className="font-semibold">Failed to load workflows — </span>
                {loadError}
              </p>
              <button className={btnSecondary} onClick={loadInstances}>
                Retry
              </button>
            </div>
          </div>
        )}

        {tab === 'startable' && !loadError && (startableLoading ? (
          <div className="flex justify-center py-12">
            <LoadingSpinner message="Loading startable entities..." />
          </div>
        ) : startables.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500">
            {startEntityTypeFilter === 'ALL'
              ? 'No cases, documents or evidence are available to start workflows on right now.'
              : `No ${startEntityTypeFilter}s available to start workflows on right now.`}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800/80 text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  <th className="px-5 py-3">Entity</th>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Sensitivity</th>
                  <th className="px-4 py-3 pr-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {startables.map((ent) => (
                  <tr key={`${ent.entityType}-${ent.entityId}`} className="hover:bg-slate-100 dark:bg-slate-800/50 transition-colors">
                    <td className="px-5 py-3">
                      <span className="block text-slate-900 dark:text-slate-100 font-medium">{workflowEntityTypeLabel(ent.entityType)}</span>
                      <span className="block text-slate-600 dark:text-slate-400 truncate max-w-[260px]">{ent.entityTitle}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      <span className="block text-xs text-slate-500">{ent.caseNumber}</span>
                      <span className="block truncate max-w-[200px]">{ent.caseTitle}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{ent.type || '-'}</td>
                    <td className="px-4 py-3">
                      <StatusPill label={workflowStatusLabel(ent.status)} color={workflowStatusColor(ent.status)} />
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{ent.sensitivity || '-'}</td>
                    <td className="px-4 py-3 pr-5">
                      <button
                        className={btnPrimary}
                        disabled={startingId === ent.entityId}
                        onClick={() => startFromList(ent.entityType, ent.entityId)}
                      >
                        {startingId === ent.entityId ? 'Starting...' : 'Start Workflow'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {tab !== 'startable' && (loading ? (
          <div className="flex justify-center py-12">
            <LoadingSpinner message="Loading workflows..." />
          </div>
        ) : instances.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500">
            {tab === 'queue'
              ? 'No actions require your attention.'
              : 'No active workflows. Use the "Start New Workflows" tab to begin one from a case, document, or evidence item.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800/80 text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  <th className="px-5 py-3">Status</th>
                  <th className="px-4 py-3">Definition</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-4 py-3">Step</th>
                  <th className="px-4 py-3">Created By</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 pr-5">Your Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {instances.map((inst) => (
                  <tr
                    key={inst._id}
                    className="hover:bg-slate-100 dark:bg-slate-800/50 cursor-pointer transition-colors"
                    onClick={() => setSelected(inst)}
                  >
                    <td className="px-5 py-3">
                      <StatusPill label={workflowStatusLabel(inst.status)} color={workflowStatusColor(inst.status)} />
                    </td>
                    <td className="px-4 py-3 text-slate-900 dark:text-slate-100 font-medium">{inst.definitionKey}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      <span className="block">{workflowEntityTypeLabel(inst.entityType)}</span>
                      <span className="block text-xs text-slate-500 truncate max-w-[220px]">
                        {inst.entity?.entityTitle || inst.entityId}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      <span className="block text-xs text-slate-500">{inst.entity?.caseNumber || inst.caseId}</span>
                      <span className="block text-slate-600 dark:text-slate-400 truncate max-w-[200px]">
                        {inst.entity?.caseTitle || ''}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {inst.currentStepNumber ? `Step ${inst.currentStepNumber} of ${inst.steps.length}` : '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{personName(inst.createdBy)}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{formatDateTime(inst.updatedAt)}</td>
                    <td className="px-4 py-3 pr-5">
                      <div className="flex flex-wrap gap-1">
                        {(inst.actionsAllowed || []).length === 0 ? (
                          <span className="text-xs text-slate-600">—</span>
                        ) : (
                          inst.actionsAllowed.map((a) => (
                            <span key={a} className="text-xs text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 rounded-md px-2 py-0.5">
                              {workflowActionLabel(a)}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {pagination && pagination.pages > 1 && (
          <div className="flex items-center justify-between px-5 py-4 text-sm border-t border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500">
              {total} {tab === 'startable' ? 'entities' : 'workflows'} · page {pagination.page} of {pagination.pages}
            </span>
            <div className="flex gap-2">
              <button className={btnSecondary} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
              <button className={btnSecondary} disabled={page >= pagination.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      {selected && (
        <Modal isOpen onClose={() => setSelected(null)} title={`${selected.definitionKey} — ${selected.entity?.entityTitle || selected.entityId}`} size="xl">
          <WorkflowInstancePanel
            entityType={selected.entityType}
            entityId={selected.entityId}
            onChanged={() => { loadInstances(); loadStats(); }}
          />
        </Modal>
      )}

      {startOpen && (
        <Modal isOpen onClose={() => setStartOpen(false)} title="Start Workflow">
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Entity Type</label>
              <select value={startEntityType} onChange={(e) => setStartEntityType(e.target.value)} className={inputClass}>
                {ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Entity</label>
              <select value={startEntityId} onChange={(e) => setStartEntityId(e.target.value)} className={inputClass}>
                <option value="">Select an entity…</option>
                {startPickList.map((ent) => (
                  <option key={ent.entityId} value={ent.entityId}>
                    {ent.entityTitle} — Case {ent.caseNumber}
                  </option>
                ))}
              </select>
              {startPickList.length === 0 && (
                <p className="text-xs text-slate-500 mt-1">
                  No {startEntityType.toLowerCase()} is currently eligible to start a workflow (all may already have an active workflow, be archived, or be outside your access).
                </p>
              )}
            </div>
            <div className="flex justify-end space-x-3 pt-2">
              <button className={btnSecondary} onClick={() => setStartOpen(false)}>Cancel</button>
              <button className={btnPrimary} onClick={submitStart} disabled={startBusy}>
                {startBusy ? 'Starting...' : 'Start'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {delegateOpen && (
        <Modal isOpen onClose={() => setDelegateOpen(false)} title="Workflow Delegations" size="lg">
          <div className="space-y-4">
            <div className="detectra-glass-card rounded-xl p-4 space-y-3">
              <h5 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Create Delegation</h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Delegate User *</label>
                  <select value={delTo} onChange={(e) => setDelTo(e.target.value)} className={inputClass}>
                    <option value="">Select user…</option>
                    {users.map((u) => (
                      <option key={u._id} value={u._id}>{u.name || u.email} ({u.role})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Entity Type</label>
                  <select value={delEntityType} onChange={(e) => setDelEntityType(e.target.value)} className={inputClass}>
                    <option value="">All types</option>
                    <option value="DOCUMENT">Document</option>
                    <option value="EVIDENCE">Evidence</option>
                    <option value="CASE">Case</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Entity ID</label>
                  <input className={inputClass} value={delEntityId} onChange={(e) => setDelEntityId(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Expires At</label>
                  <input type="datetime-local" className={inputClass} value={delExpires} onChange={(e) => setDelExpires(e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Actions (comma separated, optional)</label>
                  <input className={inputClass} value={delActions} onChange={(e) => setDelActions(e.target.value)} placeholder="e.g. APPROVE, SEND_BACK" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason</label>
                  <textarea rows={2} className={inputClass} value={delReason} onChange={(e) => setDelReason(e.target.value)} />
                </div>
              </div>
              <div className="flex justify-end">
                <button className={btnPrimary} onClick={submitDelegate} disabled={delBusy}>
                  {delBusy ? 'Creating...' : 'Delegate'}
                </button>
              </div>
            </div>

            <div>
              <h5 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide mb-2">
                Active / Recent ({delegations.length})
              </h5>
              {delegations.length === 0 ? (
                <p className="text-sm text-slate-500">No delegations.</p>
              ) : (
                <ul className="divide-y divide-slate-800/80">
                  {delegations.map((d) => (
                    <li key={d._id} className="py-2 flex items-center justify-between text-sm">
                      <div className="text-slate-700 dark:text-slate-300">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{personName(d.fromUser) || d.fromUser?._id}</span>
                        {' → '}{personName(d.toUser)}
                        {' '}
                        <span className="text-slate-500">
                          {d.entityType || 'any entity'}{d.entityId ? ` · ${d.entityId}` : ''}
                          {d.actions?.length ? ` · ${d.actions.join(', ')}` : ''}
                        </span>
                        {d.isActive ? <StatusPill label="Active" color="bg-emerald-900/40 text-emerald-300" /> : <StatusPill label="Revoked" color="bg-slate-700 text-slate-700 dark:text-slate-300" />}
                      </div>
                      {d.isActive && (
                        <button
                          className="px-2 py-1 text-xs border border-red-500/40 text-red-400 rounded-lg hover:bg-red-950/40"
                          onClick={() => revoke(d._id)}
                        >
                          Revoke
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}