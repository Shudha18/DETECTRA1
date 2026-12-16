import React from 'react';
import { Link } from 'react-router-dom';
import {
  FolderOpenIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
  BellAlertIcon,
  ArrowRightIcon,
} from '@heroicons/react/24/outline';

export const SOURCE_META = {
  CASE: {
    label: 'Case',
    icon: FolderOpenIcon,
    accent: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    route: (r) => `/cases/${r.sourceId}`,
  },
  DOCUMENT: {
    label: 'Document',
    icon: DocumentTextIcon,
    accent: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30',
    route: (r) => (r.caseId ? `/cases/${r.caseId}` : '/documents'),
  },
  EVIDENCE: {
    label: 'Evidence',
    icon: ShieldCheckIcon,
    accent: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    route: (r) => (r.caseId ? `/cases/${r.caseId}` : '/evidence'),
  },
  EMERGENCY: {
    label: 'Emergency',
    icon: BellAlertIcon,
    accent: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    route: (r) => (r.eventId ? `/safety/emergency/${r.eventId}` : '/safety'),
  },
  UNKNOWN: {
    label: 'Record',
    icon: DocumentTextIcon,
    accent: 'text-slate-600 dark:text-slate-400 bg-slate-500/10 border-slate-500/30',
    route: () => null,
  },
};

export function sourceMeta(result) {
  return SOURCE_META[result?.sourceType] || SOURCE_META.UNKNOWN;
}

export function sourceLink(result) {
  return sourceMeta(result).route(result);
}

const SENSITIVITY_STYLES = {
  NORMAL: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600/40',
  CONFIDENTIAL: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/40',
  SENSITIVE: 'bg-amber-500/10 text-amber-300 border-amber-500/40',
  HIGHLY_CLASSIFIED: 'bg-red-500/10 text-red-300 border-red-500/40',
};

export function sensitivityPill(result) {
  const s = result?.sensitivity;
  if (!s || s === 'NORMAL') return null;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${SENSITIVITY_STYLES[s] || SENSITIVITY_STYLES.CONFIDENTIAL}`}>
      {s}
    </span>
  );
}

export function ResultCard({ result }) {
  const meta = sourceMeta(result);
  const Icon = meta.icon;
  const href = sourceLink(result);

  const card = (
    <div className="detectra-glass-card rounded-xl p-4 transition-colors hover:border-slate-300 dark:border-slate-700">
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border ${meta.accent}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${meta.accent}`}>
              {meta.label}
            </span>
            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{result.title}</span>
          </div>
          <p className="mt-1.5 line-clamp-3 text-sm text-slate-600 dark:text-slate-400">{result.snippet}</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {sensitivityPill(result)}
            <span className="text-xs text-slate-500">{result.matchedBy || 'MATCHED'}</span>
            <span className="text-xs text-slate-500">Relevance {(Number(result.score) || 0).toFixed(2)}</span>
            {href && (
              <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300">
                View <ArrowRightIcon className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (!href) return card;
  return <Link to={href} className="block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">{card}</Link>;
}

export default function SearchResults({ results = [], loading = false }) {
  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="detectra-glass-card rounded-xl p-4 animate-pulse">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-lg bg-slate-100 dark:bg-slate-800" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-1/3 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!results.length) return null;

  return (
    <div className="space-y-3">
      {results.map((result) => (
        <ResultCard key={result.chunkId || result.sourceId} result={result} />
      ))}
    </div>
  );
}