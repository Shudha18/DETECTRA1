import React, { useState, useEffect, useCallback } from 'react';
import Modal from '../common/Modal';
import LoadingSpinner from '../common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import evidenceService from '../../services/evidence.service';
import EvidenceDetail from './EvidenceDetail';
import EvidenceUpload from './EvidenceUpload';
import {
  EVIDENCE_TYPE_OPTIONS,
  EVIDENCE_STATUS_OPTIONS,
  evidenceStatusLabel,
  evidenceTypeLabel,
} from '../../utils/evidenceOptions';
import { sensitivityLabel, SENSITIVITY_OPTIONS, formatDateTime, personName } from '../../utils/caseOptions';
import { formatFileSize } from '../../utils/documentOptions';
import {
  DocumentTextIcon,
  ShieldCheckIcon,
  BeakerIcon,
  LockClosedIcon,
  ClockIcon,
  ArchiveBoxIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  EyeIcon,
  ShieldExclamationIcon,
  DocumentMagnifyingGlassIcon,
} from '@heroicons/react/24/outline';

const inputClass = 'detectra-input rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const btnSecondary =
  'px-3 py-1.5 text-xs border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors disabled:opacity-50';

const statTones = {
  indigo: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-400',
  emerald: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400',
  amber: 'border-amber-500/20 bg-amber-500/10 text-amber-400',
  orange: 'border-orange-500/20 bg-orange-500/10 text-orange-400',
  cyan: 'border-cyan-500/20 bg-cyan-500/10 text-cyan-400',
  slate: 'border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-400',
};

const statusTones = {
  REGISTERED: 'border-blue-500/30 bg-blue-500/10 text-slate-900 dark:text-slate-100',
  IN_CUSTODY: 'border-emerald-500/30 bg-emerald-500/10 text-slate-900 dark:text-slate-100',
  UNDER_EXAMINATION: 'border-amber-500/30 bg-amber-500/10 text-slate-900 dark:text-slate-100',
  TRANSFERRED: 'border-purple-500/30 bg-purple-500/10 text-slate-900 dark:text-slate-100',
  RETURNED: 'border-cyan-500/30 bg-cyan-500/10 text-slate-900 dark:text-slate-100',
  SEALED: 'border-orange-500/30 bg-orange-500/10 text-slate-900 dark:text-slate-100',
  RELEASED: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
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

const integrityTones = {
  INTACT: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  MISMATCH: 'border-red-500/30 bg-red-500/10 text-red-300',
  FILE_MISSING: 'border-red-500/30 bg-red-500/10 text-red-300',
  NOT_CHECKED: 'border-slate-600/50 bg-slate-600/10 text-slate-700 dark:text-slate-300',
};
const integrityTone = (s) => integrityTones[s] || integrityTones.NOT_CHECKED;

function Pill({ label, cls }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

function StatTile({ label, value, icon: Icon, tone }) {
  return (
    <div className="detectra-glass-card rounded-xl p-4 flex items-center gap-3">
      <span className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${statTones[tone]}`}>
        <Icon className="w-5 h-5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-slate-600 dark:text-slate-400 truncate">{label}</p>
        <p className="text-xl font-bold text-slate-900 dark:text-slate-50">{value ?? '-'}</p>
      </div>
    </div>
  );
}

export default function EvidenceList({ caseId }) {
  const { hasPermission } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState({});

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sensFilter, setSensFilter] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [selected, setSelected] = useState(null);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = { page, limit: 10 };
    if (caseId) params.caseId = caseId;
    if (search.trim()) params.search = search.trim();
    if (typeFilter) params.evidenceType = typeFilter;
    if (statusFilter) params.status = statusFilter;
    if (sensFilter) params.sensitivity = sensFilter;
    try {
      const resp = await evidenceService.getAll(params);
      const data = resp.data.data;
      setItems(Array.isArray(data.evidence) ? data.evidence : []);
      setTotal(data.total || 0);
      setTotalPages(data.pagination?.pages || 1);
      setStats((s) => ({ ...s, total: data.total || 0 }));
    } catch (fetchError) {
      setError(fetchError?.response?.data?.message || 'Failed to load evidence. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [page, caseId, search, typeFilter, statusFilter, sensFilter]);

  // RBAC-scoped status breakdown computed from the live backend (limit 1, cheap).
  // Non-critical — a failed stat never blocks the page.
  const fetchStats = useCallback(async () => {
    const buckets = ['IN_CUSTODY', 'UNDER_EXAMINATION', 'SEALED', 'RELEASED', 'ARCHIVED'];
    const results = await Promise.allSettled(
      buckets.map((status) => evidenceService.getAll({ page: 1, limit: 1, status, caseId: caseId || undefined }))
    );
    const next = {};
    results.forEach((r, i) => {
      const key = buckets[i].toLowerCase();
      next[key] = r.status === 'fulfilled' ? (r.value.data.data?.total ?? 0) : null;
    });
    setStats((s) => ({ ...s, ...next }));
  }, [caseId]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats, total]);

  useEffect(() => {
    setPage(1);
  }, [typeFilter, statusFilter, sensFilter]);

  const refresh = () => {
    setPage(1);
    fetchItems();
    fetchStats();
  };

  const onUploaded = () => {
    setUploadOpen(false);
    refresh();
  };

  const statConfig = [
    { label: 'Total Evidence', value: stats.total, icon: DocumentTextIcon, tone: 'indigo' },
    { label: 'In Custody', value: stats.in_custody, icon: ShieldCheckIcon, tone: 'emerald' },
    { label: 'Under Examination', value: stats.under_examination, icon: BeakerIcon, tone: 'amber' },
    { label: 'Sealed', value: stats.sealed, icon: LockClosedIcon, tone: 'orange' },
    { label: 'Released', value: stats.released, icon: ClockIcon, tone: 'cyan' },
    { label: 'Archived', value: stats.archived, icon: ArchiveBoxIcon, tone: 'slate' },
  ];

  return (
    <div className="space-y-5">
      {/* Stats strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {statConfig.map((s) => (
          <StatTile key={s.label} {...s} />
        ))}
      </div>

      {/* Filters + Actions */}
      <div className="detectra-glass-card rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <MagnifyingGlassIcon className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              placeholder="Search title, number, file..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && refresh()}
              className={`${inputClass} w-full pl-9`}
            />
          </div>

          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={inputClass}>
            <option value="">All Types</option>
            {EVIDENCE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
            <option value="">All Statuses</option>
            {EVIDENCE_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          <select value={sensFilter} onChange={(e) => setSensFilter(e.target.value)} className={inputClass}>
            <option value="">All Sensitivity</option>
            {SENSITIVITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          <button
            onClick={refresh}
            className="px-4 py-2 text-sm border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 rounded-md hover:bg-cyan-500/20 transition-colors"
          >
            Search
          </button>

          {(typeFilter || statusFilter || sensFilter || search.trim()) && (
            <button onClick={() => { setSearch(''); setTypeFilter(''); setStatusFilter(''); setSensFilter(''); setPage(1); fetchItems(); }} className={btnSecondary}>
              Clear
            </button>
          )}

          {hasPermission('evidence.create') && (
            <button
              onClick={() => setUploadOpen(true)}
              className="detectra-btn-primary px-4 py-2 text-sm rounded-md text-white inline-flex items-center gap-1.5 font-medium"
            >
              <PlusIcon className="w-4 h-4" aria-hidden="true" />
              Register Evidence
            </button>
          )}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <ShieldExclamationIcon className="w-4 h-4" aria-hidden="true" />
            {error}
          </span>
          <button onClick={fetchItems} className="text-red-200 underline hover:text-slate-900 dark:text-white shrink-0">
            Retry
          </button>
        </div>
      )}

      {/* Results */}
      <div className="detectra-glass-card rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <p className="text-sm text-slate-700 dark:text-slate-300">
            Evidence Records
            <span className="text-slate-500 ml-2">{total} total</span>
            {caseId && <span className="text-slate-500 ml-2">· case scope</span>}
          </p>
          {loading && <LoadingSpinner small />}
        </div>

        {!loading && !error && items.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <DocumentMagnifyingGlassIcon className="w-10 h-10 text-slate-600 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No evidence found. Adjust your filters or register a new evidence item.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-white/60 dark:bg-slate-900/40">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Evidence</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Type</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Case</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Sensitivity</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Integrity</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Custodian</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Size</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Registered</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {items.map((item) => (
                  <tr key={item._id} className="hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3">
                      <button
                        onClick={() => (item.access?.canView !== false ? setSelected(item) : null)}
                        className="text-sm font-medium text-cyan-400 hover:text-cyan-300 hover:underline text-left"
                      >
                        {item.title || item.originalFileName}
                      </button>
                      <p className="text-xs text-slate-500">{item.evidenceNumber}</p>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {evidenceTypeLabel(item.evidenceType)}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {item.case?.caseNumber || '-'}
                    </td>
                    <td className="px-4 py-3">
                      <Pill label={evidenceStatusLabel(item.status)} cls={statusTone(item.status)} />
                    </td>
                    <td className="px-4 py-3">
                      <Pill label={sensitivityLabel(item.sensitivity)} cls={sensTone(item.sensitivity)} />
                    </td>
                    <td className="px-4 py-3">
                      <Pill label={item.integrityStatus || 'NOT_CHECKED'} cls={integrityTone(item.integrityStatus)} />
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {personName(item.currentCustodian) || '-'}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatFileSize(item.fileSize)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(item.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        className={btnSecondary}
                        onClick={() => (item.access?.canView !== false ? setSelected(item) : null)}
                        title="View"
                      >
                        <EyeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Page {page} of {totalPages}
            </p>
            <div className="flex space-x-2">
              <button className={btnSecondary} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </button>
              <button className={btnSecondary} disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <Modal isOpen={uploadOpen} onClose={() => setUploadOpen(false)} title="Register Evidence" size="lg">
        <EvidenceUpload fixedCaseId={caseId || undefined} onUploaded={onUploaded} onCancel={() => setUploadOpen(false)} />
      </Modal>

      {selected && (
        <EvidenceDetail evidenceId={selected._id} onClose={() => setSelected(null)} onChanged={refresh} />
      )}
    </div>
  );
}