import React, { useState, useEffect, useCallback } from 'react';
import auditService from '../../services/audit.service';
import LoadingSpinner from '../common/LoadingSpinner';

const actionStyles = {
  USER_CREATED: 'bg-emerald-100 text-emerald-800',
  USER_UPDATED: 'bg-blue-100 text-blue-800',
  ROLE_CHANGED: 'bg-purple-100 text-purple-800',
  USER_ACTIVATED: 'bg-green-100 text-green-800',
  USER_DEACTIVATED: 'bg-red-100 text-red-800',
  PERMISSION_CHANGED: 'bg-indigo-100 text-indigo-800',
  USER_LOGIN: 'bg-teal-100 text-teal-800',
  LOGIN_FAILED: 'bg-red-100 text-red-800',
  PASSWORD_CHANGED: 'bg-amber-100 text-amber-800',
  MFA_ENABLED: 'bg-pink-100 text-pink-800',
};

function formatAction(action) {
  return (action || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatTime(ts) {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '-';
  }
}

export default function AuditLog({ limit = 10, showFilters = false }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0, page: 1 });

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit };
      if (actionFilter) params.action = actionFilter;
      const response = await auditService.getLogs(params);
      setLogs(response.data.data.logs);
      setPagination(response.data.data.pagination);
    } catch (error) {
      // ignore; display empty state
    } finally {
      setLoading(false);
    }
  }, [page, limit, actionFilter]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700">
      {showFilters && (
        <div className="px-6 py-4 border-b border-gray-200 dark:border-slate-700">
          <select
            value={actionFilter}
            onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}
            className="w-full sm:w-auto px-4 py-2 border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white text-sm"
          >
            <option value="">All actions</option>
            {['USER_CREATED', 'USER_UPDATED', 'ROLE_CHANGED', 'USER_ACTIVATED', 'USER_DEACTIVATED', 'PERMISSION_CHANGED', 'USER_LOGIN', 'LOGIN_FAILED'].map((a) => (
              <option key={a} value={a}>{formatAction(a)}</option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <LoadingSpinner message="Loading audit logs..." />
      ) : logs.length === 0 ? (
        <div className="p-10 text-center text-gray-500 dark:text-slate-400 text-sm">No audit events found</div>
      ) : (
        <div className="divide-y divide-gray-100 dark:divide-slate-700">
          {logs.map((log) => {
            const target = log.details?.email || log.targetId || '-';
            const requestor = log.performedBy?.name || log.performedBy?.email || 'System';
            return (
              <div key={log._id} className="px-6 py-4 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${actionStyles[log.action] || 'bg-slate-100 text-slate-800'}`}>
                      {formatAction(log.action)}
                    </span>
                    <span className="text-sm text-gray-600 dark:text-slate-300">{target}</span>
                  </div>
                  {log.details && Object.keys(log.details).length > 0 && (
                    <p className="mt-1 text-xs text-gray-400 dark:text-slate-500">
                      {Object.entries(log.details)
                        .filter(([k]) => !['email'].includes(k))
                        .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
                        .join(' · ')}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-gray-400 dark:text-slate-500">
                    by {requestor} · {formatTime(log.timestamp)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pagination.pages > 1 && (
        <div className="px-6 py-4 border-t border-gray-200 dark:border-slate-700 flex items-center justify-between">
          <p className="text-sm text-gray-500 dark:text-slate-400">
            {pagination.total} events · page {pagination.page} of {pagination.pages}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-3 py-1 text-sm border border-gray-300 dark:border-slate-600 rounded disabled:opacity-50 dark:text-white"
            >
              Previous
            </button>
            <button
              onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
              disabled={page >= pagination.pages}
              className="px-3 py-1 text-sm border border-gray-300 dark:border-slate-600 rounded disabled:opacity-50 dark:text-white"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}