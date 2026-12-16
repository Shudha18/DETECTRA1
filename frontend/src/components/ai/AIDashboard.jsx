import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { CpuChipIcon, ArrowPathIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import AIAssistant from './AIAssistant';
import documentService from '../../services/document.service';
import useAiServiceStatus from '../../hooks/useAiServiceStatus';
import { aiStatusLabel } from '../../utils/documentOptions';
import { sensitivityLabel } from '../../utils/caseOptions';
import { describeApiError } from '../../utils/requestErrors';

const STATUS_META = {
  online: {
    dot: 'bg-emerald-400',
    text: 'text-emerald-300',
    border: 'border-emerald-500/30',
    message: 'The AI service is available. Intelligent ranking, assistant responses and document AI processing are operational.',
  },
  degraded: {
    dot: 'bg-amber-400',
    text: 'text-amber-300',
    border: 'border-amber-500/30',
    message: 'The AI service is degraded. Some intelligent features may fall back to local processing until it recovers.',
  },
  offline: {
    dot: 'bg-red-400',
    text: 'text-red-300',
    border: 'border-red-500/30',
    message: 'The AI service is currently unavailable. Intelligent search and assistant responses fall back to local keyword analysis. Document AI processing is unavailable until the AI service is running.',
  },
  unknown: {
    dot: 'bg-slate-500',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-300 dark:border-slate-700',
    message: 'Checking AI service availability...',
  },
};

const STATUS_LABEL = { online: 'Available', degraded: 'Degraded', offline: 'Unavailable', unknown: 'Checking' };

const AI_STATUS_COLORS = {
  COMPLETED: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/40',
  PROCESSING: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/40',
  QUEUED: 'bg-sky-500/10 text-sky-300 border-sky-500/40',
  OCR_COMPLETED: 'bg-violet-500/10 text-violet-300 border-violet-500/40',
  CLASSIFIED: 'bg-violet-500/10 text-violet-300 border-violet-500/40',
  ANALYZED: 'bg-violet-500/10 text-violet-300 border-violet-500/40',
  FAILED: 'bg-red-500/10 text-red-300 border-red-500/40',
};

const AI_STATUS_COLOR = (status) => AI_STATUS_COLORS[status] || 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600/40';

export default function AIDashboard() {
  const { state: aiState, checking: aiChecking, check } = useAiServiceStatus();
  const [documents, setDocuments] = useState([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsError, setDocsError] = useState(null);

  const loadDocuments = useCallback(async () => {
    setDocsLoading(true);
    setDocsError(null);
    try {
      const resp = await documentService.getAll({ limit: 10 });
      const data = resp.data.data;
      setDocuments(Array.isArray(data?.documents) ? data.documents : []);
    } catch (error) {
      setDocsError(describeApiError(error, 'Unable to load intelligence data'));
      setDocuments([]);
    } finally {
      setDocsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  const meta = STATUS_META[aiState] || STATUS_META.unknown;

  return (
    <div className="space-y-4">
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border bg-white/70 dark:bg-slate-900/50 px-5 py-4 backdrop-blur-sm ${meta.border}`}>
        <span className={`relative flex h-2.5 w-2.5 flex-shrink-0 ${aiChecking ? 'animate-pulse' : ''}`}>
          <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${meta.dot}`} />
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${meta.dot}`} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <CpuChipIcon className="h-4 w-4 text-slate-600 dark:text-slate-400" />
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">AI Service — <span className={meta.text}>{STATUS_LABEL[aiState]}</span></span>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{meta.message}</p>
        </div>
        <button
          type="button"
          onClick={check}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 transition-colors"
        >
          <ArrowPathIcon className="h-3.5 w-3.5" /> Recheck
        </button>
      </div>

      <div className="detectra-glass-card rounded-2xl p-4">
        <div className="h-[34rem] lg:h-[38rem]">
          <AIAssistant />
        </div>
      </div>

      <div className="detectra-glass-card rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800/80 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <DocumentTextIcon className="h-5 w-5 text-indigo-300" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Document AI Analysis</h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              AI processing status for your authorized documents. Analysis is advisory and requires human verification.
            </p>
          </div>
          <button
            type="button"
            onClick={loadDocuments}
            disabled={docsLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            <ArrowPathIcon className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {docsLoading ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">Loading intelligence records...</div>
        ) : docsError ? (
          <div className="px-5 py-10 text-center" role="alert">
            <p className="text-sm font-medium text-red-300">Unable to load intelligence data.</p>
            <p className="mt-1 text-xs text-slate-500">{docsError}</p>
            <button
              type="button"
              onClick={loadDocuments}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 transition-colors"
            >
              Retry
            </button>
          </div>
        ) : documents.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No authorized intelligence records found.</p>
            <p className="mt-1 text-xs text-slate-500">When documents are available to you, their AI processing status appears here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800/70 text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Document</th>
                  <th className="px-4 py-3">Sensitivity</th>
                  <th className="px-4 py-3">AI Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {documents.map((doc) => (
                  <tr key={doc._id} className="hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-3">
                      {doc.caseId ? (
                        <Link to={`/cases/${doc.caseId}`} className="font-medium text-slate-800 dark:text-slate-200 hover:text-sky-300">
                          {doc.documentNumber || doc._id}
                        </Link>
                      ) : (
                        <span className="font-medium text-slate-800 dark:text-slate-200">{doc.documentNumber || doc._id}</span>
                      )}
                      {doc.title && <span className="block truncate max-w-[28rem] text-xs text-slate-500">{doc.title}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {sensitivityLabel(doc.sensitivity)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${AI_STATUS_COLOR(doc.aiStatus)}`}>
                        {aiStatusLabel(doc.aiStatus)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}