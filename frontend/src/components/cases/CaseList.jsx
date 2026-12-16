import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import Table from '../common/Table';
import StatusBadge from '../common/StatusBadge';
import LoadingSpinner from '../common/LoadingSpinner';
import CaseForm from './CaseForm';
import useAuth from '../../hooks/useAuth';
import caseService from '../../services/case.service';
import toast from 'react-hot-toast';
import {
  CASE_TYPE_OPTIONS,
  STATUS_OPTIONS,
  PRIORITY_OPTIONS,
  SENSITIVITY_OPTIONS,
  caseTypeLabel,
  priorityLabel,
  sensitivityLabel,
} from '../../utils/caseOptions';
import {
  FolderOpenIcon,
  ExclamationCircleIcon,
  BoltIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  DocumentMagnifyingGlassIcon,
} from '@heroicons/react/24/outline';

const inputClass =
  'detectra-input rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';

const statTones = {
  indigo: 'border-indigo-500/20 bg-indigo-500/10 text-indigo-400',
  blue: 'border-blue-500/20 bg-blue-500/10 text-blue-400',
  amber: 'border-amber-500/20 bg-amber-500/10 text-amber-400',
  purple: 'border-purple-500/20 bg-purple-500/10 text-purple-400',
  emerald: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400',
  red: 'border-red-500/20 bg-red-500/10 text-red-400',
  rose: 'border-rose-500/20 bg-rose-500/10 text-rose-400',
  green: 'border-green-500/20 bg-green-500/10 text-green-400',
  slate: 'border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-400',
};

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

function priorityBadge(value) {
  const tones = {
    CRITICAL: 'border-red-500/30 bg-red-500/10 text-red-300',
    HIGH: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
    MEDIUM: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
    LOW: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  };
  return tones[value] || tones.MEDIUM;
}

function sensitivityBadge(value) {
  const tones = {
    NORMAL: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
    CONFIDENTIAL: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-300',
    SENSITIVE: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
    HIGHLY_CLASSIFIED: 'border-red-500/30 bg-red-500/10 text-red-300',
  };
  return tones[value] || tones.NORMAL;
}

function Label({ label, cls }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cls}`}>
      {label}
    </span>
  );
}

export default function CaseList() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('cases.create');

  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stats, setStats] = useState({});
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterSensitivity, setFilterSensitivity] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0, page: 1 });
  const [createOpen, setCreateOpen] = useState(false);

  const fetchCases = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit: 15 };
      if (search) params.search = search;
      if (filterStatus) params.status = filterStatus;
      if (filterType) params.type = filterType;
      if (filterPriority) params.priority = filterPriority;
      if (filterSensitivity) params.sensitivity = filterSensitivity;

      const resp = await caseService.getAll(params);
      setCases(resp.data.data.cases || []);
      setPagination(resp.data.data.pagination || {});
    } catch (fetchError) {
      setError(fetchError?.response?.data?.message || 'Failed to load cases. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [search, filterStatus, filterType, filterPriority, filterSensitivity, page]);

  const fetchStats = useCallback(async () => {
    try {
      const resp = await caseService.getStats();
      setStats(resp.data.data || {});
    } catch {
      // stats are non-critical
    }
  }, []);

  useEffect(() => {
    fetchCases();
  }, [fetchCases]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats, cases.length]);

  // Reset to the first page when any filter changes (auto-applies on select change).
  useEffect(() => {
    setPage(1);
  }, [filterStatus, filterType, filterPriority, filterSensitivity]);

  const resetAndFetch = () => {
    setPage(1);
    fetchCases();
  };

  const onCreated = () => {
    toast.success('Case created successfully');
    resetAndFetch();
    fetchStats();
  };

  const statConfig = [
    { label: 'Total Cases', value: stats.total, icon: FolderOpenIcon, tone: 'indigo' },
    { label: 'Open', value: stats.open, icon: ExclamationCircleIcon, tone: 'blue' },
    { label: 'Under Investigation', value: stats.underInvestigation, icon: BoltIcon, tone: 'amber' },
    { label: 'Pending Review', value: stats.pendingReview, icon: ClockIcon, tone: 'purple' },
    { label: 'High Priority', value: stats.highPriority, icon: ExclamationTriangleIcon, tone: 'red' },
    { label: 'Closed', value: stats.closed, icon: CheckCircleIcon, tone: 'green' },
  ];

  const columns = [
    {
      key: 'caseNumber',
      header: 'Case No',
      render: (value, row) => (
        <Link
          to={`/cases/${row._id}`}
          className="font-medium text-cyan-400 hover:text-cyan-300 hover:underline"
        >
          {row.caseNumber || row._id}
        </Link>
      ),
    },
    {
      key: 'title',
      header: 'Title',
      render: (value) => <span className="text-slate-800 dark:text-slate-200">{value}</span>,
    },
    {
      key: 'type',
      header: 'Type',
      cellClassName: 'hidden lg:table-cell',
      headerClassName: 'hidden lg:table-cell',
      render: (value) => <span className="text-slate-600 dark:text-slate-400">{caseTypeLabel(value)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (value) => <StatusBadge status={value} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (value) => <Label label={priorityLabel(value)} cls={priorityBadge(value)} />,
    },
    {
      key: 'sensitivity',
      header: 'Sensitivity',
      cellClassName: 'hidden md:table-cell',
      headerClassName: 'hidden md:table-cell',
      render: (value) => <Label label={sensitivityLabel(value)} cls={sensitivityBadge(value)} />,
    },
    {
      key: 'createdBy',
      header: 'Created By',
      cellClassName: 'hidden xl:table-cell',
      headerClassName: 'hidden xl:table-cell',
      render: (value) => (
        <span className="text-slate-600 dark:text-slate-400">{value?.name || value?.email || '-'}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Created',
      cellClassName: 'hidden md:table-cell',
      headerClassName: 'hidden md:table-cell',
      render: (value) => (
        <span className="text-slate-600 dark:text-slate-400">
          {value ? new Date(value).toLocaleDateString() : '-'}
        </span>
      ),
    },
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
              placeholder="Search title, number, description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && resetAndFetch()}
              className={`${inputClass} w-full pl-9`}
            />
          </div>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className={inputClass}
          >
            <option value="">All Status</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className={inputClass}
          >
            <option value="">All Types</option>
            {CASE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className={inputClass}
          >
            <option value="">All Priorities</option>
            {PRIORITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          <select
            value={filterSensitivity}
            onChange={(e) => setFilterSensitivity(e.target.value)}
            className={inputClass}
          >
            <option value="">All Sensitivity</option>
            {SENSITIVITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          <button
            onClick={resetAndFetch}
            className="px-4 py-2 text-sm border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 rounded-md hover:bg-cyan-500/20 transition-colors"
          >
            Search
          </button>

          {canCreate && (
            <button
              onClick={() => setCreateOpen(true)}
              className="detectra-btn-primary px-4 py-2 text-sm rounded-md text-white inline-flex items-center gap-1.5 font-medium"
            >
              <PlusIcon className="w-4 h-4" aria-hidden="true" />
              New Case
            </button>
          )}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button onClick={fetchCases} className="text-red-200 underline hover:text-slate-900 dark:text-white shrink-0">
            Retry
          </button>
        </div>
      )}

      {/* Results table */}
      <div className="detectra-glass-card rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <p className="text-sm text-slate-700 dark:text-slate-300">
            Case Records
            <span className="text-slate-500 ml-2">
              {pagination.total || 0} total
            </span>
          </p>
          {loading && <LoadingSpinner small />}
        </div>

        {!loading && !error && cases.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <DocumentMagnifyingGlassIcon className="w-10 h-10 text-slate-600 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No cases found. Adjust your filters or create a new case.
            </p>
          </div>
        ) : (
          <Table
            columns={columns}
            data={cases}
            loading={loading}
            emptyMessage="No cases found. Adjust your filters or create a new case."
            pagination={{ currentPage: page, totalPages: pagination.pages || 1 }}
            onPageChange={(p) => setPage(p)}
          />
        )}
      </div>

      <CaseForm open={createOpen} onClose={() => setCreateOpen(false)} onSaved={onCreated} />
    </div>
  );
}