import React, { useState, useEffect, useCallback } from 'react';
import auditService from '../../services/audit.service';
import LoadingSpinner from '../common/LoadingSpinner';
import {
  ClipboardDocumentListIcon,
  XCircleIcon,
  ShieldExclamationIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';

const severityStyles = {
  INFO: 'bg-slate-100 text-slate-700',
  LOW: 'bg-blue-100 text-blue-700',
  MEDIUM: 'bg-amber-100 text-amber-700',
  HIGH: 'bg-orange-100 text-orange-700',
  CRITICAL: 'bg-red-100 text-red-700',
};

function StatCard({ label, value, icon: Icon, color, subtext }) {
  const colorStyles = {
    blue: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
    red: 'bg-red-500/10 text-red-600 dark:text-red-400',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    orange: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
  };
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 p-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-500 dark:text-slate-400">{label}</p>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">{value}</p>
          {subtext && <p className="mt-1 text-xs text-gray-400 dark:text-slate-500">{subtext}</p>}
        </div>
        {Icon && (
          <div className={`p-3 rounded-lg ${colorStyles[color] || colorStyles.blue}`}>
            <Icon className="w-6 h-6" />
          </div>
        )}
      </div>
    </div>
  );
}

export default function SecurityStats({ windowSeconds = 86400 }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await auditService.getStats({ windowSeconds });
      setStats(response.data.data);
    } catch (err) {
      setStats(null);
      setError('Unable to load security information. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [windowSeconds]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  if (loading) return <LoadingSpinner message="Loading security stats..." />;

  if (error) {
    return (
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 p-8 text-center space-y-3">
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        <button
          onClick={fetchStats}
          className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="p-10 text-center text-gray-500 dark:text-slate-400 text-sm">
        No security events in the last 24 hours.
      </div>
    );
  }

  const severities = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Events" value={stats.total ?? 0} icon={ClipboardDocumentListIcon} color="blue" />
        <StatCard label="Failed Logins" value={stats.failedLogins ?? 0} icon={XCircleIcon} color="red" />
        <StatCard label="Unauthorized Attempts" value={stats.unauthorizedAttempts ?? 0} icon={ShieldExclamationIcon} color="orange" />
        <StatCard label="High / Critical" value={stats.highCritical ?? 0} icon={ExclamationTriangleIcon} color="amber" />
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">Severity:</span>
        {severities.map((sev) => (
          <span
            key={sev}
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${severityStyles[sev] || severityStyles.INFO}`}
          >
            {sev}: {stats.bySeverity?.[sev] ?? 0}
          </span>
        ))}
      </div>
    </div>
  );
}
