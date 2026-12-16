import React, { useState, useCallback, useEffect } from 'react';
import { MagnifyingGlassIcon, AdjustmentsHorizontalIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { search as searchAPI } from '../services/aiSearch.service';
import caseService from '../services/case.service';
import useAiServiceStatus from '../hooks/useAiServiceStatus';
import SearchResults from '../components/ai/SearchResults';
import { describeApiError } from '../utils/requestErrors';

const SEARCH_MODES = [
  { value: 'HYBRID', label: 'Hybrid', hint: 'Best overall' },
  { value: 'KEYWORD', label: 'Keyword', hint: 'Exact terms' },
  { value: 'SEMANTIC', label: 'Semantic', hint: 'Meaning-based' },
];

const SOURCE_TYPES = [
  { value: '', label: 'All Sources' },
  { value: 'CASE', label: 'Cases' },
  { value: 'DOCUMENT', label: 'Documents' },
  { value: 'EVIDENCE', label: 'Evidence' },
  { value: 'EMERGENCY', label: 'Emergency' },
];

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder-slate-400 dark:placeholder-slate-500';
const BTN_PRIMARY =
  'inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-indigo-500/30 transition-colors';
const BTN_SECONDARY =
  'px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-50 transition-colors';

function FilterChip({ label, onClear }) {
  return (
    <span className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 rounded-md">
      {label}
      <button type="button" onClick={onClear} className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:text-white" aria-label={`Remove ${label} filter`}>
        <XMarkIcon className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

export default function SearchPage() {
  const { state: aiState, checking: aiChecking } = useAiServiceStatus();
  const [cases, setCases] = useState([]);

  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('HYBRID');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState({ sourceType: '', caseId: '', dateFrom: '', dateTo: '' });
  const [filters, setFilters] = useState({ sourceType: '', caseId: '', dateFrom: '', dateTo: '' });

  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [searched, setSearched] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');

  useEffect(() => {
    caseService
      .getAll({ limit: 500, includeClosed: true })
      .then((r) => setCases(Array.isArray(r.data.data?.cases) ? r.data.data.cases : []))
      .catch(() => setCases([]));
  }, []);

  const runSearch = useCallback(async (filtersToApply, text, pageNum = 1) => {
    const trimmed = (text || '').trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const payload = { query: trimmed, mode, page: pageNum, limit: 10 };
      if (filtersToApply.sourceType) payload.sourceType = filtersToApply.sourceType;
      if (filtersToApply.caseId) payload.caseId = filtersToApply.caseId;
      if (filtersToApply.dateFrom) payload.dateFrom = filtersToApply.dateFrom;
      if (filtersToApply.dateTo) payload.dateTo = `${filtersToApply.dateTo}T23:59:59.999`;

      const response = await searchAPI(payload.query, payload);
      const data = response.data || response;
      setResults(data.results || []);
      setTotal(data.total || 0);
      setPage(data.page || pageNum);
      setSearched(true);
      setSearchedQuery(trimmed);
    } catch (err) {
      setError(describeApiError(err, 'Search failed'));
      setResults([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  const handleSubmit = (e) => {
    e.preventDefault();
    runSearch(filters, query, 1);
  };

  const applyFilters = () => {
    setFilters(draft);
    setFiltersOpen(false);
    if (query.trim()) runSearch(draft, query, 1);
  };

  const clearFilters = () => {
    const empty = { sourceType: '', caseId: '', dateFrom: '', dateTo: '' };
    setDraft(empty);
    setFilters(empty);
    if (query.trim()) runSearch(empty, query, 1);
  };

  const removeFilter = (key) => {
    const next = { ...filters, [key]: '' };
    setFilters(next);
    setDraft(next);
    if (query.trim()) runSearch(next, query, 1);
  };

  const runFromSuggestion = (text) => {
    const empty = { sourceType: '', caseId: '', dateFrom: '', dateTo: '' };
    setQuery(text);
    setFilters(empty);
    setDraft(empty);
    runSearch(empty, text, 1);
  };

  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const sourceLabel = SOURCE_TYPES.find((s) => s.value === filters.sourceType)?.label || 'All Sources';
  const caseLabel = cases.find((c) => String(c._id) === String(filters.caseId));
  const totalPages = Math.max(1, Math.ceil(total / 10));
  const aiDown = !aiChecking && (aiState === 'offline' || aiState === 'degraded');

  const exportResults = () => {
    if (!results.length) return;
    const header = ['title', 'sourceType', 'sensitivity', 'score', 'matchedBy', 'caseId', 'sourceId', 'snippet'];
    const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""').replace(/\n/g, ' ')}"`;
    const rows = results.map((r) => [
      r.title, r.sourceType, r.sensitivity, r.score, r.matchedBy, r.caseId, r.sourceId, r.snippet,
    ].map(esc).join(','));
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `intelligence-search-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const suggestions = [
    'fraud ring',
    'suspect statement',
    'bank account',
    'uploaded documents',
  ];

  return (
    <div className="relative">
      <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" />
      <div className="detectra-grid-bg absolute inset-0" />
      <div className="pointer-events-none absolute -top-32 right-0 h-72 w-[36rem] rounded-full bg-indigo-600/10 blur-3xl" />

      <div className="relative z-10 mx-auto max-w-5xl px-2">
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50 px-6 py-5 mb-6 backdrop-blur-sm">
          <div className="pointer-events-none absolute inset-0 detectra-grid-bg opacity-40" />
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold bg-gradient-to-br from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
                Intelligence Search
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Search authorized cases, documents, evidence, OCR records, timelines and investigation intelligence.
              </p>
            </div>
            <span className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
              AI-assisted · Audited · Advisory
            </span>
          </div>
        </div>

        {aiDown && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-300">
            <span>
              The AI service is currently unavailable. Results are ranked locally using keyword analysis and remain
              limited to records you are authorized to view.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mb-4">
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-3 py-1.5 backdrop-blur-sm focus-within:ring-2 focus-within:ring-indigo-500">
            <MagnifyingGlassIcon className="h-5 w-5 flex-shrink-0 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('');
              }}
              placeholder="Search case numbers, names, documents, evidence, locations..."
              className="flex-1 bg-transparent px-2 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
              maxLength={500}
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="p-1 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200" aria-label="Clear query">
                <XMarkIcon className="h-4 w-4" />
              </button>
            )}
            <button type="submit" disabled={loading || !query.trim()} className={BTN_PRIMARY}>
              {loading ? 'Searching...' : 'Search'}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Mode</span>
            <div className="flex gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 p-1">
              {SEARCH_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  title={m.hint}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    mode === m.value
                      ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                activeFilterCount > 0
                  ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800'
              }`}
            >
              <AdjustmentsHorizontalIcon className="h-4 w-4" />
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>

            {activeFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                {filters.sourceType && (
                  <FilterChip label={sourceLabel} onClear={() => removeFilter('sourceType')} />
                )}
                {filters.caseId && caseLabel && (
                  <FilterChip label={caseLabel.caseNumber || 'Case'} onClear={() => removeFilter('caseId')} />
                )}
                {filters.dateFrom && <FilterChip label={`From ${filters.dateFrom}`} onClear={() => removeFilter('dateFrom')} />}
                {filters.dateTo && <FilterChip label={`To ${filters.dateTo}`} onClear={() => removeFilter('dateTo')} />}
                <button type="button" onClick={clearFilters} className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 px-1">
                  Clear all
                </button>
              </div>
            )}
          </div>
        </form>

        {filtersOpen && (
          <div className="detectra-glass-card rounded-2xl p-5 mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Source Type</label>
                <select value={draft.sourceType} onChange={(e) => setDraft((p) => ({ ...p, sourceType: e.target.value }))} className={INPUT_CLASS}>
                  {SOURCE_TYPES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Case</label>
                <select value={draft.caseId} onChange={(e) => setDraft((p) => ({ ...p, caseId: e.target.value }))} className={INPUT_CLASS}>
                  <option value="">All Cases</option>
                  {cases.map((c) => (
                    <option key={c._id} value={c._id}>
                      {(c.caseNumber || 'Case') + (c.title ? ` — ${c.title}` : '')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">From</label>
                <input type="date" value={draft.dateFrom} onChange={(e) => setDraft((p) => ({ ...p, dateFrom: e.target.value }))} className={INPUT_CLASS} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">To</label>
                <input type="date" value={draft.dateTo} onChange={(e) => setDraft((p) => ({ ...p, dateTo: e.target.value }))} className={INPUT_CLASS} />
              </div>
            </div>
            <div className="mt-4 flex gap-2 justify-end">
              <button type="button" className={BTN_SECONDARY} onClick={clearFilters}>
                Clear
              </button>
              <button type="button" className={BTN_PRIMARY} onClick={applyFilters}>
                Apply Filters
              </button>
            </div>
          </div>
        )}

        {error ? (
          <div className="detectra-glass-card rounded-2xl px-5 py-10 text-center" role="alert">
            <div className="text-lg font-semibold text-red-300">Unable to load intelligence data.</div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{error}</p>
            <div className="mt-4 flex justify-center gap-2">
              <button className={BTN_SECONDARY} onClick={() => runSearch(filters, query, page)}>
                Retry
              </button>
            </div>
          </div>
        ) : loading ? (
          <SearchResults loading />
        ) : searched && results.length === 0 ? (
          <div className="detectra-glass-card rounded-2xl px-5 py-12 text-center">
            <MagnifyingGlassIcon className="mx-auto h-10 w-10 text-slate-700" />
            <div className="mt-3 text-lg font-semibold text-slate-800 dark:text-slate-200">No matching authorized results.</div>
            <p className="mt-1 text-sm text-slate-500">
              Try adjusting your keywords or filters. Only records you are authorized to view are searched.
            </p>
          </div>
        ) : searched ? (
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                <span className="font-medium text-slate-800 dark:text-slate-200">{total}</span> authorized result(s) found for{' '}
                <span className="text-slate-800 dark:text-slate-200">“{searchedQuery}”</span> · {SEARCH_MODES.find((m) => m.value === mode)?.label} · {sourceLabel}
              </p>
              {results.length > 0 && (
                <button type="button" className={BTN_SECONDARY} onClick={exportResults}>
                  Export CSV
                </button>
              )}
            </div>
            {results.length > 0 && <SearchResults results={results} />}
            {totalPages > 1 && (
              <div className="mt-5 flex items-center justify-center gap-3">
                <button className={BTN_SECONDARY} onClick={() => runSearch(filters, query, page - 1)} disabled={page <= 1}>
                  Previous
                </button>
                <span className="text-sm text-slate-600 dark:text-slate-400">
                  Page {page} of {totalPages}
                </span>
                <button className={BTN_SECONDARY} onClick={() => runSearch(filters, query, page + 1)} disabled={page >= totalPages}>
                  Next
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="detectra-glass-card rounded-2xl px-5 py-10">
            <p className="text-sm text-slate-600 dark:text-slate-400 text-center">
              Enter keywords above to search your authorized intelligence records, or try a suggestion:
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => runFromSuggestion(s)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-4 py-3">
          <p className="text-xs text-slate-500">
            AI-assisted search is advisory only. Results are limited to records you are authorized to view, and all
            searches are audited. Verify findings with official sources before acting.
          </p>
        </div>
      </div>
    </div>
  );
}