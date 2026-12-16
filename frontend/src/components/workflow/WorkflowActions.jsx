import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import LoadingSpinner from '../common/LoadingSpinner';
import workflowService from '../../services/workflow.service';
import {
  workflowActionLabel,
  WORKFLOW_REASON_REQUIRED,
  workflowActionButtonClass,
} from '../../utils/workflowOptions';

const inputClass =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder-slate-400 dark:placeholder-slate-500';

const btnSecondary =
  'px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 transition-colors';

export default function WorkflowActions({ instance, onClose, onPerformed }) {
  const [action, setAction] = useState('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (instance) {
      setAction(instance.actionsAllowed?.[0] || '');
    }
  }, [instance]);

  if (!instance) return null;

  const allowed = instance.actionsAllowed || [];
  const reasonRequired = WORKFLOW_REASON_REQUIRED.includes(action);

  const submit = async () => {
    if (!action) {
      toast.error('Select an action first.');
      return;
    }
    if (reasonRequired && !reason.trim()) {
      toast.error('A reason is required for this action.');
      return;
    }
    setBusy(true);
    try {
      const payload = { notes: notes.trim() || undefined };
      if (reason.trim()) payload.reason = reason.trim();
      await workflowService.performAction(instance._id, action, payload);
      toast.success(`Workflow ${workflowActionLabel(action)} successful`);
      onPerformed?.();
      onClose?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Take Action — ${instance.definitionName || instance.definitionKey}`} size="lg">
      {allowed.length === 0 ? (
        <div className="py-6 text-sm text-slate-600 dark:text-slate-400 text-center">
          <LoadingSpinner message="No actions available for your role at this step." />
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Action</label>
            <select value={action} onChange={(e) => setAction(e.target.value)} className={inputClass}>
              {allowed.map((a) => (
                <option key={a} value={a}>{workflowActionLabel(a)}</option>
              ))}
            </select>
            {reasonRequired && (
              <p className="mt-1 text-xs text-amber-400">This action requires a reason.</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Notes</label>
            <textarea rows={3} className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional context for the action" />
          </div>

          {reasonRequired && (
            <div>
              <label className="block text-sm font-medium text-amber-400 mb-1">Reason *</label>
              <textarea rows={3} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why this action is being taken" />
            </div>
          )}

          <div className="flex justify-end space-x-3 pt-1">
            <button className={btnSecondary} onClick={onClose}>
              Cancel
            </button>
            <button className={workflowActionButtonClass(action)} onClick={submit} disabled={busy}>
              {busy ? 'Working...' : 'Submit'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}