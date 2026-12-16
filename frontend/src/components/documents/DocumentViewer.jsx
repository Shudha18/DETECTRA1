import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import Modal from '../common/Modal';
import DocumentUpload from './DocumentUpload';
import WorkflowInstancePanel from '../workflow/WorkflowInstancePanel';
import documentService from '../../services/document.service';
import useAuth from '../../hooks/useAuth';
import {
  documentStatusLabel,
  documentTypeLabel,
  aiStatusLabel,
  formatFileSize,
} from '../../utils/documentOptions';
import { sensitivityLabel, personName, formatDateTime } from '../../utils/caseOptions';
import { SENSITIVITY_OPTIONS } from '../../utils/caseOptions';

const btnPrimary =
  'detectra-btn-primary px-3 py-1.5 text-xs rounded-md text-white disabled:opacity-50';
const btnSecondary =
  'px-3 py-1.5 text-xs border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors disabled:opacity-50';
const inputClass =
  'detectra-input w-full rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';

function Pill({ label, color }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${color}`}>
      {label}
    </span>
  );
}

const glassStatus = {
  UPLOADED: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  PROCESSING: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  AI_PROCESSED: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  PENDING_REVIEW: 'border-purple-500/30 bg-purple-500/10 text-purple-300',
  VERIFIED: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  REJECTED: 'border-red-500/30 bg-red-500/10 text-red-300',
  CORRECTION_REQUIRED: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  ARCHIVED: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
};
const statusGlass = (s) => glassStatus[s] || glassStatus.ARCHIVED;

const glassSens = {
  NORMAL: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  CONFIDENTIAL: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-300',
  SENSITIVE: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  HIGHLY_CLASSIFIED: 'border-red-500/30 bg-red-500/10 text-red-300',
};
const sensGlass = (s) => glassSens[s] || glassSens.NORMAL;

function InfoRow({ label, value }) {
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-800 dark:text-slate-200 mt-0.5">{value || '-'}</dd>
    </div>
  );
}

export default function DocumentViewer({ documentId, onClose, onChanged }) {
  const { hasPermission } = useAuth();
  const [doc, setDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [versions, setVersions] = useState([]);
  const [activity, setActivity] = useState([]);
  const [busy, setBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyAction, setVerifyAction] = useState('VERIFY');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editSensitivity, setEditSensitivity] = useState('');

  const fetchDoc = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await documentService.getById(documentId);
      const data = resp.data.data;
      setDoc(data);
      setEditTitle(data.title || '');
      setEditDescription(data.description || '');
      setEditCategory(data.category || '');
      setEditTags((data.tags || []).join(', '));
      setEditSensitivity(data.sensitivity || 'NORMAL');
      return data;
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load document');
      return null;
    } finally {
      setLoading(false);
    }
  }, [documentId]);

  useEffect(() => {
    fetchDoc();
  }, [fetchDoc]);

  const loadSideData = useCallback(async (data) => {
    if (!data) return;
    documentService
      .getVersions(documentId)
      .then((r) => setVersions(Array.isArray(r.data.data) ? r.data.data : []))
      .catch(() => setVersions([]));
    documentService
      .getActivity(documentId)
      .then((r) => setActivity(Array.isArray(r.data.data) ? r.data.data : []))
      .catch(() => setActivity([]));
  }, [documentId]);

  useEffect(() => {
    if (doc) loadSideData(doc);
  }, [doc, loadSideData]);

  // Every <Blob> used for preview/download must carry the document's MIME type,
  // otherwise the browser cannot decide how to render it (blank reader).
  const toTypedBlob = useCallback((data, fallbackType) => {
    if (data instanceof Blob) {
      return data.type ? data : new Blob([data], { type: fallbackType || 'application/octet-stream' });
    }
    return new Blob([data], { type: fallbackType || 'application/octet-stream' });
  }, []);

  const loadPreview = useCallback(async (id) => {
    setPreviewError(null);
    try {
      const resp = await documentService.preview(id);
      const blob = toTypedBlob(resp.data, doc?.mimeType);
      const url = window.URL.createObjectURL(blob);
      setPreviewUrl((old) => {
        if (old) window.URL.revokeObjectURL(old);
        return url;
      });
    } catch (error) {
      setPreviewUrl(null);
      setPreviewError(error?.response?.data?.message || 'Preview not available');
    }
  }, [toTypedBlob, doc?.mimeType]);

  useEffect(() => {
    if (doc && doc.access?.canPreview) loadPreview(doc._id);
    else setPreviewUrl(null);
    return () => {
      setPreviewUrl((old) => {
        if (old) window.URL.revokeObjectURL(old);
        return null;
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc && doc._id, doc && doc.access?.canPreview]);

  useEffect(() => () => {
    setPreviewUrl((old) => {
      if (old) window.URL.revokeObjectURL(old);
      return null;
    });
  }, []);

  const docId = doc?._id;
  const canViewDoc = Boolean(doc?.access?.canView);

  const loadAiStatus = useCallback(async () => {
    setAiLoading(true);
    try {
      const resp = await documentService.getAiAnalysis(docId);
      setAiStatus(resp.data.data);
    } catch (error) {
      setAiStatus(null);
    } finally {
      setAiLoading(false);
    }
  }, [docId]);

  useEffect(() => {
    if (canViewDoc && docId) loadAiStatus();
  }, [canViewDoc, docId, loadAiStatus]);

  const triggerAi = async () => {
    setBusy(true);
    try {
      await documentService.aiProcess(doc._id);
      toast.success('AI processing queued');
      await loadAiStatus();
      onChanged?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to queue AI processing');
    } finally {
      setBusy(false);
    }
  };

  const reprocessAi = async () => {
    setBusy(true);
    try {
      await documentService.aiReprocess(doc._id);
      toast.success('AI reprocessing queued');
      await loadAiStatus();
      onChanged?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to requeue AI processing');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-16"><LoadingSpinner message="Loading document..." /></div>;
  }

  if (!doc) {
    return (
      <div className="text-center py-16 text-slate-600 dark:text-slate-400">
        Document not found or you do not have access.
      </div>
    );
  }

  const access = doc.access || {};
  const { canTriggerAi } = access;

  const doDownload = async () => {
    try {
      const resp = await documentService.download(doc._id);
      const blob = toTypedBlob(resp.data, doc.mimeType);
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = doc.originalFileName || `document-${doc.documentNumber}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Download failed');
    }
  };

  const runAction = async (promise, message) => {
    setBusy(true);
    try {
      await promise;
      toast.success(message);
      await fetchDoc();
      onChanged?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const submitVerify = () => {
    runAction(documentService.verify(doc._id, verifyAction, verifyNotes.trim()), 'Verification updated').then(() => {
      setVerifyOpen(false);
      setVerifyNotes('');
    });
  };

  const submitEdit = () => {
    const payload = {
      title: editTitle.trim() || doc.title,
      description: editDescription,
      category: editCategory || null,
      tags: editTags.split(',').map((t) => t.trim()).filter(Boolean),
    };
    if (editSensitivity !== doc.sensitivity) payload.sensitivity = editSensitivity;
    runAction(documentService.update(doc._id, payload), 'Document updated').then(() => setEditOpen(false));
  };

  const checkIntegrity = async () => {
    setBusy(true);
    try {
      const resp = await documentService.verifyIntegrity(doc._id);
      const result = resp.data.data;
      if (result.intact) toast.success('Integrity verified: file hash matches the stored SHA-256.');
      else toast.error('Integrity mismatch detected — the file does not match its stored hash.');
      await fetchDoc();
      onChanged?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Integrity check failed');
    } finally {
      setBusy(false);
    }
  };

  const previewable = access.canPreview;
  const isImagePreview = previewUrl && doc?.mimeType?.startsWith('image/');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">{doc.title}</h3>
            <Pill label={documentStatusLabel(doc.status)} color={statusGlass(doc.status)} />
            <Pill label={sensitivityLabel(doc.sensitivity)} color={sensGlass(doc.sensitivity)} />
            <Pill label={`AI: ${aiStatusLabel(doc.aiStatus)}`} color="border-cyan-500/30 bg-cyan-500/10 text-cyan-300" />
            {doc.verificationStatus && doc.verificationStatus !== doc.status && (
              <Pill label={`Verification: ${doc.verificationStatus}`} color="border-purple-500/30 bg-purple-500/10 text-purple-300" />
            )}
            {doc.integrityStatus && doc.integrityStatus !== 'NEVER_CHECKED' && (
              <Pill
                label={`Integrity: ${doc.integrityStatus}`}
                color={doc.integrityStatus === 'INTACT'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-300'}
              />
            )}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {doc.documentNumber} · v{doc.version} · uploaded {formatDateTime(doc.uploadedAt)} by {personName(doc.uploadedBy)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {access.canDownload && (
            <button className={btnSecondary} onClick={doDownload} disabled={busy}>Download</button>
          )}
          {access.canPreview && (
            <button className={btnSecondary} onClick={() => loadPreview(doc._id)} disabled={busy}>Preview</button>
          )}
          {access.canUpdate && doc.status !== 'ARCHIVED' && (
            <button className={btnSecondary} onClick={() => setEditOpen(true)} disabled={busy}>Edit</button>
          )}
          {access.canCreateVersion && (
            <button className={btnSecondary} onClick={() => setVersionOpen(true)} disabled={busy}>New Version</button>
          )}
          {access.canVerify && doc.status !== 'ARCHIVED' && (
            <button className={btnSecondary} onClick={() => { setVerifyAction('VERIFY'); setVerifyOpen(true); }} disabled={busy}>Verify</button>
          )}
          {access.canReject && doc.status !== 'ARCHIVED' && (
            <button className={btnSecondary} onClick={() => { setVerifyAction('REJECT'); setVerifyOpen(true); }} disabled={busy}>Reject</button>
          )}
          {canTriggerAi && (
            <button className={btnPrimary} onClick={triggerAi} disabled={busy}>Run AI Analysis</button>
          )}
        </div>
      </div>

      {previewUrl ? (
        isImagePreview ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-white/80 dark:bg-slate-900/60 flex items-center justify-center p-4">
            <img
              src={previewUrl}
              alt={doc.title || doc.originalFileName}
              className="max-w-full max-h-[480px] object-contain rounded-md"
            />
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-white/80 dark:bg-slate-900/60">
            <iframe title="document-preview" src={previewUrl} className="w-full h-[480px]" />
          </div>
        )
      ) : (
        !previewable && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-6 bg-white/60 dark:bg-slate-900/40 text-center text-sm text-slate-600 dark:text-slate-400">
            This file type cannot be previewed inline. Use Download to open it.
          </div>
        )
      )}
      {previewError && (
        <p className="text-xs text-red-300">{previewError}</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-4">
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Details</h4>
          <dl className="divide-y divide-slate-200 dark:divide-slate-800">
            <InfoRow label="Title" value={doc.title} />
            <InfoRow label="Type" value={documentTypeLabel(doc.documentType)} />
            <InfoRow label="Original File" value={doc.originalFileName} />
            <InfoRow label="Size" value={formatFileSize(doc.fileSize)} />
            <InfoRow label="Case" value={doc.case ? `${doc.case.caseNumber} — ${doc.case.title}` : '-'} />
            <InfoRow label="Version" value={doc.currentVersion ? `v${doc.version} (current)` : `v${doc.version}`} />
            <InfoRow label="AI Status" value={aiStatusLabel(doc.aiStatus)} />
            <InfoRow label="SHA-256" value={doc.fileHash?.hash ? `${doc.fileHash.hash.slice(0, 24)}…` : '-'} />
            <InfoRow label="Uploaded" value={`${formatDateTime(doc.uploadedAt)} by ${personName(doc.uploadedBy)}`} />
          </dl>
          {hasPermission('documents.integrity') && (
            <div className="mt-3">
              <button className={btnPrimary} onClick={checkIntegrity} disabled={busy}>
                {doc.integrityStatus === 'INTACT' ? 'Re-check Integrity' : 'Check Integrity (SHA-256)'}
              </button>
            </div>
          )}
          {access.canArchive && (
            <div className="mt-3">
              <button
                className="px-3 py-1.5 text-xs border border-red-500/40 text-red-300 rounded-md hover:bg-red-500/10 disabled:opacity-50"
                onClick={() => runAction(documentService.archive(doc._id), 'Document archived')}
                disabled={busy || doc.status === 'ARCHIVED'}
              >
                Archive Document
              </button>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-4">
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">
            Versions ({versions.length})
          </h4>
          {versions.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">No other versions.</p>
          ) : (
            <ul className="space-y-2">
              {versions.map((v) => (
                <li key={v._id} className="text-sm flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <div>
                    <span className="font-medium text-slate-900 dark:text-slate-50">v{v.version}</span>
                    <span className="text-slate-600 dark:text-slate-400 ml-2">{v.title}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {v.currentVersion && <Pill label="current" color="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" />}
                    {v._id !== doc._id && access.canView && (
                      <button className="text-cyan-400 hover:underline" onClick={() => documentService.download(v._id).then((r) => {
                        const blob = toTypedBlob(r.data, v.mimeType);
                        const url = window.URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = v.originalFileName || `document-${v.documentNumber}`;
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        window.URL.revokeObjectURL(url);
                      }).catch(() => toast.error('Download failed'))}>
                        Download
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-4">
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">
            Recent Activity ({activity.length})
          </h4>
          {activity.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">No activity recorded.</p>
          ) : (
            <ul className="space-y-2 max-h-64 overflow-y-auto">
              {activity.map((a, i) => (
                <li key={i} className="text-xs text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 pb-2">
                  <span className="font-medium text-slate-900 dark:text-slate-50">{a.event}</span>
                  <div className="text-slate-600 dark:text-slate-400">
                    {personName(a.performedBy)} · {formatDateTime(a.timestamp)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {doc.verificationHistory?.length > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-4">
          <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Verification History</h4>
          <ul className="space-y-2">
            {doc.verificationHistory.map((vh, i) => (
              <li key={i} className="text-xs text-slate-700 dark:text-slate-300">
                <span className="font-medium capitalize">{vh.action?.toLowerCase().replace(/_/g, ' ')}</span> by{' '}
                {personName(vh.performedBy)} · {formatDateTime(vh.timestamp)}
                {vh.notes ? <span className="block text-slate-600 dark:text-slate-400 mt-0.5">“{vh.notes}”</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-4">
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-3">Approval Workflow</h4>
        <WorkflowInstancePanel entityType="DOCUMENT" entityId={doc._id} />
      </div>

      {canTriggerAi && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              AI Analysis — Advisory
            </h4>
            <div className="flex gap-2">
              <button className={btnSecondary} onClick={reprocessAi} disabled={busy || aiLoading}>
                Reprocess
              </button>
              <button className={btnSecondary} onClick={loadAiStatus} disabled={aiLoading}>
                Refresh
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-3">
            Results are advisory only. The final verification decision must be made by an authorized officer.
          </p>

          {aiLoading ? (
            <div className="py-6 flex justify-center">
              <LoadingSpinner message="Loading AI analysis..." />
            </div>
          ) : aiStatus ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">Status</div>
                <div className="font-medium mt-0.5">{aiStatusLabel(aiStatus.aiStatus)}</div>
              </div>
              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">Overall Risk</div>
                <div className="font-medium mt-0.5">
                  <Pill
                    label={aiStatus.verification?.overallRisk || 'LOW'}
                    color={aiStatus.verification?.overallRisk === 'HIGH'
                      ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                      : aiStatus.verification?.overallRisk === 'MEDIUM'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}
                  />
                </div>
              </div>
              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">Recommendation</div>
                <div className="font-medium mt-0.5">{aiStatus.verification?.recommendation || 'MANUAL_REVIEW'}</div>
              </div>
              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">Classification</div>
                <div className="font-medium mt-0.5">{documentTypeLabel(aiStatus.classification?.documentType)}</div>
              </div>

              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">Quality Score</div>
                <div className="font-medium mt-0.5">{aiStatus.quality?.score != null ? `${aiStatus.quality.score}/100` : '-'}</div>
              </div>
              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">OCR Confidence</div>
                <div className="font-medium mt-0.5">{aiStatus.ocr?.confidence != null ? `${Math.round(aiStatus.ocr.confidence * 100)}%` : '-'}</div>
              </div>
              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">Anomaly Score</div>
                <div className="font-medium mt-0.5">{aiStatus.anomaly?.score != null ? aiStatus.anomaly.score : '-'}</div>
              </div>
              <div className="rounded-md bg-white/80 dark:bg-slate-900/60 p-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">Similarity</div>
                <div className="font-medium mt-0.5">
                  {aiStatus.similarity?.score != null ? `${Math.round(aiStatus.similarity.score * 100)}%` : '-'}
                  {aiStatus.similarity?.exactDuplicate ? (
                    <Pill label="exact duplicate" color="bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300" />
                  ) : null}
                </div>
              </div>

              {aiStatus.anomaly?.indicators?.length > 0 && (
                <div className="sm:col-span-2 lg:col-span-4">
                  <div className="text-xs text-slate-600 dark:text-slate-400 mb-1">Anomaly Indicators</div>
                  <ul className="space-y-1">
                    {aiStatus.anomaly.indicators
                      .filter((ind) => ind.type !== 'NONE')
                      .map((ind, i) => (
                        <li key={i} className="text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-medium uppercase">{ind.type}</span>
                          <span className="text-slate-600 dark:text-slate-400"> — {ind.description}</span>
                          <Pill label={ind.severity} color="bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300" />
                        </li>
                      ))}
                  </ul>
                </div>
              )}

              {aiStatus.ocr?.text && (
                <div className="sm:col-span-2 lg:col-span-4">
                  <div className="text-xs text-slate-600 dark:text-slate-400 mb-1">Extracted Text ({aiStatus.ocr.text.length} chars)</div>
                  <pre className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 rounded-md p-3 max-h-48 overflow-y-auto whitespace-pre-wrap">
                    {aiStatus.ocr.text}
                  </pre>
                </div>
              )}

              {aiStatus.verification?.signals?.length > 0 && (
                <div className="sm:col-span-2 lg:col-span-4">
                  <div className="text-xs text-slate-600 dark:text-slate-400 mb-1">Signals</div>
                  <div className="flex flex-wrap gap-2">
                    {aiStatus.verification.signals.map((s, i) => (
                      <span key={i} className="text-xs text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-md px-2 py-1">
                        {s.type}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-sm text-slate-600 dark:text-slate-400 py-2">
              AI analysis is not yet available for this document. Click <span className="font-medium">Run AI Analysis</span> to process it.
            </div>
          )}
        </div>
      )}

      <Modal isOpen={verifyOpen} onClose={() => setVerifyOpen(false)} title="Verification Action">
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Action</label>
            <select value={verifyAction} onChange={(e) => setVerifyAction(e.target.value)} className={inputClass}>
              {(access.canVerify || hasPermission('documents.verify')) && <option value="START_REVIEW">Start Review</option>}
              {(access.canVerify || hasPermission('documents.verify')) && <option value="VERIFY">Verify</option>}
              {access.canReject && <option value="REJECT">Reject</option>}
              {(access.canReject || hasPermission('documents.verify')) && <option value="CORRECTION_REQUIRED">Correction Required</option>}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Notes</label>
            <textarea rows={3} className={inputClass} value={verifyNotes} onChange={(e) => setVerifyNotes(e.target.value)} />
          </div>
          <div className="flex justify-end space-x-3">
            <button className={btnSecondary} onClick={() => setVerifyOpen(false)}>Cancel</button>
            <button className={btnPrimary} onClick={submitVerify} disabled={busy}>Submit</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={editOpen} onClose={() => setEditOpen(false)} title="Edit Document Metadata">
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
            <input className={inputClass} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
            <textarea rows={3} className={inputClass} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Category</label>
            <input className={inputClass} value={editCategory} onChange={(e) => setEditCategory(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Tags</label>
            <input className={inputClass} value={editTags} onChange={(e) => setEditTags(e.target.value)} />
          </div>
          {access.canChangeSensitivity && (
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Sensitivity</label>
              <select value={editSensitivity} onChange={(e) => setEditSensitivity(e.target.value)} className={inputClass}>
                {SENSITIVITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end space-x-3">
            <button className={btnSecondary} onClick={() => setEditOpen(false)}>Cancel</button>
            <button className={btnPrimary} onClick={submitEdit} disabled={busy}>Save</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={versionOpen} onClose={() => setVersionOpen(false)} title="Upload New Version">
        <DocumentUpload
          versionOf={doc._id}
          onUploaded={async () => {
            setVersionOpen(false);
            toast.success('New version created');
            await fetchDoc();
            onChanged?.();
          }}
          onCancel={() => setVersionOpen(false)}
        />
      </Modal>
    </div>
  );
}