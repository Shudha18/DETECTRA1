export const EVIDENCE_TYPE_OPTIONS = [
  { value: 'DIGITAL_DOCUMENT', label: 'Digital Document' },
  { value: 'IMAGE', label: 'Image' },
  { value: 'VIDEO', label: 'Video' },
  { value: 'AUDIO', label: 'Audio' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'CHAT_EXPORT', label: 'Chat Export' },
  { value: 'SCREENSHOT', label: 'Screenshot' },
  { value: 'DEVICE_IMAGE', label: 'Device Image' },
  { value: 'LOG_FILE', label: 'Log File' },
  { value: 'DATABASE_EXPORT', label: 'Database Export' },
  { value: 'FORENSIC_IMAGE', label: 'Forensic Image' },
  { value: 'OTHER', label: 'Other' },
];

export const EVIDENCE_STATUS_OPTIONS = [
  { value: 'REGISTERED', label: 'Registered' },
  { value: 'IN_CUSTODY', label: 'In Custody' },
  { value: 'UNDER_EXAMINATION', label: 'Under Examination' },
  { value: 'TRANSFERRED', label: 'Transferred' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'SEALED', label: 'Sealed' },
  { value: 'RELEASED', label: 'Released' },
  { value: 'ARCHIVED', label: 'Archived' },
];

export const CUSTODY_EVENT_TYPES = [
  { value: 'EVIDENCE_REGISTERED', label: 'Registered' },
  { value: 'EVIDENCE_RECEIVED', label: 'Received' },
  { value: 'EVIDENCE_TRANSFERRED', label: 'Transferred' },
  { value: 'EVIDENCE_ACCEPTED', label: 'Accepted' },
  { value: 'EVIDENCE_RELEASED', label: 'Released' },
  { value: 'EVIDENCE_RETURNED', label: 'Returned' },
  { value: 'EVIDENCE_SEALED', label: 'Sealed' },
  { value: 'EVIDENCE_UNSEALED', label: 'Unsealed' },
  { value: 'EVIDENCE_EXAMINATION_STARTED', label: 'Examination Started' },
  { value: 'EVIDENCE_EXAMINATION_COMPLETED', label: 'Examination Completed' },
  { value: 'EVIDENCE_ARCHIVED', label: 'Archived' },
  { value: 'EVIDENCE_INTEGRITY_CHECKED', label: 'Integrity Checked' },
];

export const EVIDENCE_STATUS_COLORS = {
  REGISTERED: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  IN_CUSTODY: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  UNDER_EXAMINATION: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  TRANSFERRED: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  RETURNED: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300',
  SEALED: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  RELEASED: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  ARCHIVED: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
};

export const INTEGRITY_COLORS = {
  INTACT: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  MISMATCH: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  FILE_MISSING: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  NOT_CHECKED: 'bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-slate-300',
};

const labelFor = (options, value, fallback) => {
  const match = options.find((o) => o.value === value);
  return match ? match.label : fallback || value || '-';
};

export const evidenceTypeLabel = (v) => labelFor(EVIDENCE_TYPE_OPTIONS, v);
export const evidenceStatusLabel = (v) => labelFor(EVIDENCE_STATUS_OPTIONS, v);
export const custodyEventLabel = (v) => labelFor(CUSTODY_EVENT_TYPES, v);
export const evidenceStatusColor = (v) =>
  EVIDENCE_STATUS_COLORS[v] || 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300';
export const integrityColor = (v) =>
  INTEGRITY_COLORS[v] || 'bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-slate-300';