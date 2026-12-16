import React, { useState, useEffect, useCallback } from 'react';
import securityService from '../../services/security.service';
import Card from '../common/Card';

function ListGroup({ label, items, tone }) {
  const toneStyles = {
    ok: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300',
    warn: 'bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300',
    info: 'bg-slate-50 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  };
  return (
    <div>
      <h4 className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider mb-2">{label}</h4>
      {items.length === 0 ? (
        <p className="text-sm text-gray-400 dark:text-slate-500">None</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item, index) => (
            <li key={index} className={`text-sm px-3 py-1.5 rounded-md ${toneStyles[tone]}`}>
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function SecurityConfig() {
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await securityService.getConfig();
      setConfig(response.data.data);
    } catch (err) {
      setConfig(null);
      setError('Unable to load the configuration report.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  return (
    <Card
      title="Security Configuration"
      subtitle="Environment hardening report — names only, secrets are never exposed (Super Admin)"
    >
      {loading ? (
        <p className="text-sm text-gray-500 dark:text-slate-400">Loading configuration report...</p>
      ) : error ? (
        <div className="space-y-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <button
            onClick={fetchConfig}
            className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
          >
            Retry
          </button>
        </div>
      ) : !config ? (
        <p className="text-sm text-gray-500 dark:text-slate-400">Configuration report unavailable.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <ListGroup label="Configured" items={config.configured || []} tone="ok" />
          <ListGroup label="Missing" items={config.missing || []} tone="warn" />
          <ListGroup label="Unsafe" items={config.unsafe || []} tone="warn" />
          <ListGroup label="Notes" items={config.notes || []} tone="info" />
        </div>
      )}
    </Card>
  );
}
