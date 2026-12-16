import React from 'react';

const statusConfig = {
  open: { bg: 'bg-blue-100', text: 'text-blue-800', dot: 'bg-blue-400' },
  under_investigation: { bg: 'bg-amber-100', text: 'text-amber-800', dot: 'bg-amber-400' },
  pending_review: { bg: 'bg-purple-100', text: 'text-purple-800', dot: 'bg-purple-400' },
  active: { bg: 'bg-green-100', text: 'text-green-800', dot: 'bg-green-400' },
  in_progress: { bg: 'bg-yellow-100', text: 'text-yellow-800', dot: 'bg-yellow-400' },
  pending: { bg: 'bg-orange-100', text: 'text-orange-800', dot: 'bg-orange-400' },
  closed: { bg: 'bg-gray-100', text: 'text-gray-800', dot: 'bg-gray-400' },
  resolved: { bg: 'bg-green-100', text: 'text-green-800', dot: 'bg-green-400' },
  rejected: { bg: 'bg-red-100', text: 'text-red-800', dot: 'bg-red-400' },
  archived: { bg: 'bg-slate-100', text: 'text-slate-800', dot: 'bg-slate-400' },
  escalated: { bg: 'bg-purple-100', text: 'text-purple-800', dot: 'bg-purple-400' },
  draft: { bg: 'bg-slate-100', text: 'text-slate-600', dot: 'bg-slate-400' },
  returned: { bg: 'bg-orange-100', text: 'text-orange-800', dot: 'bg-orange-400' },
  approved: { bg: 'bg-emerald-100', text: 'text-emerald-800', dot: 'bg-emerald-400' },
  on_hold: { bg: 'bg-orange-100', text: 'text-orange-800', dot: 'bg-orange-400' },
  urgent: { bg: 'bg-red-100', text: 'text-red-800', dot: 'bg-red-400' },
  triggered: { bg: 'bg-red-100', text: 'text-red-800', dot: 'bg-red-400' },
  confirmed: { bg: 'bg-amber-100', text: 'text-amber-800', dot: 'bg-amber-400' },
  acknowledged: { bg: 'bg-orange-100', text: 'text-orange-800', dot: 'bg-orange-400' },
  responding: { bg: 'bg-orange-100', text: 'text-orange-800', dot: 'bg-orange-400' },
  safe: { bg: 'bg-green-100', text: 'text-green-800', dot: 'bg-green-400' },
  cancelled: { bg: 'bg-gray-100', text: 'text-gray-800', dot: 'bg-gray-400' },
  checked_in: { bg: 'bg-indigo-100', text: 'text-indigo-800', dot: 'bg-indigo-400' },
  on_track: { bg: 'bg-emerald-100', text: 'text-emerald-800', dot: 'bg-emerald-400' },
  delayed: { bg: 'bg-amber-100', text: 'text-amber-800', dot: 'bg-amber-400' },
  user_feels_unsafe: { bg: 'bg-red-100', text: 'text-red-800', dot: 'bg-red-400' },
  completed: { bg: 'bg-emerald-100', text: 'text-emerald-800', dot: 'bg-emerald-400' },
  aborted: { bg: 'bg-red-100', text: 'text-red-800', dot: 'bg-red-400' },
  missed_check_in: { bg: 'bg-red-100', text: 'text-red-800', dot: 'bg-red-400' },
  expired: { bg: 'bg-gray-100', text: 'text-gray-800', dot: 'bg-gray-400' },
};

const defaultConfig = { bg: 'bg-slate-100', text: 'text-slate-700', dot: 'bg-slate-400' };

export default function StatusBadge({ status, showDot = true }) {
  const normalized = status?.toLowerCase().replace(/\s+/g, '_') || '';
  const config = statusConfig[normalized] || defaultConfig;

  const label = status
    ? status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    : 'Unknown';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${config.bg} ${config.text}`}>
      {showDot && <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${config.dot}`} />}
      {label}
    </span>
  );
}