import React, { useState } from 'react';
import toast from 'react-hot-toast';
import documentService from '../../services/document.service';
import caseService from '../../services/case.service';
import { DOCUMENT_TYPE_OPTIONS } from '../../utils/documentOptions';
import { SENSITIVITY_OPTIONS } from '../../utils/caseOptions';
import { DocumentPlusIcon, CloudArrowUpIcon } from '@heroicons/react/24/outline';

const inputClass = 'detectra-input rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 w-full';
const labelClass = 'block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1';
const btnPrimary = 'detectra-btn-primary px-4 py-2 text-sm rounded-md text-white font-medium disabled:opacity-60';
const btnSecondary =
  'px-4 py-2 text-sm border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors';

const ACCEPTED_TYPES = '.pdf,.jpg,.jpeg,.png,.tif,.tiff,.doc,.docx,.mp3,.mp4';

// Mirrors backend MIME_ALLOWLIST so rejected uploads fail fast client-side.
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/tiff',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'video/mp4',
  'audio/mpeg',
];

export default function DocumentUpload({ fixedCaseId, versionOf, onUploaded, onCancel }) {
  const [file, setFile] = useState(null);
  const [caseId, setCaseId] = useState(fixedCaseId || '');
  const [cases, setCases] = useState([]);
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [sensitivity, setSensitivity] = useState('NORMAL');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [tags, setTags] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = React.useRef(false);

  // Load case options only when a free case selector is needed
  const loadCases = async () => {
    if (versionOf) return;
    if (fixedCaseId) {
      setCaseId(fixedCaseId);
      return;
    }
    try {
      const resp = await caseService.getAll({ limit: 200, includeClosed: true });
      const rows = Array.isArray(resp.data.data.cases) ? resp.data.data.cases : [];
      // Archived and soft-deleted cases cannot receive documents (backend rejects with 400).
      const uploadable = rows.filter((c) => c && c.status !== 'ARCHIVED' && !(c.deleted && c.deleted.isDeleted));
      setCases(uploadable);
    } catch {
      setCases([]);
    }
  };

  React.useEffect(() => {
    loadCases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedCaseId, versionOf]);

  const submit = async (e) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!file) {
      toast.error('Select a file to upload.');
      return;
    }
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      toast.error('This file type is not supported. Use PDF, images, DOC/DOCX, MP3 or MP4.');
      return;
    }
    if (!versionOf && !caseId) {
      toast.error('Select the case this document belongs to.');
      return;
    }
    if (!versionOf) {
      const selected = cases.find((c) => c && c._id === caseId);
      if (selected && selected.status === 'ARCHIVED') {
        toast.error('This case is archived and cannot receive documents.');
        return;
      }
      if (selected && selected.deleted && selected.deleted.isDeleted) {
        toast.error('This case has been deleted and cannot receive documents.');
        return;
      }
    }
    if (!title.trim()) {
      toast.error('A title is required.');
      return;
    }
    if (!documentType && !versionOf) {
      toast.error('Select a document type.');
      return;
    }

    const form = new FormData();
    form.append('file', file);
    if (versionOf) {
      if (title.trim()) form.append('title', title.trim());
    } else {
      form.append('caseId', caseId);
      form.append('title', title.trim());
      form.append('documentType', documentType);
      form.append('sensitivity', sensitivity);
    }
    if (description.trim()) form.append('description', description.trim());
    if (category.trim()) form.append('category', category.trim());
    if (tags.trim()) {
      tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 50).forEach((t) => form.append('tags', t.slice(0, 50)));
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const resp = versionOf
        ? await documentService.createVersion(versionOf, form)
        : await documentService.upload(form);
      toast.success(versionOf ? 'New version created' : 'Document uploaded successfully');
      setFile(null);
      setTitle('');
      setDocumentType('');
      setDescription('');
      setCategory('');
      setTags('');
      onUploaded?.(resp.data.data);
    } catch (error) {
      const data = error?.response?.data;
      const firstValidationError = data?.errors && data.errors[0]?.msg;
      toast.error(data?.message || firstValidationError || 'Upload failed');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelClass}>
          File <span className="text-red-400">*</span>
        </label>
        <label
          className={`${inputClass} file-btn cursor-pointer flex items-center gap-2 file:mr-3 file:px-4 file:py-2 file:text-sm file:rounded-md file:border-0 file:bg-cyan-500/10 file:text-cyan-300 hover:file:bg-cyan-500/20 ${
            file ? 'text-slate-900 dark:text-white' : 'text-slate-500'
          }`}
        >
          <DocumentPlusIcon className="w-5 h-5 text-cyan-400 shrink-0" aria-hidden="true" />
          {file ? file.name : 'Choose a file or drag it here...'}
          <input
            type="file"
            accept={ACCEPTED_TYPES}
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="sr-only"
          />
        </label>
        {file && (
          <p className="text-xs text-slate-500 mt-1">
            {file.name} · {(file.size / 1024).toFixed(1)} KB · Max 50 MB (PDF, images, DOC/DOCX, MP3, MP4)
          </p>
        )}
      </div>

      {!fixedCaseId && !versionOf && (
        <div>
          <label className={labelClass}>
            Case <span className="text-red-400">*</span>
          </label>
          <select value={caseId} onChange={(e) => setCaseId(e.target.value)} className={inputClass}>
            <option value="">Select a case...</option>
            {cases.map((c) => (
              <option key={c._id} value={c._id}>
                {c.caseNumber} — {c.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {!versionOf && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className={labelClass}>
              Title <span className="text-red-400">*</span>
            </label>
            <input
              className={inputClass}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. FIR scanned copy"
              maxLength={200}
            />
          </div>
          <div>
            <label className={labelClass}>
              Type <span className="text-red-400">*</span>
            </label>
            <select value={documentType} onChange={(e) => setDocumentType(e.target.value)} className={inputClass}>
              <option value="">Select...</option>
              {DOCUMENT_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {versionOf && (
        <div>
          <label className={labelClass}>Title (optional — inherits from current version if empty)</label>
          <input
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Corrected statement"
            maxLength={200}
          />
        </div>
      )}

      {!versionOf && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>
              Sensitivity <span className="text-red-400">*</span>
            </label>
            <select value={sensitivity} onChange={(e) => setSensitivity(e.target.value)} className={inputClass}>
              {SENSITIVITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Category</label>
            <input
              className={inputClass}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Optional"
              maxLength={200}
            />
          </div>
        </div>
      )}

      <div>
        <label className={labelClass}>Tags</label>
        <input
          className={inputClass}
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="Comma separated (e.g. medical, scanned)"
        />
      </div>

      <div>
        <label className={labelClass}>Description</label>
        <textarea
          rows={3}
          maxLength={5000}
          className={inputClass}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="flex justify-end space-x-3 pt-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className={btnSecondary}>
            Cancel
          </button>
        )}
        <button type="submit" disabled={submitting} className={`${btnPrimary} inline-flex items-center gap-1.5`}>
          {submitting ? (
            'Uploading...'
          ) : (
            <>
              <CloudArrowUpIcon className="w-4 h-4" aria-hidden="true" />
              Upload Document
            </>
          )}
        </button>
      </div>
    </form>
  );
}