import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import WorkflowTimeline from '../common/WorkflowTimeline';
import WorkflowActions from './WorkflowActions';
import workflowService from '../../services/workflow.service';
import {
  workflowStatusLabel,
  workflowStatusColor,
  workflowEntityTypeLabel,
  workflowActionLabel,
  workflowStepTypeLabel,
  workflowActionButtonClass,
} from '../../utils/workflowOptions';
import { formatDateTime, personName } from '../../utils/caseOptions';
import { describeApiError } from '../../utils/requestErrors';

const btnPrimary =
  'px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg disabled:opacity-50 shadow-sm shadow-indigo-500/30 transition-colors';
const btnSecondary =
  'px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-50 transition-colors';

function StatusPill({ label, color }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${color}`}>
      {label}
    </span>
  );
}

export default function WorkflowInstancePanel({ entityType, entityId, title = 'Approval Workflow', onChanged }) {
  const [instance, setInstance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [actionOpen, setActionOpen] = useState(false);

  const fetchWorkflow = useCallback(async () => {
    if (!entityType || !entityId) {
      setInstance(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const resp = await workflowService.getInstanceByEntity(entityType, entityId);
      setInstance(resp.data.data || null);
    } catch (error) {
      const status = error?.response?.status;
      if (status === 404 || status === 400) setInstance(null);
      else toast.error(describeApiError(error, 'Failed to load workflow'));
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId]);

  useEffect(() => {
    fetchWorkflow();
  }, [fetchWorkflow]);

  const startWorkflow = async () => {
    setBusy(true);
    try {
      await workflowService.startWorkflow(entityType, entityId);
      toast.success('Workflow started');
      await fetchWorkflow();
      onChanged?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to start workflow');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-6 flex justify-center">
        <LoadingSpinner message="Loading approval workflow..." />
      </div>
    );
  }

  if (!instance) {
    return (
      <div className="detectra-glass-card rounded-xl px-5 py-8 text-sm text-slate-600 dark:text-slate-400 text-center">
        <p>No active workflows.</p>
        <button className={`${btnPrimary} mt-3`} onClick={startWorkflow} disabled={busy}>
          {busy ? 'Starting...' : 'Submit for Approval'}
        </button>
      </div>
    );
  }

  const currentIndex = instance.steps.findIndex((s) => s.isCurrent);
  const usableIndex = currentIndex === -1 ? instance.steps.length : currentIndex;
  const timelineSteps = instance.steps.map((s) => ({
    status: s.status,
    title: `${workflowStepTypeLabel(s.type)}${s.action ? ` · ${workflowActionLabel(s.action)}` : ''}`,
    name: s.name,
    description: s.completedBy && s.completedAt
      ? `Completed by ${personName(s.completedBy)}${s.actionTaken ? ` (${workflowActionLabel(s.actionTaken)})` : ''}`
      : s.assigneeRole
        ? `Assigned to ${s.assigneeRole.replace(/_/g, ' ').toLowerCase()}`
        : null,
    assignee: s.completedBy ? personName(s.completedBy) : null,
    timestamp: s.completedAt ? formatDateTime(s.completedAt) : null,
  }));

  const entity = instance.entity || {};
  const stepPosition = instance.currentStepNumber
    ? `Step ${instance.currentStepNumber} of ${instance.steps.length}`
    : instance.status === 'NOT_STARTED'
      ? 'Not started'
      : instance.steps.length
        ? `${instance.steps.length} steps`
        : null;

  return (
    <div className="detectra-glass-card rounded-2xl p-5 text-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill label={workflowStatusLabel(instance.status)} color={workflowStatusColor(instance.status)} />
          <span className="text-xs text-slate-500">{instance.definitionKey}</span>
        </div>
        <button className={btnSecondary} onClick={fetchWorkflow} disabled={loading}>Refresh</button>
      </div>

      {(entity.entityTitle || entity.caseNumber) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                {workflowEntityTypeLabel(entityType)} · Case {entity.caseNumber || instance.caseId}
              </p>
              <p className="text-slate-900 dark:text-slate-100 font-medium truncate">{entity.entityTitle || instance.entityId}</p>
              {entity.caseTitle ? (
                <p className="text-xs text-slate-500 truncate">{entity.caseTitle}</p>
              ) : null}
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              {stepPosition && <span className="text-xs text-indigo-300 font-medium">{stepPosition}</span>}
              {entity.caseSensitivity && (
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  entity.caseSensitivity === 'SENSITIVE'
                    ? 'bg-purple-900/40 text-purple-300'
                    : entity.caseSensitivity === 'CONFIDENTIAL'
                      ? 'bg-sky-900/40 text-sky-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}>
                  {entity.caseSensitivity.toLowerCase()}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <dt className="text-slate-500">Definition</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{instance.definitionName || '-'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Started</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{formatDateTime(instance.startedAt)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Completed</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{formatDateTime(instance.completedAt)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Created By</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{personName(instance.createdBy)}</dd>
        </div>
      </dl>

      {instance.steps.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-4">
          <h5 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide mb-3">
            Steps{stepPosition ? ` · ${stepPosition}` : ''}
          </h5>
          <WorkflowTimeline steps={timelineSteps} currentStep={usableIndex} />
        </div>
      )}

      {instance.history?.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-4">
          <h5 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide mb-2">History</h5>
          <ul className="space-y-2 max-h-56 overflow-y-auto">
            {instance.history.map((h, i) => (
              <li key={i} className="text-xs text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800/80 pb-2">
                <span className="font-medium text-slate-900 dark:text-slate-100">{workflowActionLabel(h.action)}</span>
                <span className="text-slate-500">
                  {' '}· {personName(h.actor)}{h.delegatedFrom ? ` (delegated from ${h.delegatedFrom})` : ''} · step {h.stepNumber || '-'} · {formatDateTime(h.timestamp)}
                </span>
                {h.notes || h.reason ? (
                  <div className="text-slate-500 mt-0.5">
                    {h.notes ? `“${h.notes}”` : null}
                    {h.reason ? ` Reason: ${h.reason}` : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(instance.actionsAllowed || []).length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {instance.actionsAllowed.map((a) => (
            <button key={a} className={workflowActionButtonClass(a)} onClick={() => setActionOpen(true)}>
              {workflowActionLabel(a)}
            </button>
          ))}
        </div>
      )}

      {actionOpen && (
        <WorkflowActions
          instance={instance}
          onClose={() => setActionOpen(false)}
          onPerformed={async () => {
            await fetchWorkflow();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}