import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import LoadingSpinner from '../common/LoadingSpinner';
import caseService from '../../services/case.service';
import documentService from '../../services/document.service';
import evidenceService from '../../services/evidence.service';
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

function InfoRow({ label, value }) {
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900 dark:text-slate-100 mt-0.5">{value || '-'}</dd>
    </div>
  );
}

function emptyForm() {
  return {
    summary: '',
    activities: [],
    findings: [],
    supportingDocuments: [],
    supportingEvidence: [],
    outstandingIssues: [],
    recommendation: '',
    aiAdvisoryNotes: '',
  };
}

export default function InvestigationReportPanel({ caseId }) {
  const [caseData, setCaseData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [evidence, setEvidence] = useState([]);
  const [form, setForm] = useState(emptyForm());

  const fetchCase = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await caseService.getById(caseId);
      const data = resp.data.data;
      setCaseData(data);
      const report = data.investigationReport || emptyForm();
      setForm({
        summary: report.summary || '',
        activities: (report.activities || []).map((a) => ({
          description: a.description || '',
          date: a.date ? String(a.date).slice(0, 10) : '',
        })),
        findings: (report.findings || []).map((f) => ({
          description: f.description || '',
          severity: f.severity || '',
        })),
        supportingDocuments: (report.supportingDocuments || []).map((d) => d?._id || d),
        supportingEvidence: (report.supportingEvidence || []).map((e) => e?._id || e),
        outstandingIssues: report.outstandingIssues || [],
        recommendation: report.recommendation || '',
        aiAdvisoryNotes: report.aiAdvisoryNotes || '',
      });
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to load case');
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  // Real case-scoped lists only — the report pickers never fabricate material.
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
    fetchCase();
    fetchMaterial();
  }, [fetchCase, fetchMaterial]);

  const setField = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const updateRow = (listKey) => (i, field) => (e) =>
    setForm((f) => ({
      ...f,
      [listKey]: f[listKey].map((row, idx) => (idx === i ? { ...row, [field]: e.target.value } : row)),
    }));

  const removeRow = (listKey) => (i) => () =>
    setForm((f) => ({ ...f, [listKey]: f[listKey].filter((_, idx) => idx !== i) }));

  const addActivity = () => setForm((f) => ({ ...f, activities: [...f.activities, { description: '', date: '' }] }));
  const addFinding = () => setForm((f) => ({ ...f, findings: [...f.findings, { description: '', severity: '' }] }));
  const addIssue = () => setForm((f) => ({ ...f, outstandingIssues: [...f.outstandingIssues, ''] }));
  const setIssue = (i) => (e) =>
    setForm((f) => ({
      ...f,
      outstandingIssues: f.outstandingIssues.map((v, idx) => (idx === i ? e.target.value : v)),
    }));
  const removeIssue = (i) => () =>
    setForm((f) => ({ ...f, outstandingIssues: f.outstandingIssues.filter((_, idx) => idx !== i) }));

  const toggleDoc = (id) => () =>
    setForm((f) => ({
      ...f,
      supportingDocuments: f.supportingDocuments.includes(id)
        ? f.supportingDocuments.filter((x) => x !== id)
        : [...f.supportingDocuments, id],
    }));

  const toggleEvidence = (id) => () =>
    setForm((f) => ({
      ...f,
      supportingEvidence: f.supportingEvidence.includes(id)
        ? f.supportingEvidence.filter((x) => x !== id)
        : [...f.supportingEvidence, id],
    }));

  const payload = () => ({
    summary: form.summary.trim(),
    activities: form.activities
      .map((a) => (a.description.trim() ? { description: a.description.trim(), ...(a.date ? { date: a.date } : {}) } : null))
      .filter(Boolean),
    findings: form.findings
      .map((f) => (f.description.trim()
        ? { description: f.description.trim(), ...(f.severity.trim() ? { severity: f.severity.trim() } : {}) }
        : null))
      .filter(Boolean),
    supportingDocuments: form.supportingDocuments,
    supportingEvidence: form.supportingEvidence,
    outstandingIssues: form.outstandingIssues.map((v) => v.trim()).filter(Boolean),
    recommendation: form.recommendation.trim(),
    aiAdvisoryNotes: form.aiAdvisoryNotes.trim(),
  });

  const saveReport = async () => {
    setSaving(true);
    try {
      await caseService.saveInvestigationReport(caseId, payload());
      toast.success('Investigation report saved');
      await fetchCase();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to save investigation report');
    } finally {
      setSaving(false);
    }
  };

  const submitReport = async () => {
    if (!payload().summary) {
      toast.error('Add a report summary before submitting for review.');
      return;
    }
    setSubmitting(true);
    try {
      await caseService.submitInvestigationReport(caseId);
      toast.success('Investigation submitted for review');
      await fetchCase();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to submit investigation');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner message="Loading investigation report..." />
      </div>
    );
  }

  if (!caseData) {
    return <div className={`${CASE_GLASS} text-center py-12 text-slate-600 dark:text-slate-400`}>Case not found or you do not have access.</div>;
  }

  const report = caseData.investigationReport;
  const access = caseData.access || {};
  const isClosed = caseData.status === 'CLOSED';
  const isArchived = caseData.status === 'ARCHIVED';
  const canEdit = access.canUpdate && !isClosed && !isArchived;

  return (
    <div className="space-y-5">
      <div className={`${CASE_GLASS} p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Investigation Report</h3>
            <p className="text-xs text-slate-500 mt-1">
              The working record completed by the investigating officer before a case is submitted for review.
            </p>
          </div>
          {report && (
            <span className="text-xs text-slate-600 dark:text-slate-400">
              Version {report.version || 1}
              {report.updatedAt ? ` · Updated ${formatDateTime(report.updatedAt)}` : ''}
              {report.updatedBy ? ` by ${personName(report.updatedBy)}` : ''}
            </span>
          )}
        </div>

        {report && report.submittedAt && (
          <div className="mt-4 rounded-md border border-purple-500/30 bg-purple-500/10 px-4 py-3 text-sm text-purple-200">
            Submitted for review on {formatDateTime(report.submittedAt)}
            {report.submittedBy ? ` by ${personName(report.submittedBy)}` : ''}. Further edits require moving the case
            back to investigation.
          </div>
        )}
      </div>

      {!canEdit && (
        <div className={`${CASE_GLASS} p-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2`}>
          <div className="md:col-span-2">
            <InfoRow label="Summary" value={report ? report.summary : 'No investigation report yet.'} />
          </div>
          {report && (
            <>
              <div>
                <InfoRow
                  label="Activities"
                  value={report.activities?.length ? report.activities.map((a) => a.description).join(' · ') : '-'}
                />
              </div>
              <div>
                <InfoRow
                  label="Findings"
                  value={report.findings?.length ? report.findings.map((f) => f.description).join(' · ') : '-'}
                />
              </div>
              <div>
                <InfoRow
                  label="Supporting Documents"
                  value={report.supportingDocuments?.length ? report.supportingDocuments.map((d) => d.title || d.originalFileName).join(', ') : '-'}
                />
              </div>
              <div>
                <InfoRow
                  label="Supporting Evidence"
                  value={report.supportingEvidence?.length ? report.supportingEvidence.map((e) => e.title).join(', ') : '-'}
                />
              </div>
              <div>
                <InfoRow label="Outstanding Issues" value={report.outstandingIssues?.join(' · ')} />
              </div>
              <div>
                <InfoRow label="Recommendation" value={report.recommendation} />
              </div>
              <div className="md:col-span-2">
                <InfoRow label="AI Advisory Notes" value={report.aiAdvisoryNotes} />
              </div>
            </>
          )}
        </div>
      )}

      {canEdit && (
        <div className={`${CASE_GLASS} p-5 space-y-5`}>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Summary (required to submit)</label>
            <textarea
              rows={4}
              className={inputClass}
              placeholder="Concise summary of the investigation and its conclusions..."
              value={form.summary}
              onChange={setField('summary')}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-slate-600 dark:text-slate-400">Investigation Activities</label>
              <button className={btnSecondary} onClick={addActivity}>
                + Add Activity
              </button>
            </div>
            {form.activities.map((row, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input
                  className={inputClass}
                  placeholder="What was done (interview, site visit, lab request...)"
                  value={row.description}
                  onChange={updateRow('activities')(i, 'description')}
                />
                <input
                  className={`${inputClass} w-44`}
                  type="date"
                  value={row.date}
                  onChange={updateRow('activities')(i, 'date')}
                />
                <button className={btnSecondary} onClick={removeRow('activities')(i)}>
                  Remove
                </button>
              </div>
            ))}
            {form.activities.length === 0 && <p className="text-xs text-slate-500">No activities recorded.</p>}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-slate-600 dark:text-slate-400">Findings</label>
              <button className={btnSecondary} onClick={addFinding}>
                + Add Finding
              </button>
            </div>
            {form.findings.map((row, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input
                  className={inputClass}
                  placeholder="Evidence-backed finding..."
                  value={row.description}
                  onChange={updateRow('findings')(i, 'description')}
                />
                <input
                  className={`${inputClass} w-40`}
                  placeholder="Severity"
                  value={row.severity}
                  onChange={updateRow('findings')(i, 'severity')}
                />
                <button className={btnSecondary} onClick={removeRow('findings')(i)}>
                  Remove
                </button>
              </div>
            ))}
            {form.findings.length === 0 && <p className="text-xs text-slate-500">No findings recorded.</p>}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-2">Supporting Documents (this case only)</label>
              <div className="max-h-48 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800/60">
                {documents.length === 0 && (
                  <p className="px-3 py-3 text-xs text-slate-500">No documents uploaded to this case yet.</p>
                )}
                {documents.map((doc) => (
                  <label key={doc._id} className="flex items-start gap-2 px-3 py-2 hover:bg-slate-100 dark:bg-slate-800/50 cursor-pointer">
                    <input type="checkbox" checked={form.supportingDocuments.includes(doc._id)} onChange={toggleDoc(doc._id)} />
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

            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-2">Supporting Evidence (this case only)</label>
              <div className="max-h-48 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800/60">
                {evidence.length === 0 && (
                  <p className="px-3 py-3 text-xs text-slate-500">No evidence registered for this case yet.</p>
                )}
                {evidence.map((item) => (
                  <label key={item._id} className="flex items-start gap-2 px-3 py-2 hover:bg-slate-100 dark:bg-slate-800/50 cursor-pointer">
                    <input type="checkbox" checked={form.supportingEvidence.includes(item._id)} onChange={toggleEvidence(item._id)} />
                    <span className="text-sm text-slate-800 dark:text-slate-200">
                      {item.title}
                      <span className="block text-xs text-slate-500">
                        {evidenceTypeLabel(item.evidenceType)} · {item.evidenceNumber}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-slate-600 dark:text-slate-400">Outstanding Issues</label>
              <button className={btnSecondary} onClick={addIssue}>
                + Add Issue
              </button>
            </div>
            {form.outstandingIssues.map((issue, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input className={inputClass} placeholder="Open issue / pending item..." value={issue} onChange={setIssue(i)} />
                <button className={btnSecondary} onClick={removeIssue(i)}>
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Recommendation</label>
            <textarea
              rows={2}
              className={inputClass}
              placeholder="Recommended next step (e.g. proceed to review, request spec exam)..."
              value={form.recommendation}
              onChange={setField('recommendation')}
            />
          </div>

          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">AI Advisory Notes</label>
            <textarea
              rows={2}
              className={inputClass}
              placeholder="Notes on AI advisory inputs the investigator considered (advisory only, never deciding)..."
              value={form.aiAdvisoryNotes}
              onChange={setField('aiAdvisoryNotes')}
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button className={btnSecondary} onClick={saveReport} disabled={saving || submitting}>
              {saving ? 'Saving...' : 'Save Draft'}
            </button>
            <button
              className={btnPrimary}
              onClick={submitReport}
              disabled={submitting || saving || !form.summary.trim()}
              title={form.summary.trim() ? '' : 'A summary is required to submit for review'}
            >
              {submitting ? 'Submitting...' : 'Submit for Review'}
            </button>
            {!form.summary.trim() && (
              <span className="text-xs text-slate-500">A summary is required before submitting for review.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}