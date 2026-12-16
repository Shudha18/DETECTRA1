import React, { useState, useEffect, useCallback } from 'react';
import Card from '../common/Card';
import LoadingSpinner from '../common/LoadingSpinner';
import auditService from '../../services/audit.service';

export default function IntegrityCheck() {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await auditService.getIntegrity();
      setResult(response.data.data);
    } catch (err) {
      setResult(null);
      setError('Unable to verify integrity. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    runCheck();
  }, [runCheck]);

  const statusBadge = result?.valid ? (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
      VALID
    </span>
  ) : result ? (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">
      BREACHED
    </span>
  ) : null;

  return (
    <Card
      title="Audit Chain Integrity"
      subtitle="Verifies the SHA-256 tamper-evident hash chain of all audit events"
      actions={
        <button
          onClick={runCheck}
          disabled={loading}
          className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50"
        >
          {loading ? 'Verifying...' : 'Run Verification'}
        </button>
      }
    >
      {loading ? (
        <LoadingSpinner message="Verifying chain..." />
      ) : error ? (
        <div className="space-y-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button
            onClick={runCheck}
            className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
          >
            Retry
          </button>
        </div>
      ) : !result ? (
        <p className="text-sm text-gray-500 dark:text-slate-400">No integrity data available.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold text-gray-900 dark:text-white">{result.checked ?? 0}</span>
            <span className="text-sm text-gray-500 dark:text-slate-400">events verified</span>
            {statusBadge}
          </div>
          {!result.valid && (
            <div className="rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 text-sm text-red-700 dark:text-red-300">
              <p className="font-semibold">Chain is broken</p>
              {result.firstBrokenEvent && (
                <p className="mt-1">
                  First broken event: #{result.firstBrokenEvent.sequence} ({result.firstBrokenEvent.action})
                </p>
              )}
            </div>
          )}
          <p className="text-sm text-gray-700 dark:text-slate-300">{result.reason}</p>
        </div>
      )}
    </Card>
  );
}
