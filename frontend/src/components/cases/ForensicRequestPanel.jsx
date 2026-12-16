import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import useAuth from '../../hooks/useAuth';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import evidenceService from '../../services/evidence.service';
import forensicService from '../../services/forensic.service';
import { formatDateTime, personName } from '../../utils/caseOptions';
import { documentTypeLabel } from '../../utils/documentOptions';
import { evidenceTypeLabel } from '../../utils/evidenceOptions';

const inputClass =
  'detectra-input w-full rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const btnPrimary =
  'detectra-btn-primary px-4 py-2 text-sm rounded-md text-white disabled:opacity-60 disabled:cursor-not-allowed';
const btnSecondary =
  'px-4 py-2 text-sm border border-slate-600 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed';
const CASE_GLASS = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900/70 backdrop-blur-sm';

const STATUS_META = {
  REQUESTED: { label: 'Requested', cls: 'border-sky-500/30 bg-sky-500/10 text-sky-300' },
  ASSIGNED: { label: 'Assigned', cls: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300' },
  IN_EXAMINATION: { label: 'In Examination', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  FINDINGS_RECORDED: { label: 'Findings Recorded', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-300' },
  COMPLETED: { label: 'Completed', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
};

function StatusPill({ status }) {
  const meta = STATUS_META[status] || { label: status, cls: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300' };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${meta.cls}`}>{meta.label}</span>;
}

function InfoRow({ label, value }) {
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900 dark:text-slate-100 mt-0.5">{value || '-'}</dd>
    </div>
  );
}

const emptyFindingsForm = () => ({
  rows: [{ description: '', evidenceId: '', documentId: '', toolOrMethod: '' }],
  limitations: [''],
  artifacts: [],
  conclusion: '',
});

export default function ForensicRequestPanel({ caseId }) {
  const { hasPermission, user } = useAuth();
  const [caseData, setCaseData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [requests, setRequests] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [evidence, setEvidence] = useState([]);
  const [expanded, setExpanded] = useState(null);

  const [form, setForm] = useState({ reason: '', scope: '', evidenceIds: [], docIds: [] });
  const [assignOpenFor, setAssignOpenFor] = useState(null);
  const [assignTo, setAssignTo] = useState('');
  const [findingsFor, setFindingsFor] = useState(null);
  const [findingsForm, setFindingsForm] = useState(emptyFindingsForm());

  const me = user?.id || user?._id;
  const canCreate = hasPermission('forensic.request.create');
  const canAssign = hasPermission('forensic.request.assign');
  const canWork = hasPermission('forensic.request.work');
  const canView = hasPermission('forensic.request.view');

  const fetchRequests = useCallback(async () => {
    try {
      const resp = await forensicService.list({ caseId, limit: 50 });
      setRequests(resp.data.data?.requests || []);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load forensic requests');
    }
  }, [caseId]);

  const fetchCase = useCallback(async () => {
    try {
      const resp = await caseService.getById(caseId);
      setCaseData(resp.data.data);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load case');
    }
  }, [caseId]);

  const fetchMaterial = useCallback(async () => {
    const [docResult, evResult] = await Promise.allSettled([
      documentService.getAll({ caseId, limit: 100 }),
      evidenceService.getAll({ caseId, limit: 100 }),
    ]);
    if (docResult.status === 'fulfilled') {
      setDocuments(Array.isArray(docResult.value.data.data?.documents) ? docResult.value.data.data.documents : []);
    }
    if (evResult.status === 'fulfilled') {
      setEvidence(Array.isArray(evResult.value.data.data?.evidence) ? evResult.value.data.data.evidence : []);
    }
  }, [caseId]);

  useEffect(() => {
    const loadAll = async () => {
      setLoading(true);
      await Promise.allSettled([fetchCase(), fetchMaterial(), fetchRequests()]);
      setLoading(false);
    };
    loadAll();
  }, [fetchCase, fetchMaterial, fetchRequests]);

  const toggleEvidence = (id) => () =>
    setForm((f) => ({
      ...f,
      evidenceIds: f.evidenceIds.includes(id) ? f.evidenceIds.filter((x) => x !== id) : [...f.evidenceIds, id],
    }));
  const toggleDoc = (id) => () =>
    setForm((f) => ({
      ...f,
      docIds: f.docIds.includes(id) ? f.docIds.filter((x) => x !== id) : [...f.docIds, id],
    }));

  const createRequest = async () => {
    if (!form.reason.trim()) {
      toast.error('A reason for the forensic examination request is required.');
      return;
    }
    setBusy(true);
    try {
      await forensicService.create(caseId, {
        reason: form.reason.trim(),
        examinationScope: form.scope.trim() || null,
        requestedEvidence: form.evidenceIds,
        requestedDocuments: form.docIds,
      });
      toast.success('Forensic review requested');
      setForm({ reason: '', scope: '', evidenceIds: [], docIds: [] });
      await Promise.allSettled([fetchRequests()]);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to request forensic review');
    } finally {
      setBusy(false);
    }
  };

  const assignRequest = async () => {
    if (!assignOpenFor || !assignTo) {
      toast.error('Select a forensic officer to assign.');
      return;
    }
    setBusy(true);
    try {
      await forensicService.assign(assignOpenFor, { assignedTo: assignTo });
      toast.success('Forensic request assigned');
      setAssignOpenFor(null);
      setAssignTo('');
      await Promise.allSettled([fetchRequests()]);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to assign forensic request');
    } finally {
      setBusy(false);
    }
  };

  const quickAction = async (actionId, label) => {
    setBusy(true);
    try {
      await actionId();
      toast.success(label);
      await Promise.allSettled([fetchRequests()]);
    } catch (error) {
      toast.error(error?.response?.data?.message || label + ' failed');
    } finally {
      setBusy(false);
    }
  };

  const openFindings = (r) => {
    setFindingsFor(String(r._id));
    setFindingsForm({
      rows: (r.findings || []).length
        ? (r.findings || []).map((f) => ({
            description: f.description || '',
            evidenceId: f.evidenceId?._id || f.evidenceId || '',
            documentId: f.documentId?._id || f.documentId || '',
            toolOrMethod: f.toolOrMethod || '',
          }))
        : emptyFindingsForm().rows,
      limitations: (r.limitations || []).length ? r.limitations : [''],
      artifacts: (r.artifacts || []).map((a) => a?._id || a),
      conclusion: r.conclusion || '',
    });
  };

  const updateRow = (i, field) => (e) =>
    setFindingsForm((f) => ({
      ...f,
      rows: f.rows.map((row, idx) => (idx === i ? { ...row, [field]: e.target.value } : row)),
    }));
  const addFindingRow = () =>
    setFindingsForm((f) => ({ ...f, rows: [...f.rows, emptyFindingsForm().rows[0]] }));
  const removeFindingRow = (i) => () =>
    setFindingsForm((f) => ({ ...f, rows: f.rows.filter((_, idx) => idx !== i) }));
  const setLimitation = (i) => (e) =>
    setFindingsForm((f) => ({ ...f, limitations: f.limitations.map((v, idx) => (idx === i ? e.target.value : v)) }));
  const addLimitation = () => setFindingsForm((f) => ({ ...f, limitations: [...f.limitations, ''] }));
  const removeLimitation = (i) => () =>
    setFindingsForm((f) => ({ ...f, limitations: f.limitations.filter((_, idx) => idx !== i) }));
  const toggleArtifact = (id) => () =>
    setFindingsForm((f) => ({
      ...f,
      artifacts: f.artifacts.includes(id) ? f.artifacts.filter((x) => x !== id) : [...f.artifacts, id],
    }));

  const saveFindings = async () => {
    const rows = findingsForm.rows.filter((r) => r.description.trim());
    if (rows.length === 0 && !findingsForm.conclusion.trim()) {
      toast.error('Record at least one finding or a conclusion.');
      return;
    }
    setBusy(true);
    try {
      await forensicService.recordFindings(findingsFor, {
        findings: rows.map((r) => ({
          description: r.description.trim(),
          evidenceId: r.evidenceId || null,
          documentId: r.documentId || null,
          toolOrMethod: r.toolOrMethod.trim() || null,
        })),
        limitations: findingsForm.limitations.map((v) => v.trim()).filter(Boolean),
        artifacts: findingsForm.artifacts,
        conclusion: findingsForm.conclusion.trim() || null,
      });
      toast.success('Forensic findings recorded');
      setFindingsFor(null);
      setFindingsForm(emptyFindingsForm());
      await Promise.allSettled([fetchRequests()]);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to record findings');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner message="Loading forensic review requests..." />
      </div>
    );
  }

  if (!caseData) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>Case not found or you do not have access.</div>;
  }

  const access = caseData.access || {};
  const isClosed = caseData.status === 'CLOSED';
  const isArchived = caseData.status === 'ARCHIVED';
  const editable = access.canUpdate && !isClosed && !isArchived;

  const caseForensicOfficers = (caseData.assignedOfficers || [])
    .filter((o) => o && o.role === 'FORENSIC_OFFICER')
    .map((o) => {
      const u = o.userId;
      return { _id: u?._id || u, name: u?.name || u?.email || u || 'Forensic Officer', role: 'FORENSIC_OFFICER' };
    })
    .filter((u) => u._id && String(u._id) !== String(me));

  return (
    <div className="space-y-5">
      <div className={`${CASE_GLASS} p-5`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Forensic Review Requests</h3>
        <p className="text-xs text-slate-500 mt-1">
          Forensic examination is conditional and human-initiated — an authorized investigator requests it only when the
          investigation genuinely requires it. AI signals never trigger a request automatically. Completion of a review
          never closes the case.
        </p>
      </div>

      {canCreate && editable && (
        <div className={`${CASE_GLASS} p-5 space-y-4`}>
          <h4 className="text-sm font-semibold text-cyan-300">Request Forensic Review</h4>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Reason (required)</label>
            <textarea
              rows={3}
              className={inputClass}
              placeholder="Why is forensic examination needed for this case?"
              value={form.reason}
              onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Examination Scope (optional)</label>
            <textarea
              rows={2}
              className={inputClass}
              placeholder="What should the forensic examination cover?"
              value={form.scope}
              onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-2">Reference Evidence (this case only)</label>
              <div className="max-h-44 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800/60">
                {evidence.length === 0 && <p className="px-3 py-3 text-xs text-slate-500">No evidence registered for this case yet.</p>}
                {evidence.map((item) => (
                  <label key={item._id} className="flex items-start gap-2 px-3 py-2 hover:bg-slate-100 dark:bg-slate-800/50 cursor-pointer">
                    <input type="checkbox" checked={form.evidenceIds.includes(item._id)} onChange={toggleEvidence(item._id)} />
                    <span className="text-sm text-slate-800 dark:text-slate-200">
                      {item.title}
                      <span className="block text-xs text-slate-500">
                        {item.evidenceNumber} · {evidenceTypeLabel(item.evidenceType)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-2">Reference Documents (this case only)</label>
              <div className="max-h-44 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800/60">
                {documents.length === 0 && <p className="px-3 py-3 text-xs text-slate-500">No documents uploaded to this case yet.</p>}
                {documents.map((doc) => (
                  <label key={doc._id} className="flex items-start gap-2 px-3 py-2 hover:bg-slate-100 dark:bg-slate-800/50 cursor-pointer">
                    <input type="checkbox" checked={form.docIds.includes(doc._id)} onChange={toggleDoc(doc._id)} />
                    <span className="text-sm text-slate-800 dark:text-slate-200">
                      {doc.title || doc.originalFileName}
                      <span className="block text-xs text-slate-500">
                        {documentTypeLabel(doc.documentType)} · {doc.documentNumber}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button className={btnPrimary} onClick={createRequest} disabled={busy || !form.reason.trim()}>
              {busy ? 'Requesting...' : 'Request Forensic Review'}
            </button>
          </div>
        </div>
      )}

      {canView && (
        <div className="space-y-3">
          {requests.length === 0 && (
            <div className={`${CASE_GLASS} text-center py-10 text-slate-600 dark:text-slate-400`}>No forensic review requests for this case.</div>
          )}
          {requests.map((r) => {
            const assignedToMe = r.assignedTo && String(r.assignedTo?._id || r.assignedTo) === String(me);
            const isOpen = String(expanded) === String(r._id);
            const canRecord = canWork && assignedToMe && ['IN_EXAMINATION', 'FINDINGS_RECORDED'].includes(r.status);
            const canComplete = canWork && assignedToMe && r.status === 'FINDINGS_RECORDED'
              && ((r.findings && r.findings.length > 0) || (r.conclusion && r.conclusion.trim()));
            return (
              <div key={r._id} className={`${CASE_GLASS} p-4`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{r.requestNumber}</p>
                      <StatusPill status={r.status} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Requested by {personName(r.requestedBy)} · {formatDateTime(r.createdAt)}
                      {r.assignedTo ? ` · Assigned to ${personName(r.assignedTo)}` : ' · Not yet assigned'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {canAssign && r.status === 'REQUESTED' && (
                      <button className={btnSecondary} onClick={() => setAssignOpenFor(String(r._id))}>
                        Assign
                      </button>
                    )}
                    {canWork && r.status === 'REQUESTED' && !r.assignedTo && (
                      <button className={btnSecondary} disabled={busy} onClick={() => quickAction(() => forensicService.accept(r._id), 'Request accepted')}>
                        Accept
                      </button>
                    )}
                    {canWork && assignedToMe && r.status === 'ASSIGNED' && (
                      <button className={btnSecondary} disabled={busy} onClick={() => quickAction(() => forensicService.start(r._id), 'Examination started')}>
                        Start Examination
                      </button>
                    )}
                    {canRecord && (
                      <button className={btnSecondary} onClick={() => openFindings(r)}>
                        {r.status === 'FINDINGS_RECORDED' ? 'Edit Findings' : 'Record Findings'}
                      </button>
                    )}
                    {canComplete && (
                      <button className={btnPrimary} disabled={busy} onClick={() => quickAction(() => forensicService.complete(r._id), 'Review completed')}>
                        Complete Review
                      </button>
                    )}
                    <button className={btnSecondary} onClick={() => setExpanded(isOpen ? null : String(r._id))}>
                      {isOpen ? 'Collapse' : 'Details'}
                    </button>
                  </div>
                </div>

                <p className="mt-3 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{r.reason}</p>

                {(r.evidenceCount > 0 || r.documentCount > 0) && (
                  <p className="mt-2 text-xs text-slate-500">
                    References: {r.evidenceCount} evidence · {r.documentCount} document
                  </p>
                )}

                {isOpen && (
                  <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-4 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
                    <div>
                      <InfoRow label="Examination Scope" value={r.examinationScope} />
                      <InfoRow
                        label="Assigned At"
                        value={r.assignedAt ? `${formatDateTime(r.assignedAt)} by ${personName(r.assignedBy)}` : '-'}
                      />
                      <InfoRow label="Completed At" value={r.completedAt ? formatDateTime(r.completedAt) : '-'} />
                    </div>
                    <div>
                      <InfoRow label="Requested Evidence" value={(r.requestedEvidence || []).map((e) => e.title || e.evidenceNumber).join(', ')} />
                      <InfoRow label="Requested Documents" value={(r.requestedDocuments || []).map((d) => d.title || d.documentNumber).join(', ')} />
                      <InfoRow label="Artifacts" value={(r.artifacts || []).map((a) => a.title || a.documentNumber).join(', ')} />
                    </div>
                    <div className="md:col-span-2">
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Findings</p>
                      {(r.findings || []).length === 0 && <p className="text-sm text-slate-500 mt-1">No findings recorded.</p>}
                      {(r.findings || []).map((f, i) => (
                        <div key={i} className="mt-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 px-3 py-2">
                          <p className="text-sm text-slate-800 dark:text-slate-200">{f.description}</p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            {f.toolOrMethod ? `Method: ${f.toolOrMethod} · ` : ''}
                            {f.evidenceId ? `Evidence: ${f.evidenceId.title || f.evidenceId.evidenceNumber || f.evidenceId} · ` : ''}
                            {f.documentId ? `Document: ${f.documentId.title || f.documentId.documentNumber || f.documentId} · ` : ''}
                            {formatDateTime(f.recordedAt)} by {personName(f.recordedBy)}
                          </p>
                        </div>
                      ))}
                      <div className="mt-3">
                        <InfoRow label="Limitations" value={(r.limitations || []).join(' · ')} />
                      </div>
                      <div className="mt-2">
                        <InfoRow label="Forensic Conclusion" value={r.conclusion} />
                      </div>
                      <p className="mt-2 text-[11px] text-slate-500">
                        Findings are technical examination observations. They never determine guilt, authenticity of the whole
                        case, or legal outcome, and AI is advisory only.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {assignOpenFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/70 p-4">
          <div className={`${CASE_GLASS} w-full max-w-md p-5`}>
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-3">Assign Forensic Officer</h4>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Forensic Officer</label>
            <select className={inputClass} value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
              <option value="">Select officer...</option>
              {caseForensicOfficers.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name} ({u.role})
                </option>
              ))}
            </select>
            {caseForensicOfficers.length === 0 && (
              <p className="mt-3 text-[11px] text-slate-500">
                No FORENSIC_OFFICER is assigned to this case yet. Add a forensic officer to the case team first, or the
                forensic officer can claim this request by accepting it.
              </p>
            )}
            <div className="flex justify-end gap-3 mt-4">
              <button className={btnSecondary} onClick={() => { setAssignOpenFor(null); setAssignTo(''); }}>
                Cancel
              </button>
              <button className={btnPrimary} onClick={assignRequest} disabled={busy || !assignTo}>
                Assign
              </button>
            </div>
          </div>
        </div>
      )}

      {findingsFor && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 dark:bg-slate-950/70 p-4">
          <div className={`${CASE_GLASS} w-full max-w-3xl mx-auto my-6 p-5 space-y-4`}>
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Record Forensic Findings</h4>
              <span className="text-xs text-slate-500">Technical findings only — no guilt or legal conclusions.</span>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-slate-600 dark:text-slate-400">Findings</label>
                <button className={btnSecondary} onClick={addFindingRow}>+ Add Finding</button>
              </div>
              {findingsForm.rows.map((row, i) => (
                <div key={i} className="rounded-md border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-3 mb-2 space-y-2">
                  <textarea
                    rows={2}
                    className={inputClass}
                    placeholder="What was examined and what was observed..."
                    value={row.description}
                    onChange={updateRow(i, 'description')}
                  />
                  <div className="flex flex-wrap gap-2">
                    <input
                      className={`${inputClass} flex-1 min-w-40`}
                      placeholder="Tool / method (e.g. hash verification utility)"
                      value={row.toolOrMethod}
                      onChange={updateRow(i, 'toolOrMethod')}
                    />
                    <select
                      className={`${inputClass} flex-1 min-w-40`}
                      value={row.evidenceId}
                      onChange={updateRow(i, 'evidenceId')}
                    >
                      <option value="">No evidence reference</option>
                      {evidence.map((item) => (
                        <option key={item._id} value={item._id}>
                          {item.title || item.evidenceNumber}
                        </option>
                      ))}
                    </select>
                    <select
                      className={`${inputClass} flex-1 min-w-40`}
                      value={row.documentId}
                      onChange={updateRow(i, 'documentId')}
                    >
                      <option value="">No document reference</option>
                      {documents.map((doc) => (
                        <option key={doc._id} value={doc._id}>
                          {doc.title || doc.originalFileName}
                        </option>
                      ))}
                    </select>
                    <button className={btnSecondary} onClick={removeFindingRow(i)}>Remove</button>
                  </div>
                </div>
              ))}
              {findingsForm.rows.length === 0 && <p className="text-xs text-slate-500">No findings yet.</p>}
            </div>

            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-2">Derived Examination Artifacts (documents on this case)</label>
              <div className="max-h-36 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800/60">
                {documents.length === 0 && <p className="px-3 py-3 text-xs text-slate-500">No documents available.</p>}
                {documents.map((doc) => (
                  <label key={doc._id} className="flex items-start gap-2 px-3 py-2 hover:bg-slate-100 dark:bg-slate-800/50 cursor-pointer">
                    <input type="checkbox" checked={findingsForm.artifacts.includes(doc._id)} onChange={toggleArtifact(doc._id)} />
                    <span className="text-sm text-slate-800 dark:text-slate-200">
                      {doc.title || doc.originalFileName}
                      <span className="block text-xs text-slate-500">{doc.documentNumber}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-slate-600 dark:text-slate-400">Limitations</label>
                <button className={btnSecondary} onClick={addLimitation}>+ Add Limitation</button>
              </div>
              {findingsForm.limitations.map((lim, i) => (
                <div key={i} className="flex gap-2 mb-2">
                  <input className={inputClass} placeholder="Scope / constraint of the examination..." value={lim} onChange={setLimitation(i)} />
                  <button className={btnSecondary} onClick={removeLimitation(i)}>Remove</button>
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Forensic Conclusion (technical assessment)</label>
              <textarea
                rows={2}
                className={inputClass}
                placeholder="Technical assessment of the examined material (advisory — never a legal verdict)..."
                value={findingsForm.conclusion}
                onChange={(e) => setFindingsForm((f) => ({ ...f, conclusion: e.target.value }))}
              />
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button className={btnSecondary} onClick={() => { setFindingsFor(null); setFindingsForm(emptyFindingsForm()); }}>
                Cancel
              </button>
              <button className={btnPrimary} onClick={saveFindings} disabled={busy}>
                {busy ? 'Saving...' : 'Save Findings'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}