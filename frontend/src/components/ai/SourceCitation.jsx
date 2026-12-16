import React from 'react';

const TYPE_ICONS = {
  CASE: '📁',
  DOCUMENT: '📄',
  EVIDENCE: '🔍',
  EMERGENCY: '🚨',
};

const TYPE_COLORS = {
  CASE: 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300',
  DOCUMENT: 'bg-green-100 dark:bg-green-900 text-green-700 dark:text-green-300',
  EVIDENCE: 'bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300',
  EMERGENCY: 'bg-red-100 dark:bg-red-900 text-red-700 dark:text-red-300',
};

function getSourceLink(source) {
  switch (source.sourceType) {
    case 'CASE': return `/cases/${source.sourceId}`;
    case 'DOCUMENT': return `/documents/${source.sourceId}`;
    case 'EVIDENCE': return `/evidence/${source.sourceId}`;
    default: return '#';
  }
}

export default function SourceCitation({ sources = [] }) {
  if (!sources.length) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {sources.map((src, idx) => (
        <a
          key={idx}
          href={getSourceLink(src)}
          className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-full hover:opacity-80 transition-opacity ${TYPE_COLORS[src.sourceType] || 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}
        >
          <span>{TYPE_ICONS[src.sourceType] || '📎'}</span>
          <span className="font-medium">{src.title || src.sourceType}</span>
          {src.score != null && (
            <span className="opacity-60 ml-1">{src.score.toFixed(2)}</span>
          )}
        </a>
      ))}
    </div>
  );
}
