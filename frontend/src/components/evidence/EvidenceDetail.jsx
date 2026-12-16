import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import LoadingSpinner from '../common/LoadingSpinner';
import ChainOfCustody from './ChainOfCustody';
import WorkflowInstancePanel from '../workflow/WorkflowInstancePanel';
import evidenceService from '../../services/evidence.service';
import userService from '../../services/user.service';
import useAuth from '../../hooks/useAuth';
import {
  EVIDENCE_TYPE_OPTIONS,
  evidenceTypeLabel,
  evidenceStatusLabel,
  evidenceStatusColor,
  integrityColor,
} from '../../utils/evidenceOptions';
import {
  sensitivityLabel,
  sensitivityColor,
  SENSITIVITY_OPTIONS,
  formatDateTime,
  personName,
} from '../../utils/caseOptions';
import { formatFileSize } from '../../utils/documentOptions';
import {
  ArrowDownTrayIcon,
  ShieldCheckIcon,
  PencilSquareIcon,
  ArrowPathRoundedSquareIcon,
  CheckBadgeIcon,
  ArchiveBoxIcon,
  TrashIcon,
  ShieldExclamationIcon,
  FingerPrintIcon,
} from '@heroicons/react/24/outline';

const inputClass = 'detectra-input rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const btnSecondary =
  'px-3 py-1.5 text-xs border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors disabled:opacity-50 inline-flex items-center gap-1.5';
const btnPrimary =
  'px-3 py-1.5 text-xs bg-cyan-600 hover:bg-cyan-500 text-white rounded-md disabled:opacity-50 inline-flex items-center gap-1.5';

function InfoRow({ label, value, mono }) {
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`text-sm text-slate-800 dark:text-slate-200 mt-0.5 break-all ${mono ? 'font-mono text-[12px] text-slate-700 dark:text-slate-300' : ''}`}>
        {value || '-'}
      </dd>
    </div>
  );
}

function PanelCard({ title, children }) {
  return (
    <div className="detectra-glass-card rounded-xl p-4">
      <h4 className="text-xs font-semibold text-cyan-300/80 uppercase tracking-wide mb-2">{title}</h4>
      {children}
    </div>
  );
}

const ACTION_FORMS = {
  transfer: { title: 'Transfer Evidence', fields: ['toCustodian', 'reason', 'notes', 'location'] },
  accept: { title: 'Accept Evidence', fields: ['reason', 'notes', 'location'] },
  release: { title: 'Release Evidence', fields: ['reason', 'notes', 'location'] },
  return: { title: 'Return Evidence', fields: ['toCustodian', 'reason', 'notes', 'location'] },
  examination_start: { title: 'Start Examination', fields: ['purpose', 'notes'] },
  examination_complete: { title: 'Complete Examination', fields: ['notes', 'resultReference'] },
  seal: { title: 'Seal Evidence', fields: ['reason', 'notes'] },
  unseal: { title: 'Unseal Evidence', fields: ['reason', 'notes'] },
  archive: { title: 'Archive Evidence', fields: ['reason'] },
  delete: { title: 'Delete Evidence', fields: ['reason'] },
  edit: { title: 'Edit Evidence', fields: ['title', 'description', 'evidenceType', 'category', 'sensitivity', 'source', 'collectionMethod'] },
};

export default function EvidenceDetail({ evidenceId, onClose, onChanged }) {
  const { hasRole } = useAuth();
  const [evidence, setEvidence] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [users, setUsers] = useState([]);
  const [action, setAction] = useState(null);
  const [form, setForm] = useState({});
  const [verifyResult, setVerifyResult] = useState(null);
  const [tab, setTab] = useState('overview');

  const fetchDetail = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await evidenceService.getById(evidenceId);
      setEvidence(resp.data.data);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load evidence');
      onClose?.();
    } finally {
      setLoading(false);
    }
  }, [evidenceId, onClose]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  useEffect(() => {
    if (evidenceId && evidence?.status === 'TRANSFERRED') {
      userService
        .getAll({ limit: 100, isActive: true })
        .then((resp) => setUsers(Array.isArray(resp.data.data.users) ? resp.data.data.users : []))
        .catch(() => setUsers([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evidenceId, evidence?.status]);

  const doDownload = async () => {
    try {
      const resp = await evidenceService.download(evidenceId);
      const blobUrl = window.URL.createObjectURL(new Blob([resp.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = evidence.originalFileName || `evidence-${evidence.evidenceNumber}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Download failed');
    }
  };

  const runVerify = async (kind) => {
    setVerifyResult(null);
    setBusy(true);
    try {
      const resp = kind === 'integrity'
        ? await evidenceService.verifyIntegrity(evidenceId)
        : await evidenceService.verifyChain(evidenceId);
      setVerifyResult({ kind, data: resp.data.data });
      toast.success(kind === 'integrity' ? 'Integrity verification completed' : 'Chain verification completed');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const openAction = (key) => {
    let initial = {};
    if (key === 'edit') {
      initial = {
        title: evidence.title || '',
        description: evidence.description || '',
        evidenceType: evidence.evidenceType || '',
        category: evidence.category || '',
        sensitivity: evidence.sensitivity || 'NORMAL',
        source: evidence.source || '',
        collectionMethod: evidence.collectionMethod || '',
      };
    }
    setForm(initial);
    setVerifyResult(null);
    setAction(key);
  };

  const submitAction = async () => {
    if (!action) return;
    const spec = ACTION_FORMS[action];
    if (spec.fields.includes('reason') && !(form.reason || '').trim()) {
      toast.error('A reason is required.');
      return;
    }
    if (action === 'examination_start' && !(form.purpose || '').trim()) {
      toast.error('An examination purpose is required.');
      return;
    }
    if (action === 'transfer' && !form.toCustodian) {
      toast.error('Select the receiving custodian.');
      return;
    }
    if (action === 'edit' && !(form.title || '').trim()) {
      toast.error('A title is required.');
      return;
    }

    const payload = {};
    for (const f of spec.fields) {
      if (form[f] !== undefined && form[f] !== '') payload[f] = form[f];
    }

    setBusy(true);
    try {
      const calls = {
        transfer: () => evidenceService.transfer(evidenceId, payload),
        accept: () => evidenceService.accept(evidenceId, payload),
        release: () => evidenceService.release(evidenceId, payload),
        return: () => evidenceService.returnEvidence(evidenceId, payload),
        examination_start: () => evidenceService.startExamination(evidenceId, payload),
        examination_complete: () => evidenceService.completeExamination(evidenceId, payload),
        seal: () => evidenceService.seal(evidenceId, payload),
        unseal: () => evidenceService.unseal(evidenceId, payload),
        archive: () => evidenceService.archive(evidenceId, payload),
        delete: () => evidenceService.remove(evidenceId),
        edit: () => evidenceService.update(evidenceId, payload),
      };
      await calls[action]();
      toast.success(`${spec.title} — completed`);
      setAction(null);
      setVerifyResult(null);
      await fetchDetail();
      onChanged?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Modal isOpen onClose={onClose} title="Evidence" size="xl">
        <div className="flex justify-center py-10">
          <LoadingSpinner message="Loading evidence..." />
        </div>
      </Modal>
    );
  }

  if (!evidence) return null;

  const a = evidence.access || {};
  const isAdmin = hasRole('SUPER_ADMIN');
  const sourceDoc = evidence.sourceDocument;

  const actionButtons = (
    <div className="flex flex-wrap gap-2 pt-3">
      {a.canDownload && (
        <button className={btnPrimary} onClick={doDownload}>
          <ArrowDownTrayIcon className="w-3.5 h-3.5" aria-hidden="true" /> Download
        </button>
      )}
      {a.canCheckIntegrity && (
        <button className={btnSecondary} onClick={() => runVerify('integrity')} disabled={busy}>
          <ShieldCheckIcon className="w-3.5 h-3.5" aria-hidden="true" /> Verify Integrity
        </button>
      )}
      {a.canVerifyChain && (
        <button className={btnSecondary} onClick={() => runVerify('chain')} disabled={busy}>
          <FingerPrintIcon className="w-3.5 h-3.5" aria-hidden="true" /> Verify Chain
        </button>
      )}
      {a.canUpdate && (
        <button className={btnSecondary} onClick={() => openAction('edit')}>
          <PencilSquareIcon className="w-3.5 h-3.5" aria-hidden="true" /> Edit
        </button>
      )}
      {a.canTransfer && (
        <button className={btnSecondary} onClick={() => openAction('transfer')}>
          <ArrowPathRoundedSquareIcon className="w-3.5 h-3.5" aria-hidden="true" /> Transfer
        </button>
      )}
      {a.canAccept && <button className={btnSecondary} onClick={() => openAction('accept')}>Accept</button>}
      {a.canRelease && <button className={btnSecondary} onClick={() => openAction('release')}>Release</button>}
      {a.canReturn && <button className={btnSecondary} onClick={() => openAction('return')}>Return</button>}
      {a.canExamine && (
        <button
          className={btnSecondary}
          onClick={() => openAction(evidence.status === 'UNDER_EXAMINATION' ? 'examination_complete' : 'examination_start')}
        >
          {evidence.status === 'UNDER_EXAMINATION' ? 'Complete Exam' : 'Start Exam'}
        </button>
      )}
      {a.canSeal && <button className={btnSecondary} onClick={() => openAction('seal')}>Seal</button>}
      {a.canUnseal && <button className={btnSecondary} onClick={() => openAction('unseal')}>Unseal</button>}
      {a.canArchive && (
        <button className={btnSecondary} onClick={() => openAction('archive')}>
          <ArchiveBoxIcon className="w-3.5 h-3.5" aria-hidden="true" /> Archive
        </button>
      )}
      {isAdmin && evidence.isActive !== false && (
        <button
          className="px-3 py-1.5 text-xs bg-red-600 hover:bg-red-500 text-white rounded-md inline-flex items-center gap-1.5"
          onClick={() => openAction('delete')}
        >
          <TrashIcon className="w-3.5 h-3.5" aria-hidden="true" /> Delete
        </button>
      )}
    </div>
  );

  const renderFormField = (field) => {
    const value = form[field] || '';
    const set = (v) => setForm((prev) => ({ ...prev, [field]: v }));
    const label = field
      .replace(/_/g, ' ')
      .replace(/toCustodian/i, 'Receiving Custodian')
      .replace(/resultReference/i, 'Result Reference')
      .replace(/^./, (c) => c.toUpperCase());
    if (field === 'toCustodian') {
      return (
        <div key={field}>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Receiving Custodian *</label>
          <select className={inputClass} value={value} onChange={(e) => set(e.target.value)}>
            <option value="">Select officer...</option>
            {users.map((u) => (
              <option key={u._id} value={u._id}>
                {u.name} ({u.role})
              </option>
            ))}
          </select>
        </div>
      );
    }
    if (field === 'evidenceType') {
      return (
        <div key={field}>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Evidence Type</label>
          <select className={inputClass} value={value} onChange={(e) => set(e.target.value)}>
            <option value="">Select...</option>
            {EVIDENCE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      );
    }
    if (field === 'sensitivity') {
      return (
        <div key={field}>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Sensitivity</label>
          <select className={inputClass} value={value} onChange={(e) => set(e.target.value)}>
            {SENSITIVITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      );
    }
    const multiline = ['reason', 'notes', 'description', 'location', 'resultReference'].includes(field);
    if (multiline) {
      return (
        <div key={field}>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            {label} {field === 'reason' ? '*' : ''}
          </label>
          <textarea rows={2} className={inputClass} value={value} onChange={(e) => set(e.target.value)} />
        </div>
      );
    }
    return (
      <div key={field}>
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{label}</label>
        <input className={inputClass} value={value} onChange={(e) => set(e.target.value)} />
      </div>
    );
  };

  const renderOverview = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <PanelCard title="Details">
        <dl className="divide-y divide-slate-200 dark:divide-slate-800">
          <InfoRow label="Evidence Number" value={evidence.evidenceNumber} mono />
          <InfoRow label="Type" value={evidenceTypeLabel(evidence.evidenceType)} />
          <InfoRow label="Status" value={evidenceStatusLabel(evidence.status)} />
          <InfoRow label="Sensitivity" value={sensitivityLabel(evidence.sensitivity)} />
          <InfoRow label="Category" value={evidence.category} />
          <InfoRow label="Source" value={evidence.source} />
          <InfoRow label="Collection Method" value={evidence.collectionMethod} />
          <InfoRow label="Collection Location" value={evidence.collectionLocation} />
          <InfoRow label="Collected At" value={formatDateTime(evidence.collectedAt)} />
          <InfoRow
            label="Linked Source Document"
            value={sourceDoc ? (sourceDoc.title || sourceDoc.documentNumber || sourceDoc._id) : null}
          />
        </dl>
      </PanelCard>

      <PanelCard title="File & Custody">
        <dl className="divide-y divide-slate-200 dark:divide-slate-800">
          <InfoRow label="Case" value={evidence.case ? `${evidence.case.caseNumber} — ${evidence.case.title || ''}` : null} />
          <InfoRow label="File Name" value={evidence.originalFileName} />
          <InfoRow label="Size" value={formatFileSize(evidence.fileSize)} />
          <InfoRow label="MIME" value={evidence.mimeType} />
          <InfoRow label="SHA-256" value={evidence.fileHash?.hash} mono />
          <InfoRow label="Current Custodian" value={personName(evidence.currentCustodian)} />
          <InfoRow label="Custodian Role" value={evidence.currentCustodianRole} />
          <InfoRow label="Collected By" value={personName(evidence.collectedBy)} />
          <InfoRow label="Registered By" value={personName(evidence.createdBy)} />
          <InfoRow label="Registered At" value={formatDateTime(evidence.createdAt)} />
        </dl>
      </PanelCard>

      <PanelCard title="Integrity & Sealing">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${integrityColor(evidence.integrityStatus || 'NOT_CHECKED')}`}
          >
            {evidence.integrityStatus || 'NOT_CHECKED'}
          </span>
          <span className="text-xs text-slate-600 dark:text-slate-400">
            Last checked {evidence.lastIntegrityCheck?.checkedAt ? formatDateTime(evidence.lastIntegrityCheck.checkedAt) : 'never'}
          </span>
          {evidence.sealedAt && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border border-orange-500/30 bg-orange-500/10 text-orange-300">
              Sealed {formatDateTime(evidence.sealedAt)}
            </span>
          )}
        </div>
        {evidence.sealReason && <p className="text-sm text-slate-700 dark:text-slate-300 mt-2">Seal reason: {evidence.sealReason}</p>}
        {evidence.tamperFlaggedAt && (
          <p className="text-sm text-red-300 mt-2">⚠ Tamper flagged at {formatDateTime(evidence.tamperFlaggedAt)}</p>
        )}
        {evidence.examination ? (
          <div className="mt-3 border-t border-slate-200 dark:border-slate-800 pt-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <p className="text-xs text-slate-500">Latest examination</p>
            <p className="text-sm text-slate-800 dark:text-slate-200 mt-1">Purpose: {evidence.examination.purpose || '-'}</p>
            {evidence.examination.resultReference && (
              <p className="text-sm text-slate-800 dark:text-slate-200">Result: {evidence.examination.resultReference}</p>
            )}
            {evidence.examination.startedAt && (
              <p className="text-sm text-slate-800 dark:text-slate-200">Started: {formatDateTime(evidence.examination.startedAt)}</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500 mt-2">No examination performed.</p>
        )}
      </PanelCard>

      <PanelCard title="Traceability">
        <dl className="divide-y divide-slate-200 dark:divide-slate-800">
          <InfoRow label="Evidence Root ID" value={evidence.evidenceRootId} mono />
          <InfoRow label="Parent Evidence" value={evidence.parentEvidenceId} mono />
          <InfoRow label="Previous Evidence" value={evidence.previousEvidence} mono />
          <InfoRow label="Custody Events" value={evidence.custody?.length != null ? `${evidence.custody.length} recorded` : null} />
          <InfoRow label="Tags" value={Array.isArray(evidence.tags) && evidence.tags.length ? evidence.tags.join(', ') : null} />
          <InfoRow label="Registered Date" value={formatDateTime(evidence.createdAt)} />
        </dl>
      </PanelCard>
    </div>
  );

  return (
    <Modal isOpen onClose={onClose} title={evidence.title || evidence.evidenceNumber} size="xl">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <span className="text-sm text-slate-600 dark:text-slate-400 font-mono">{evidence.evidenceNumber}</span>
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${evidenceStatusColor(evidence.status)}`}>
          {evidenceStatusLabel(evidence.status)}
        </span>
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${sensitivityColor(evidence.sensitivity)}`}>
          {sensitivityLabel(evidence.sensitivity)}
        </span>
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${integrityColor(evidence.integrityStatus || 'NOT_CHECKED')}`}>
          {evidence.integrityStatus || 'NOT_CHECKED'}
        </span>
      </div>

      <div className="mb-2 border-b border-slate-200 dark:border-slate-800">
        <nav className="flex gap-1">
          {[
            { key: 'overview', label: 'Overview' },
            { key: 'chain', label: 'Chain of Custody' },
            { key: 'workflow', label: 'Workflow' },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${
                tab === t.key
                  ? 'text-cyan-300 border border-slate-200 dark:border-slate-800 border-b-0 bg-slate-100 dark:bg-slate-800/40'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-4">
        {tab === 'overview' ? renderOverview : tab === 'chain' ? <ChainOfCustody evidenceId={evidenceId} /> : <WorkflowInstancePanel entityType="EVIDENCE" entityId={evidenceId} />}
      </div>

      {verifyResult && (
        <div
          className={`mt-4 rounded-xl border p-4 text-sm flex items-start gap-3 ${
            verifyResult.kind === 'integrity'
              ? verifyResult.data.status === 'INTACT' || verifyResult.data.intact === true
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/30 bg-red-500/10 text-red-300'
              : verifyResult.data.valid
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          <ShieldExclamationIcon className={`w-5 h-5 shrink-0 ${verifyResult.kind === 'chain' && verifyResult.data.valid ? 'text-emerald-400' : ''}`} aria-hidden="true" />
          <div>
            {verifyResult.kind === 'integrity' ? (
              <>
                <p className="font-medium">Integrity: {verifyResult.data.status || (verifyResult.data.intact === true ? 'INTACT' : 'MISMATCH')}</p>
                <p className="text-xs mt-1 opacity-90">
                  {verifyResult.data.storedHash === verifyResult.data.calculatedHash
                    ? `Stored SHA-256 matches computed hash · checked ${formatDateTime(verifyResult.data.checkedAt || evidence.lastIntegrityCheck?.checkedAt)}`
                    : verifyResult.data.message || 'Stored hash does not match the file contents.'}
                </p>
              </>
            ) : (
              <>
                <p className="font-medium">
                  Chain valid: {String(verifyResult.data.valid)}
                </p>
                <p className="text-xs mt-1 opacity-90">
                  Events checked: {verifyResult.data.eventsChecked}
                  {verifyResult.data.brokenAt != null ? ` · broken at event ${verifyResult.data.brokenAt}` : ' · integrity chain verified end-to-end'}
                </p>
              </>
            )}
          </div>
          <div className="ml-auto shrink-0">
            {verifyResult.data.valid === true || verifyResult.data.status === 'INTACT' || verifyResult.data.intact === true ? (
              <CheckBadgeIcon className="w-6 h-6 text-emerald-400" aria-hidden="true" />
            ) : null}
          </div>
        </div>
      )}

      {actionButtons}

      {action && (
        <Modal isOpen onClose={() => setAction(null)} title={ACTION_FORMS[action].title} size="lg">
          <div className="space-y-3">{ACTION_FORMS[action].fields.map(renderFormField)}</div>
          <div className="flex justify-end space-x-3 mt-4">
            <button className={btnSecondary} onClick={() => setAction(null)}>Cancel</button>
            <button className={btnPrimary} onClick={submitAction} disabled={busy}>
              {busy ? 'Submitting...' : 'Submit'}
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}