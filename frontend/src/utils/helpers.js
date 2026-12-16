export function formatDate(date, options = {}) {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  const defaults = { year: 'numeric', month: 'short', day: 'numeric' };
  return d.toLocaleDateString(undefined, { ...defaults, ...options });
}

export function formatFileSize(bytes) {
  if (bytes === 0 || !bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function getInitials(name) {
  if (!name) return '?';
  return name
    .split(' ')
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function truncateText(text, maxLength = 100) {
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength).trim() + '...';
}

export function getStatusColor(status) {
  const colors = {
    open: 'text-blue-600',
    active: 'text-green-600',
    in_progress: 'text-yellow-600',
    pending: 'text-orange-600',
    closed: 'text-gray-600',
    resolved: 'text-green-600',
    rejected: 'text-red-600',
    archived: 'text-slate-600',
    escalated: 'text-purple-600',
    draft: 'text-slate-500',
    approved: 'text-emerald-600',
    urgent: 'text-red-600',
  };
  return colors[status?.toLowerCase()] || 'text-gray-600';
}
