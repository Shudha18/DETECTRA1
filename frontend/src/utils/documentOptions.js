export const DOCUMENT_TYPE_OPTIONS = [
  { value: 'FIR', label: 'FIR' },
  { value: 'COMPLAINT', label: 'Complaint' },
  { value: 'IDENTITY_DOCUMENT', label: 'Identity Document' },
  { value: 'STATEMENT', label: 'Statement' },
  { value: 'MEDICAL_REPORT', label: 'Medical Report' },
  { value: 'FORENSIC_REPORT', label: 'Forensic Report' },
  { value: 'COURT_DOCUMENT', label: 'Court Document' },
  { value: 'EVIDENCE_REPORT', label: 'Evidence Report' },
  { value: 'INVESTIGATION_REPORT', label: 'Investigation Report' },
  { value: 'LEGAL_DOCUMENT', label: 'Legal Document' },
  { value: 'OTHER', label: 'Other' },
];

export const DOCUMENT_STATUS_OPTIONS = [
  { value: 'UPLOADED', label: 'Uploaded' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'AI_PROCESSED', label: 'AI Processed' },
  { value: 'PENDING_REVIEW', label: 'Pending Review' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CORRECTION_REQUIRED', label: 'Correction Required' },
  { value: 'ARCHIVED', label: 'Archived' },
];

export const AI_STATUS_OPTIONS = [
  { value: 'NOT_STARTED', label: 'Not Started' },
  { value: 'QUEUED', label: 'Queued' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'OCR_COMPLETED', label: 'OCR Completed' },
  { value: 'CLASSIFIED', label: 'Classified' },
  { value: 'ANALYZED', label: 'Analyzed' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'FAILED', label: 'Failed' },
];

const labelFor = (options, value, fallback) => {
  const match = options.find((o) => o.value === value);
  return match ? match.label : fallback || value || '-';
};

export const documentTypeLabel = (v) => labelFor(DOCUMENT_TYPE_OPTIONS, v);
export const documentStatusLabel = (v) => labelFor(DOCUMENT_STATUS_OPTIONS, v);
export const aiStatusLabel = (v) => labelFor(AI_STATUS_OPTIONS, v);

export const DOCUMENT_STATUS_COLORS = {
  UPLOADED: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  PROCESSING: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  AI_PROCESSED: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300',
  PENDING_REVIEW: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  VERIFIED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  REJECTED: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  CORRECTION_REQUIRED: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  ARCHIVED: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
};

export const documentStatusColor = (v) =>
  DOCUMENT_STATUS_COLORS[v] || 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300';

export function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}