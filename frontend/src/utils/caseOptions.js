export const CASE_TYPE_OPTIONS = [
  { value: 'CRIMINAL_INVESTIGATION', label: 'Criminal Investigation' },
  { value: 'MISSING_PERSON', label: 'Missing Person' },
  { value: 'CYBER_CRIME', label: 'Cyber Crime' },
  { value: 'FRAUD', label: 'Fraud' },
  { value: 'HARASSMENT', label: 'Harassment' },
  { value: 'WOMEN_SAFETY', label: 'Women Safety' },
  { value: 'DOMESTIC_VIOLENCE', label: 'Domestic Violence' },
  { value: 'THEFT', label: 'Theft' },
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'OTHER', label: 'Other' },
];

export const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'OPEN', label: 'Open' },
  { value: 'UNDER_INVESTIGATION', label: 'Under Investigation' },
  { value: 'PENDING_REVIEW', label: 'Pending Review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'ARCHIVED', label: 'Archived' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'ON_HOLD', label: 'On Hold' },
];

export const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
  { value: 'CRITICAL', label: 'Critical' },
];

export const SENSITIVITY_OPTIONS = [
  { value: 'NORMAL', label: 'Normal' },
  { value: 'CONFIDENTIAL', label: 'Confidential' },
  { value: 'SENSITIVE', label: 'Sensitive' },
  { value: 'HIGHLY_CLASSIFIED', label: 'Highly Classified' },
];

// Mirrors backend CASE_STATUS_TRANSITIONS — only transitions listed here
// are accepted by the API. Used to guide the UI status dropdown.
export const STATUS_TRANSITIONS = {
  DRAFT: ['OPEN', 'ON_HOLD', 'REJECTED', 'ARCHIVED'],
  OPEN: ['UNDER_INVESTIGATION', 'PENDING_REVIEW', 'ON_HOLD', 'REJECTED', 'CLOSED', 'ARCHIVED'],
  UNDER_INVESTIGATION: ['PENDING_REVIEW', 'OPEN', 'ON_HOLD', 'REJECTED', 'CLOSED', 'ARCHIVED'],
  PENDING_REVIEW: ['UNDER_INVESTIGATION', 'APPROVED', 'REJECTED', 'ON_HOLD', 'CLOSED', 'ARCHIVED'],
  APPROVED: ['CLOSED', 'PENDING_REVIEW', 'ON_HOLD', 'ARCHIVED'],
  CLOSED: ['ARCHIVED', 'OPEN', 'UNDER_INVESTIGATION', 'PENDING_REVIEW'],
  REJECTED: ['OPEN', 'ON_HOLD', 'ARCHIVED'],
  ON_HOLD: ['OPEN', 'UNDER_INVESTIGATION', 'REJECTED', 'ARCHIVED'],
  ARCHIVED: [],
};

const labelFor = (options, value, fallback) => {
  const match = options.find((o) => o.value === value);
  return match ? match.label : fallback || value || '-';
};

export const caseTypeLabel = (v) => labelFor(CASE_TYPE_OPTIONS, v);
export const statusLabel = (v) => labelFor(STATUS_OPTIONS, v);
export const priorityLabel = (v) => labelFor(PRIORITY_OPTIONS, v);
export const sensitivityLabel = (v) => labelFor(SENSITIVITY_OPTIONS, v);

const STATUS_COLORS = {
  DRAFT: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  OPEN: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  UNDER_INVESTIGATION: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  PENDING_REVIEW: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  APPROVED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  CLOSED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  ARCHIVED: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  REJECTED: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  ON_HOLD: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
};

const SENSITIVITY_COLORS = {
  NORMAL: 'bg-gray-100 text-gray-700 dark:bg-slate-700 dark:text-slate-300',
  CONFIDENTIAL: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300',
  SENSITIVE: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300',
  HIGHLY_CLASSIFIED: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
};

export const statusColor = (v) => STATUS_COLORS[v] || 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300';
export const sensitivityColor = (v) => SENSITIVITY_COLORS[v] || 'bg-gray-100 text-gray-700 dark:bg-slate-700 dark:text-slate-300';

export function formatDateTime(ts) {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '-';
  }
}

export function personName(person) {
  if (!person) return '-';
  return person.name || person.email || '-';
}