import React, { useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import useAuth from '../../hooks/useAuth';
import documentService from '../../services/document.service';
import DocumentViewer from './DocumentViewer';
import {
  documentStatusLabel,
  documentTypeLabel,
  formatFileSize,
} from '../../utils/documentOptions';
import { sensitivityLabel, formatDateTime } from '../../utils/caseOptions';
import {
  DocumentTextIcon,
  ArrowDownTrayIcon,
  EyeIcon,
  ArchiveBoxIcon,
  PhotoIcon,
  DocumentMagnifyingGlassIcon,
} from '@heroicons/react/24/outline';

const statusTones = {
  UPLOADED: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  PROCESSING: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  AI_PROCESSED: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  PENDING_REVIEW: 'border-purple-500/30 bg-purple-500/10 text-purple-300',
  VERIFIED: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  REJECTED: 'border-red-500/30 bg-red-500/10 text-red-300',
  CORRECTION_REQUIRED: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  ARCHIVED: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
};
const statusTone = (s) => statusTones[s] || statusTones.ARCHIVED;

const sensTones = {
  NORMAL: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  CONFIDENTIAL: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-300',
  SENSITIVE: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  HIGHLY_CLASSIFIED: 'border-red-500/30 bg-red-500/10 text-red-300',
};
const sensTone = (s) => sensTones[s] || sensTones.NORMAL;

function Pill({ label, cls, title }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  );
}

// Derive a short format label from the MIME type so any uploaded file
// type (PNG, PDF, DOCX, MP4, ...) shows the same consistent badge.
function formatBadge(mimeType) {
  if (!mimeType) return 'FILE';
  const parts = String(mimeType).split('/');
  const ext = parts[1] ? parts[1].toUpperCase() : 'FILE';
  if (ext === 'VND.OPENXMLFORMATS-OFFICEDOCUMENT.WORDPROCESSINGML.DOCUMENT') return 'DOCX';
  return ext.length > 6 ? ext.slice(0, 6) : ext;
}

function useTypedBlob() {
  return (data, fallbackType) => {
    if (data instanceof Blob) {
      return data.type ? data : new Blob([data], { type: fallbackType || 'application/octet-stream' });
    }
    return new Blob([data], { type: fallbackType || 'application/octet-stream' });
  };
}

/**
 * Consistent row-format document list shared by every dashboard so uploaded
 * files of any type (PNG, JPEG, PDF, DOC, ...) render with identical quality.
 */
export default function DocumentRowTable({
  documents = [],
  onChanged,
  showCase = true,
  limit = 10,
  emptyMessage = 'No documents found',
}) {
  const { hasPermission } = useAuth();
  const toTypedBlob = useTypedBlob();
  const [viewerDoc, setViewerDoc] = useState(null);

  const rows = documents.slice(0, limit);

  const doDownload = async (doc) => {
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

  const doArchive = async (doc) => {
    try {
      await documentService.archive(doc._id);
      toast.success('Document archived');
      onChanged?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Archive failed');
    }
  };

  if (rows.length === 0) {
    return (
      <div className="py-8 px-6 text-center">
        <DocumentMagnifyingGlassIcon className="w-9 h-9 text-slate-600 mx-auto mb-2" aria-hidden="true" />
        <p className="text-xs text-slate-600 dark:text-slate-400">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800/60">
              <th className="py-2 pr-3 font-semibold">Document</th>
              <th className="py-2 pr-3 font-semibold">Format</th>
              <th className="py-2 pr-3 font-semibold">Type</th>
              {showCase && <th className="py-2 pr-3 font-semibold">Case</th>}
              <th className="py-2 pr-3 font-semibold">Status</th>
              <th className="py-2 pr-3 font-semibold">Sensitivity</th>
              <th className="py-2 pr-3 font-semibold">Size</th>
              <th className="py-2 pr-3 font-semibold hidden sm:table-cell">Uploaded</th>
              <th className="py-2 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((doc) => {
              const isImage = String(doc.mimeType || '').startsWith('image/');
              const canDownload = doc.access ? doc.access.canDownload : hasPermission('documents.download');
              const canArchive = doc.access ? doc.access.canArchive : hasPermission('documents.archive');
              return (
                <tr key={doc._id} className="border-b border-slate-800/40 hover:bg-white/60 dark:bg-slate-900/40 transition-colors">
                  <td className="py-2.5 pr-3">
                    <button
                      onClick={() => setViewerDoc(doc)}
                      className="text-cyan-300 hover:text-cyan-200 font-medium hover:underline text-left"
                      title="View document"
                    >
                      {doc.title || doc.originalFileName}
                    </button>
                    <p className="text-slate-500">{doc.documentNumber}</p>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {isImage ? (
                        <PhotoIcon className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                      ) : (
                        <DocumentTextIcon className="w-4 h-4 text-slate-500" aria-hidden="true" />
                      )}
                      <span className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-[10px] tracking-wide">
                        {formatBadge(doc.mimeType)}
                      </span>
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {documentTypeLabel(doc.documentType)}
                  </td>
                  {showCase && (
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {(doc.case && doc.case.caseNumber) || (doc.caseId && doc.caseId.caseNumber) || '-'}
                    </td>
                  )}
                  <td className="py-2.5 pr-3">
                    <Pill label={documentStatusLabel(doc.status)} cls={statusTone(doc.status)} />
                  </td>
                  <td className="py-2.5 pr-3">
                    <Pill label={sensitivityLabel(doc.sensitivity)} cls={sensTone(doc.sensitivity)} />
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {formatFileSize(doc.fileSize)}
                  </td>
                  <td className="py-2.5 pr-3 hidden sm:table-cell text-slate-500 whitespace-nowrap">
                    {formatDateTime(doc.uploadedAt || doc.createdAt)}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1.5">
                      <button
                        className="px-2 py-1 border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors"
                        onClick={() => setViewerDoc(doc)}
                        title="View"
                      >
                        <EyeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {canDownload && (
                        <button
                          className="px-2 py-1 border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors"
                          onClick={() => doDownload(doc)}
                          title="Download"
                        >
                          <ArrowDownTrayIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {canArchive && doc.status !== 'ARCHIVED' && (
                        <button
                          className="px-2 py-1 border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors"
                          onClick={() => doArchive(doc)}
                          title="Archive"
                        >
                          <ArchiveBoxIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {viewerDoc && (
        <Modal isOpen onClose={() => setViewerDoc(null)} title="Document" size="xl">
          <DocumentViewer documentId={viewerDoc._id} onClose={() => setViewerDoc(null)} onChanged={onChanged} />
        </Modal>
      )}
    </>
  );
}