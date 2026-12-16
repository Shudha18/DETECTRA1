import React, { useState, useEffect, useCallback } from 'react';
import securityService from '../../services/security.service';
import Card from '../common/Card';
import Table from '../common/Table';
import StatusBadge from '../common/StatusBadge';
import Modal from '../common/Modal';
import LoadingSpinner from '../common/LoadingSpinner';

const severityStyles = {
  LOW: 'bg-blue-100 text-blue-700',
  MEDIUM: 'bg-amber-100 text-amber-700',
  HIGH: 'bg-orange-100 text-orange-700',
  CRITICAL: 'bg-red-100 text-red-700',
};

function SeverityPill({ severity }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${severityStyles[severity] || 'bg-slate-100 text-slate-700'}`}>
      {severity || 'N/A'}
    </span>
  );
}

function formatTime(ts) {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '-';
  }
}

export default function SecurityAlerts() {
  const [alerts, setAlerts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolution, setResolution] = useState('');
  const [acting, setActing] = useState(false);

  const fetchAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page: pagination.page, limit: pagination.limit };
      if (statusFilter) params.status = statusFilter;
      if (severityFilter) params.severity = severityFilter;
      if (typeFilter) params.type = typeFilter;
      const response = await securityService.getAlerts(params);
      setAlerts(response.data.data.alerts);
      setPagination(response.data.data.pagination);
    } catch (err) {
      setAlerts([]);
      setError('Unable to load security alerts. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [pagination.page, pagination.limit, statusFilter, severityFilter, typeFilter]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  const acknowledge = async (id) => {
    setActing(true);
    try {
      await securityService.acknowledgeAlert(id);
      await fetchAlerts();
    } catch (err) {
      // action failed, list still valid
    } finally {
      setActing(false);
    }
  };

  const submitResolve = async () => {
    if (!resolveTarget || !resolution.trim()) return;
    setActing(true);
    try {
      await securityService.resolveAlert(resolveTarget._id, resolution.trim());
      setResolveTarget(null);
      setResolution('');
      await fetchAlerts();
    } catch (err) {
      // action failed, list still valid
    } finally {
      setActing(false);
    }
  };

  const columns = [
    { key: 'alertId', header: 'Alert' },
    {
      key: 'type',
      header: 'Type',
      render: (value) => value?.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) || '-',
    },
    {
      key: 'severity',
      header: 'Severity',
      render: (value) => <SeverityPill severity={value} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (value) => <StatusBadge status={value} />,
    },
    {
      key: 'actorEmail',
      header: 'Actor',
      render: (value, row) => value || row.actorId?.name || row.actorId?.email || '-',
    },
    {
      key: 'relatedEventIds',
      header: 'Events',
      render: (value) => (Array.isArray(value) ? value.length : 0),
    },
    {
      key: 'createdAt',
      header: 'Created',
      render: (value) => formatTime(value),
    },
    {
      key: '_id',
      header: 'Actions',
      render: (value, row) => (
        <div className="flex space-x-2">
          {['OPEN']?.includes(row.status) && (
            <button
              onClick={() => acknowledge(value)}
              disabled={acting}
              className="px-2.5 py-1 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-50"
            >
              Acknowledge
            </button>
          )}
          {['OPEN', 'ACKNOWLEDGED'].includes(row.status) && (
            <button
              onClick={() => { setResolveTarget(row); setResolution(''); }}
              disabled={acting}
              className="px-2.5 py-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded disabled:opacity-50"
            >
              Resolve
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <Card
        title="Security Alerts"
        subtitle="Automated alerts for repeated login failures, unauthorized access and audit integrity failures"
        actions={
          <div className="flex flex-wrap gap-2">
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPagination((p) => ({ ...p, page: 1 })); }}
              className="px-3 py-1.5 border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white text-sm"
            >
              <option value="">All statuses</option>
              <option value="OPEN">Open</option>
              <option value="ACKNOWLEDGED">Acknowledged</option>
              <option value="INVESTIGATING">Investigating</option>
              <option value="RESOLVED">Resolved</option>
              <option value="FALSE_POSITIVE">False positive</option>
            </select>
            <select
              value={severityFilter}
              onChange={(e) => { setSeverityFilter(e.target.value); setPagination((p) => ({ ...p, page: 1 })); }}
              className="px-3 py-1.5 border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white text-sm"
            >
              <option value="">All severities</option>
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => { setTypeFilter(e.target.value); setPagination((p) => ({ ...p, page: 1 })); }}
              className="px-3 py-1.5 border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white text-sm"
            >
              <option value="">All types</option>
              <option value="REPEATED_LOGIN_FAILURES">Repeated login failures</option>
              <option value="UNAUTHORIZED_ACCESS">Unauthorized access</option>
              <option value="INTEGRITY_FAILURE">Integrity failure</option>
            </select>
          </div>
        }
      >
        {error ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
            <button
              onClick={fetchAlerts}
              className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
            >
              Retry
            </button>
          </div>
        ) : (
          <Table
            columns={columns}
            data={alerts}
            loading={loading}
            emptyMessage="No security alerts found"
            pagination={{
              currentPage: pagination.page,
              totalPages: pagination.pages,
            }}
            onPageChange={(page) => setPagination((p) => ({ ...p, page }))}
          />
        )}
      </Card>

      <Modal
        isOpen={!!resolveTarget}
        onClose={() => setResolveTarget(null)}
        title={`Resolve alert ${resolveTarget?.alertId || ''}`}
        actions={
          <>
            <button
              onClick={() => setResolveTarget(null)}
              className="px-3 py-1.5 text-sm border border-gray-300 dark:border-slate-600 rounded-lg dark:text-white"
            >
              Cancel
            </button>
            <button
              onClick={submitResolve}
              disabled={acting || !resolution.trim()}
              className="px-3 py-1.5 text-sm bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg disabled:opacity-50"
            >
              {acting ? <LoadingSpinner small message="" /> : 'Resolve'}
            </button>
          </>
        }
      >
        <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
          Resolution note
        </label>
        <textarea
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
          rows={3}
          placeholder="Describe how this alert was handled. Use 'false positive' to mark it as a false positive."
          className="w-full px-4 py-2 border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white text-sm"
        />
      </Modal>
    </>
  );
}
