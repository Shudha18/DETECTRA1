// Module 7 — workflow labels/colors mirroring backend/src/utils/constants.js.

export const WORKFLOW_STATUS_OPTIONS = [
  { value: 'NOT_STARTED', label: 'Not Started' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'WAITING_APPROVAL', label: 'Waiting Approval' },
  { value: 'SENT_BACK', label: 'Sent Back' },
  { value: 'CORRECTION_REQUIRED', label: 'Correction Required' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export const WORKFLOW_ENTITY_TYPE_OPTIONS = [
  { value: 'DOCUMENT', label: 'Document' },
  { value: 'EVIDENCE', label: 'Evidence' },
  { value: 'CASE', label: 'Case' },
];

export const WORKFLOW_ACTION_OPTIONS = [
  { value: 'SUBMIT', label: 'Submit' },
  { value: 'FORWARD', label: 'Forward' },
  { value: 'APPROVE', label: 'Approve' },
  { value: 'REJECT', label: 'Reject' },
  { value: 'SEND_BACK', label: 'Send Back' },
  { value: 'CORRECTION_REQUIRED', label: 'Correction Required' },
  { value: 'REQUEST_CORRECTION', label: 'Request Correction' },
  { value: 'RESUBMIT', label: 'Resubmit' },
  { value: 'CANCEL', label: 'Cancel' },
];

export const WORKFLOW_STEP_TYPE_OPTIONS = [
  { value: 'SUBMISSION', label: 'Submission' },
  { value: 'AI_REVIEW', label: 'AI Review' },
  { value: 'REVIEW', label: 'Review' },
  { value: 'FORENSIC_REVIEW', label: 'Forensic Review' },
  { value: 'LEGAL_REVIEW', label: 'Legal Review' },
  { value: 'COURT_REVIEW', label: 'Court Review' },
  { value: 'APPROVAL', label: 'Approval' },
  { value: 'COMPLETION', label: 'Completion' },
];

export const WORKFLOW_ROLE_OPTIONS = [
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
  { value: 'SUPER_OFFICER', label: 'Super Officer' },
  { value: 'SENIOR_OFFICER', label: 'Senior Officer' },
  { value: 'INVESTIGATION_OFFICER', label: 'Investigation Officer' },
  { value: 'FORENSIC_OFFICER', label: 'Forensic Officer' },
  { value: 'LEGAL_OFFICER', label: 'Legal Officer' },
  { value: 'COURT_USER', label: 'Court User' },
];

const labelFor = (options, value, fallback) => {
  const match = options.find((o) => o.value === value);
  return match ? match.label : fallback || value || '-';
};

export const workflowStatusLabel = (v) => labelFor(WORKFLOW_STATUS_OPTIONS, v);
export const workflowEntityTypeLabel = (v) => labelFor(WORKFLOW_ENTITY_TYPE_OPTIONS, v);
export const workflowActionLabel = (v) => labelFor(WORKFLOW_ACTION_OPTIONS, v);
export const workflowStepTypeLabel = (v) => labelFor(WORKFLOW_STEP_TYPE_OPTIONS, v);

export const WORKFLOW_STATUS_COLORS = {
  NOT_STARTED: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  IN_PROGRESS: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  WAITING_APPROVAL: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  SENT_BACK: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  CORRECTION_REQUIRED: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  REJECTED: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  APPROVED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  COMPLETED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  CANCELLED: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
};

export const workflowStatusColor = (v) =>
  WORKFLOW_STATUS_COLORS[v] || 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300';

// Actions that require an explicit reason from the actor.
export const WORKFLOW_REASON_REQUIRED = ['REJECT', 'SEND_BACK', 'CORRECTION_REQUIRED', 'REQUEST_CORRECTION'];

export const workflowActionTone = (action) => {
  if (['APPROVE', 'FORWARD', 'SUBMIT', 'RESUBMIT', 'COMPLETED'].includes(action)) return 'approve';
  if (['REJECT'].includes(action)) return 'reject';
  if (['SEND_BACK', 'CORRECTION_REQUIRED', 'REQUEST_CORRECTION'].includes(action)) return 'warn';
  if (['CANCEL'].includes(action)) return 'neutral';
  return 'neutral';
};

export const ACTION_BUTTON_STYLES = {
  approve: 'px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-md disabled:opacity-50',
  warn: 'px-3 py-1.5 text-xs bg-amber-600 hover:bg-amber-700 text-white rounded-md disabled:opacity-50',
  reject: 'px-3 py-1.5 text-xs bg-red-600 hover:bg-red-700 text-white rounded-md disabled:opacity-50',
  neutral: 'px-3 py-1.5 text-xs border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-slate-300 rounded-md hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50',
};

export const workflowActionButtonClass = (action) =>
  ACTION_BUTTON_STYLES[workflowActionTone(action)] || ACTION_BUTTON_STYLES.neutral;