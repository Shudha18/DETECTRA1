import React, { useState, useEffect, useCallback } from 'react';
import Modal from '../common/Modal';
import LoadingSpinner from '../common/LoadingSpinner';
import StatusBadge from '../common/StatusBadge';
import DocumentList from '../documents/DocumentList';
import EvidenceList from '../evidence/EvidenceList';
import WorkflowInstancePanel from '../workflow/WorkflowInstancePanel';
import InvestigationReportPanel from './InvestigationReportPanel';
import ForensicRequestPanel from './ForensicRequestPanel';
import SeniorReviewPanel from './SeniorReviewPanel';
import LegalReviewPanel from './LegalReviewPanel';
import SuperReviewPanel from './SuperReviewPanel';
import CourtReviewPanel from './CourtReviewPanel';
import caseService from '../../services/case.service';
import userService from '../../services/user.service';
import useAuth from '../../hooks/useAuth';
import toast from 'react-hot-toast';
import {
  STATUS_OPTIONS,
  PRIORITY_OPTIONS,
  SENSITIVITY_OPTIONS,
  STATUS_TRANSITIONS,
  statusLabel,
  priorityLabel,
  sensitivityLabel,
  caseTypeLabel,
  formatDateTime,
  personName,
} from '../../utils/caseOptions';
import { PERMISSIONS } from '../../utils/constants';

const ROLE_OPTIONS = [
  { value: 'INVESTIGATION_OFFICER', label: 'Investigation Officer' },
  { value: 'SENIOR_OFFICER', label: 'Senior Officer' },
  { value: 'SUPER_OFFICER', label: 'Super Officer' },
  { value: 'FORENSIC_OFFICER', label: 'Forensic Officer' },
  { value: 'LEGAL_OFFICER', label: 'Legal Officer' },
];

const inputClass =
  'detectra-input w-full rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const btnPrimary =
  'detectra-btn-primary px-4 py-2 text-sm rounded-md text-white disabled:opacity-60 disabled:cursor-not-allowed';
const btnSecondary =
  'px-4 py-2 text-sm border border-slate-600 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed';

const CASE_GLASS = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900/70 backdrop-blur-sm';

const priorityTones = {
  CRITICAL: 'border-red-500/30 bg-red-500/10 text-red-300',
  HIGH: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  MEDIUM: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  LOW: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
};

const sensitivityTones = {
  NORMAL: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  CONFIDENTIAL: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-300',
  SENSITIVE: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  HIGHLY_CLASSIFIED: 'border-red-500/30 bg-red-500/10 text-red-300',
};

const closureReadinessLabels = {
  INVESTIGATION_REPORT: 'Investigation report submitted',
  SENIOR_REVIEW: 'Senior review approved',
  LEGAL_REVIEW: 'Legal review approved',
  SUPER_REVIEW: 'Super review approved',
  COURT_REVIEW: 'Court review completed',
  FORENSIC: 'No outstanding forensic requests',
  FINAL_DECISION: 'Final decision recorded',
  LEGAL_HOLD: 'Legal hold resolved',
};

function Badge({ label, cls }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}`}>
      {label}
    </span>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900 dark:text-slate-100 mt-0.5">{value || '-'}</dd>
    </div>
  );
}

export default function CaseDetail({ caseId }) {
  const { hasAnyPermission } = useAuth();
  const [caseData, setCaseData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [users, setUsers] = useState([]);

  const [noteText, setNoteText] = useState('');
  const [statusToSet, setStatusToSet] = useState('');
  const [priorityToSet, setPriorityToSet] = useState('');
  const [sensitivityToSet, setSensitivityToSet] = useState('');

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignRows, setAssignRows] = useState([{ userId: '', role: 'INVESTIGATION_OFFICER', roleType: 'ASIGNEE' }]);

  const [invOpen, setInvOpen] = useState(false);
  const [invUserId, setInvUserId] = useState('');

  const [closeOpen, setCloseOpen] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [closeSummary, setCloseSummary] = useState('');

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');

  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');

  const [actionLoading, setActionLoading] = useState(false);

  const fetchCase = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await caseService.getById(caseId);
      setCaseData(resp.data.data);
    } catch (error) {
      toast.error('Failed to load case');
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  const loadUsers = useCallback(async () => {
    try {
      const resp = await userService.getAssignable();
      setUsers(Array.isArray(resp.data.data.users) ? resp.data.data.users : []);
    } catch {
      setUsers([]);
    }
  }, []);

  useEffect(() => {
    fetchCase();
  }, [fetchCase]);

  useEffect(() => {
    if (caseData) loadUsers();
  }, [caseData, loadUsers]);

  const act = async (promise, successMsg) => {
    setActionLoading(true);
    try {
      await promise;
      toast.success(successMsg);
      await fetchCase();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <LoadingSpinner message="Loading case..." />
      </div>
    );
  }

  if (!caseData) {
    return (
      <div className={`${CASE_GLASS} text-center py-16 text-slate-600 dark:text-slate-400`}>
        Case not found or you do not have access.
      </div>
    );
  }

  const access = caseData.access || {};
  const isClosed = caseData.status === 'CLOSED';
  const isArchived = caseData.status === 'ARCHIVED';
  const showActions = !isArchived && !isClosed;

  const applyStatus = () => {
    if (!statusToSet) return;
    act(
      caseService.update(caseId, { status: statusToSet }),
      `Status changed to ${statusLabel(statusToSet)}`
    ).then(() => setStatusToSet(''));
  };

  const applyPriority = () => {
    if (!priorityToSet) return;
    act(caseService.update(caseId, { priority: priorityToSet }), 'Priority updated').then(() =>
      setPriorityToSet('')
    );
  };

  const applySensitivity = () => {
    if (!sensitivityToSet) return;
    act(caseService.update(caseId, { sensitivity: sensitivityToSet }), 'Sensitivity updated').then(() =>
      setSensitivityToSet('')
    );
  };

  const addNote = () => {
    if (!noteText.trim()) return;
    act(caseService.addNote(caseId, noteText.trim()), 'Note added').then(() => setNoteText(''));
  };

  const addAssignRow = () =>
    setAssignRows((prev) => [...prev, { userId: '', role: 'INVESTIGATION_OFFICER', roleType: 'ASIGNEE' }]);
  const updateAssignRow = (i, field) => (e) =>
    setAssignRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: e.target.value } : r)));

  const submitAssignment = () => {
    const valid = assignRows.filter((r) => r.userId);
    if (valid.length === 0) {
      toast.error('Select at least one officer to assign.');
      return;
    }
    act(caseService.assign(caseId, valid), 'Officers assigned to case').then(() => setAssignOpen(false));
  };

  const submitInvestigator = () => {
    if (!invUserId) return;
    act(caseService.addInvestigator(caseId, invUserId), 'Investigator added').then(() => {
      setInvOpen(false);
      setInvUserId('');
    });
  };

  const canViewForensic = hasAnyPermission([
    PERMISSIONS.FORENSIC_REQUEST_VIEW,
    PERMISSIONS.FORENSIC_REQUEST_CREATE,
    PERMISSIONS.FORENSIC_REQUEST_WORK,
  ]);

  const canViewSeniorReview = hasAnyPermission([
    PERMISSIONS.SENIOR_REVIEW_VIEW,
    PERMISSIONS.SENIOR_REVIEW_APPROVE,
    PERMISSIONS.SENIOR_REVIEW_SEND_BACK,
    PERMISSIONS.SENIOR_REVIEW_REJECT,
  ]);

  const canViewLegalReview = hasAnyPermission([
    PERMISSIONS.LEGAL_REVIEW_VIEW,
    PERMISSIONS.LEGAL_REVIEW_REQUEST,
    PERMISSIONS.LEGAL_REVIEW_APPROVE,
    PERMISSIONS.LEGAL_REVIEW_SEND_BACK,
    PERMISSIONS.LEGAL_REVIEW_REJECT,
  ]);

  const canViewSuperReview = hasAnyPermission([
    PERMISSIONS.SUPER_REVIEW_VIEW,
    PERMISSIONS.SUPER_REVIEW_REQUEST,
    PERMISSIONS.SUPER_REVIEW_APPROVE,
    PERMISSIONS.SUPER_REVIEW_SEND_BACK,
    PERMISSIONS.SUPER_REVIEW_REJECT,
  ]);

  const canViewCourtReview = hasAnyPermission([
    PERMISSIONS.COURT_REVIEW_VIEW,
    PERMISSIONS.COURT_REVIEW_REQUEST,
    PERMISSIONS.COURT_REVIEW_ASSIGN,
    PERMISSIONS.COURT_REVIEW_RESPOND,
  ]);

  const tabItems = [
    { key: 'overview', label: 'Overview' },
    { key: 'team', label: 'Team' },
    { key: 'timeline', label: 'Timeline' },
    { key: 'notes', label: 'Notes' },
    { key: 'investigation', label: 'Investigation' },
    ...(canViewForensic ? [{ key: 'forensic', label: 'Forensic Review' }] : []),
    ...(canViewSeniorReview ? [{ key: 'seniorReview', label: 'Senior Review' }] : []),
    ...(canViewLegalReview ? [{ key: 'legalReview', label: 'Legal Review' }] : []),
    ...(canViewSuperReview ? [{ key: 'superReview', label: 'Super Review' }] : []),
    ...(canViewCourtReview ? [{ key: 'courtReview', label: 'Court Review' }] : []),
    { key: 'documents', label: 'Documents' },
    { key: 'evidence', label: 'Evidence' },
    { key: 'workflow', label: 'Workflow' },
  ];

  const titleHeader = (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">{caseData.title}</h2>
          <Badge
            label={caseTypeLabel(caseData.type)}
            cls="border-indigo-500/30 bg-indigo-500/10 text-indigo-300"
          />
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {caseData.caseNumber} · Created {formatDateTime(caseData.createdAt)} by {personName(caseData.createdBy)}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <StatusBadge status={caseData.status} />
        <Badge
          label={`${priorityLabel(caseData.priority)} priority`}
          cls={priorityTones[caseData.priority] || priorityTones.MEDIUM}
        />
        <Badge
          label={sensitivityLabel(caseData.sensitivity)}
          cls={sensitivityTones[caseData.sensitivity] || sensitivityTones.NORMAL}
        />
      </div>
    </div>
  );

  const actionBar = (showActions || access.canArchive || access.canDelete) && (
    <div className={`${CASE_GLASS} p-4 mt-5`}>
      <div className="flex flex-wrap items-end gap-3">
        {showActions && access.canChangeStatus && (
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Change Status</label>
            <div className="flex gap-2">
              <select value={statusToSet} onChange={(e) => setStatusToSet(e.target.value)} className={inputClass}>
                <option value="">Select...</option>
                {(STATUS_TRANSITIONS[caseData.status] || []).map((value) => {
                  const option = STATUS_OPTIONS.find((o) => o.value === value);
                  return option ? (
                    <option key={value} value={value}>
                      {option.label}
                    </option>
                  ) : null;
                })}
              </select>
              <button className={btnPrimary} onClick={applyStatus} disabled={actionLoading || !statusToSet}>
                Apply
              </button>
            </div>
          </div>
        )}

        {showActions && access.canChangePriority && (
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Priority</label>
            <div className="flex gap-2">
              <select value={priorityToSet} onChange={(e) => setPriorityToSet(e.target.value)} className={inputClass}>
                <option value="">Select...</option>
                {PRIORITY_OPTIONS.filter((o) => o.value !== caseData.priority).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button className={btnPrimary} onClick={applyPriority} disabled={actionLoading || !priorityToSet}>
                Apply
              </button>
            </div>
          </div>
        )}

        {showActions && access.canChangeSensitivity && (
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Sensitivity</label>
            <div className="flex gap-2">
              <select value={sensitivityToSet} onChange={(e) => setSensitivityToSet(e.target.value)} className={inputClass}>
                <option value="">Select...</option>
                {SENSITIVITY_OPTIONS.filter((o) => o.value !== caseData.sensitivity).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button className={btnPrimary} onClick={applySensitivity} disabled={actionLoading || !sensitivityToSet}>
                Apply
              </button>
            </div>
          </div>
        )}

        <div className="flex items-end gap-2 flex-1 justify-end flex-wrap">
          {showActions && access.canAssign && (
            <>
              <button className={btnSecondary} onClick={() => setAssignOpen(true)} disabled={actionLoading}>
                Assign Officers
              </button>
              <button className={btnSecondary} onClick={() => setInvOpen(true)} disabled={actionLoading}>
                Add Investigator
              </button>
            </>
          )}
          {showActions && access.canClose && (
            <button className={btnSecondary} onClick={() => setCloseOpen(true)} disabled={actionLoading}>
              Close Case
            </button>
          )}
          {access.canArchive && !isArchived && (
            <button className={btnSecondary} onClick={() => setArchiveOpen(true)} disabled={actionLoading}>
              Archive
            </button>
          )}
          {access.canReopen && (isClosed || isArchived) && (
            <button className={btnPrimary} onClick={() => setReopenOpen(true)} disabled={actionLoading}>
              Reopen
            </button>
          )}
          {access.canDelete && (
            <button
              className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-md disabled:opacity-60 disabled:cursor-not-allowed"
              onClick={() => setDeleteOpen(true)}
              disabled={actionLoading}
            >
              Delete Case
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const renderOverview = (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
      <div className={`${CASE_GLASS} md:col-span-2 p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Case Description</h3>
        <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{caseData.description}</p>

        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mt-6 mb-2">Tags</h3>
        <div className="flex flex-wrap gap-2">
          {(caseData.tags || []).length ? (
            caseData.tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300"
              >
                {tag}
              </span>
            ))
          ) : (
            <span className="text-sm text-slate-500">No tags</span>
          )}
        </div>

        {!isClosed && !isArchived && caseData.closureReadiness && (
          <div className="mt-6 border border-slate-300 dark:border-slate-700 rounded-lg p-4 bg-white/70 dark:bg-slate-900/50">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Closure Readiness</h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(caseData.closureReadiness.checks || []).map((check) => {
                const passed = !check.blocking || check.ok;
                const label = closureReadinessLabels[check.key] || check.label || check.key;
                return (
                  <li
                    key={check.key}
                    className={`text-xs flex items-center gap-2 ${
                      passed ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    <span>{passed ? '✓' : '✕'}</span>
                    <span>{label}</span>
                  </li>
                );
              })}
            </ul>
            {!caseData.closureReadiness.blocked && (
              <p className="text-xs text-emerald-400 mt-2">This case is ready to be closed.</p>
            )}
          </div>
        )}
      </div>

      <div className={`${CASE_GLASS} p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Details</h3>
        <dl className="divide-y divide-slate-200 dark:divide-slate-800">
          <InfoRow label="Category" value={caseData.category} />
          <InfoRow label="Location" value={caseData.location} />
          <InfoRow label="Incident Date" value={formatDateTime(caseData.incidentDate)} />
          <InfoRow label="Reported Date" value={formatDateTime(caseData.reportedDate)} />
          <InfoRow label="Closed At" value={formatDateTime(caseData.closedAt)} />
          <InfoRow label="Closed By" value={personName(caseData.closedBy)} />
          <InfoRow label="Archived At" value={formatDateTime(caseData.archivedAt)} />
          <InfoRow label="Archived By" value={personName(caseData.archivedBy)} />
          <InfoRow label="Last Updated" value={formatDateTime(caseData.updatedAt)} />
        </dl>
      </div>
    </div>
  );

  const renderTeam = (
    <div className={`${CASE_GLASS} p-5`}>
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-4">Assigned Team</h3>
      {caseData.investigators?.length || caseData.assignedOfficers?.length || caseData.seniorOfficer || caseData.superOfficer ? (
        <div className="space-y-4">
          {(caseData.seniorOfficer || caseData.superOfficer) && (
            <div className="flex flex-wrap gap-3">
              {caseData.seniorOfficer && (
                <div className="border border-amber-500/20 bg-amber-500/10 rounded-lg px-4 py-3 text-sm">
                  <p className="text-xs text-amber-400 font-medium">Senior Officer</p>
                  <p className="text-slate-800 dark:text-slate-200 mt-1">{personName(caseData.seniorOfficer)}</p>
                </div>
              )}
              {caseData.superOfficer && (
                <div className="border border-purple-500/20 bg-purple-500/10 rounded-lg px-4 py-3 text-sm">
                  <p className="text-xs text-purple-400 font-medium">Super Officer</p>
                  <p className="text-slate-800 dark:text-slate-200 mt-1">{personName(caseData.superOfficer)}</p>
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(caseData.assignedOfficers || []).map((o, i) => (
              <div key={i} className="border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/50 rounded-lg px-4 py-3">
                <p className="text-sm text-slate-800 dark:text-slate-200">{personName(o.userId)}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {o.role || 'Assigned'} · since {formatDateTime(o.assignedAt)}
                </p>
              </div>
            ))}
            {(caseData.investigators || []).map((inv, i) => (
              <div
                key={`inv-${i}`}
                className="border border-emerald-500/20 bg-emerald-500/10 rounded-lg px-4 py-3 flex items-center justify-between"
              >
                <div>
                  <p className="text-sm text-slate-800 dark:text-slate-200">{personName(inv)}</p>
                  <p className="text-xs text-emerald-400">Investigator</p>
                </div>
                {access.canAssign && !isClosed && !isArchived && (
                  <button
                    className="text-xs text-red-400 hover:underline"
                    onClick={() => act(caseService.removeInvestigator(caseId, inv?._id || inv), 'Investigator removed')}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-500">No officers assigned yet.</p>
      )}
    </div>
  );

  const renderTimeline = (
    <div className={`${CASE_GLASS} p-5`}>
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-4">
        Timeline ({caseData.timeline?.length || 0})
      </h3>
      {caseData.timeline?.length ? (
        <ol className="relative border-l border-slate-300 dark:border-slate-700 ml-2 space-y-6">
          {caseData.timeline.map((t, i) => (
            <li key={i} className="ml-6 relative">
              <span className="absolute -left-4 mt-1.5 w-3 h-3 rounded-full bg-cyan-500" />
              <p className="text-sm text-slate-800 dark:text-slate-200">{t.description}</p>
              <p className="text-xs text-slate-500 mt-1">
                {t.type} · {personName(t.performedBy)} · {formatDateTime(t.timestamp)}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-slate-500">No timeline events yet.</p>
      )}
    </div>
  );

  const renderNotes = (
    <div className="space-y-4">
      <div className={`${CASE_GLASS} p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-4">
          Case Notes ({caseData.notes?.length || 0})
        </h3>
        {caseData.notes?.length ? (
          <div className="space-y-3">
            {caseData.notes.map((n, i) => (
              <div key={i} className="rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/50 px-4 py-3">
                <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">{n.text}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {personName(n.author)} · {formatDateTime(n.timestamp)}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No notes yet.</p>
        )}

        {!isArchived && access.canAddNotes && (
          <div className="mt-4 flex gap-2">
            <textarea
              rows={2}
              className={inputClass}
              placeholder="Add a case note..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />
            <button className={btnPrimary} onClick={addNote} disabled={actionLoading || !noteText.trim()}>
              Add Note
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const renderDocuments = <DocumentList caseId={caseId} />;

  const renderEvidence = <EvidenceList caseId={caseId} />;

  const renderInvestigation = <InvestigationReportPanel caseId={caseId} />;

  const renderForensic = <ForensicRequestPanel caseId={caseId} />;

  const renderSeniorReview = <SeniorReviewPanel caseId={caseId} />;

  const renderLegalReview = <LegalReviewPanel caseId={caseId} />;

  const renderSuperReview = <SuperReviewPanel caseId={caseId} />;

  const renderCourtReview = <CourtReviewPanel caseId={caseId} />;

  const renderWorkflow = <WorkflowInstancePanel entityType="CASE" entityId={caseId} />;

  const renderTab = () => {
    switch (activeTab) {
      case 'overview':
        return renderOverview;
      case 'team':
        return renderTeam;
      case 'timeline':
        return renderTimeline;
      case 'notes':
        return renderNotes;
      case 'documents':
        return renderDocuments;
      case 'evidence':
        return renderEvidence;
      case 'investigation':
        return renderInvestigation;
      case 'forensic':
        return renderForensic;
      case 'seniorReview':
        return renderSeniorReview;
      case 'legalReview':
        return renderLegalReview;
      case 'superReview':
        return renderSuperReview;
      case 'courtReview':
        return renderCourtReview;
      case 'workflow':
        return renderWorkflow;
      default:
        return null;
    }
  };

  return (
    <div>
      <div className={`${CASE_GLASS} p-5`}>{titleHeader}</div>
      {actionBar}
      {actionLoading && (
        <div className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <LoadingSpinner small /> Working...
        </div>
      )}

      <div className="mt-5 border-b border-slate-200 dark:border-slate-800">
        <nav className="flex gap-1 overflow-x-auto">
          {tabItems.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 text-sm font-medium rounded-t-lg border border-b-0 ${
                activeTab === tab.key
                  ? 'bg-white/80 dark:bg-slate-900/80 text-cyan-300 border-slate-200 dark:border-slate-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-5">{renderTab()}</div>

      {/* Assign Officers Modal */}
      <Modal isOpen={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Officers" size="lg">
        <div className="space-y-3">
          {assignRows.map((row, i) => (
            <div key={i} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select value={row.userId} onChange={updateAssignRow(i, 'userId')} className={inputClass}>
                <option value="">Select officer...</option>
                {users.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
              <select value={row.role} onChange={updateAssignRow(i, 'role')} className={inputClass}>
                {ROLE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <select value={row.roleType} onChange={updateAssignRow(i, 'roleType')} className={inputClass}>
                <option value="ASIGNEE">Assignee</option>
                <option value="INVESTIGATOR">Investigator</option>
                <option value="TEAM">Team Member</option>
                <option value="SENIOR">Senior Officer</option>
                <option value="SUPER">Super Officer</option>
                <option value="FORENSIC">Forensic</option>
                <option value="LEGAL">Legal</option>
              </select>
            </div>
          ))}
          <button className={btnSecondary} onClick={addAssignRow}>
            + Add Row
          </button>
        </div>
        <div className="flex justify-end space-x-3 mt-4">
          <button className={btnSecondary} onClick={() => setAssignOpen(false)}>
            Cancel
          </button>
          <button className={btnPrimary} onClick={submitAssignment} disabled={actionLoading}>
            Assign
          </button>
        </div>
      </Modal>

      {/* Add Investigator Modal */}
      <Modal isOpen={invOpen} onClose={() => setInvOpen(false)} title="Add Investigator">
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Officer</label>
        <select value={invUserId} onChange={(e) => setInvUserId(e.target.value)} className={inputClass}>
          <option value="">Select officer...</option>
          {users.map((u) => (
            <option key={u._id} value={u._id}>
              {u.name} ({u.role})
            </option>
          ))}
        </select>
        <div className="flex justify-end space-x-3 mt-4">
          <button className={btnSecondary} onClick={() => setInvOpen(false)}>
            Cancel
          </button>
          <button className={btnPrimary} onClick={submitInvestigator} disabled={actionLoading || !invUserId}>
            Add
          </button>
        </div>
      </Modal>

      {/* Close Modal */}
      <Modal isOpen={closeOpen} onClose={() => setCloseOpen(false)} title="Close Case">
        {caseData.closureReadiness && caseData.closureReadiness.blocked && (
          <div className="mb-4 border border-red-500/30 bg-red-500/10 rounded-md p-3">
            <p className="text-sm font-medium text-red-300">This case cannot be closed yet:</p>
            <ul className="mt-1 list-disc list-inside text-xs text-red-300/90 space-y-0.5">
              {(caseData.closureReadiness.blockers || []).map((b) => (
                <li key={b.key}>{closureReadinessLabels[b.key] || b.reason || b.key}</li>
              ))}
            </ul>
          </div>
        )}
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
          Closure Reason <span className="text-red-400">*</span>
        </label>
        <textarea
          rows={3}
          className={inputClass}
          placeholder="Reason for closing this case (min 10 characters)"
          value={closeReason}
          onChange={(e) => setCloseReason(e.target.value)}
        />
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mt-4 mb-1">Closing Summary</label>
        <textarea
          rows={4}
          className={inputClass}
          value={closeSummary}
          onChange={(e) => setCloseSummary(e.target.value)}
        />
        <div className="flex justify-end space-x-3 mt-4">
          <button className={btnSecondary} onClick={() => setCloseOpen(false)}>
            Cancel
          </button>
          <button
            className={btnPrimary}
            disabled={actionLoading || closeReason.trim().length < 10}
            onClick={() =>
              act(
                caseService.close(caseId, {
                  closureReason: closeReason.trim(),
                  closingSummary: closeSummary.trim(),
                }),
                'Case closed'
              ).then(() => {
                setCloseOpen(false);
                setCloseReason('');
                setCloseSummary('');
              })
            }
          >
            Close Case
          </button>
        </div>
      </Modal>

      {/* Archive Modal */}
      <Modal isOpen={archiveOpen} onClose={() => setArchiveOpen(false)} title="Archive Case">
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
          Archiving is only available for closed cases and is recorded in the audit trail.
        </p>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
          Reason <span className="text-red-400">*</span>
        </label>
        <textarea
          rows={3}
          className={inputClass}
          placeholder="Reason for archiving (min 5 characters)"
          value={archiveReason}
          onChange={(e) => setArchiveReason(e.target.value)}
        />
        <div className="flex justify-end space-x-3 mt-4">
          <button className={btnSecondary} onClick={() => setArchiveOpen(false)}>
            Cancel
          </button>
          <button
            className={btnPrimary}
            disabled={actionLoading || archiveReason.trim().length < 5}
            onClick={() =>
              act(caseService.archive(caseId, archiveReason.trim()), 'Case archived').then(() => {
                setArchiveOpen(false);
                setArchiveReason('');
              })
            }
          >
            Archive
          </button>
        </div>
      </Modal>

      {/* Reopen Modal */}
      <Modal isOpen={reopenOpen} onClose={() => setReopenOpen(false)} title="Reopen Case">
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
          Reopening returns this case to active investigation and is recorded in the audit trail.
        </p>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
          Reason <span className="text-red-400">*</span>
        </label>
        <textarea
          rows={3}
          className={inputClass}
          placeholder="Reason for reopening (min 5 characters)"
          value={reopenReason}
          onChange={(e) => setReopenReason(e.target.value)}
        />
        <div className="flex justify-end space-x-3 mt-4">
          <button className={btnSecondary} onClick={() => setReopenOpen(false)}>
            Cancel
          </button>
          <button
            className={btnPrimary}
            disabled={actionLoading || reopenReason.trim().length < 5}
            onClick={() =>
              act(caseService.reopen(caseId, reopenReason.trim()), 'Case reopened').then(() => {
                setReopenOpen(false);
                setReopenReason('');
              })
            }
          >
            Reopen
          </button>
        </div>
      </Modal>

      {/* Delete Modal */}
      <Modal isOpen={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete Case">
        <p className="text-sm text-slate-700 dark:text-slate-300">
          This is a soft delete. The case will be hidden from all normal access but retained for audit purposes.
        </p>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mt-4 mb-1">Reason</label>
        <textarea
          rows={3}
          className={inputClass}
          value={deleteReason}
          onChange={(e) => setDeleteReason(e.target.value)}
        />
        <div className="flex justify-end space-x-3 mt-4">
          <button className={btnSecondary} onClick={() => setDeleteOpen(false)}>
            Cancel
          </button>
          <button
            className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-md"
            disabled={actionLoading}
            onClick={() => act(caseService.delete(caseId, { reason: deleteReason.trim() }), 'Case deleted').then(() => setDeleteOpen(false))}
          >
            Delete Case
          </button>
        </div>
      </Modal>
    </div>
  );
}