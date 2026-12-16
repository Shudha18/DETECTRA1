import React, { useState } from 'react';
import toast from 'react-hot-toast';
import evidenceService from '../../services/evidence.service';
import caseService from '../../services/case.service';
import { EVIDENCE_TYPE_OPTIONS } from '../../utils/evidenceOptions';
import { SENSITIVITY_OPTIONS } from '../../utils/caseOptions';

const inputClass = 'detectra-input rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const labelClass = 'block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1';

const ACCEPTED_TYPES = '.pdf,.jpg,.jpeg,.png,.tif,.tiff,.doc,.docx,.mp3,.mp4';

export default function EvidenceUpload({ fixedCaseId, onUploaded, onCancel }) {
  const [file, setFile] = useState(null);
  const [caseId, setCaseId] = useState(fixedCaseId || '');
  const [cases, setCases] = useState([]);
  const [title, setTitle] = useState('');
  const [evidenceType, setEvidenceType] = useState('');
  const [sensitivity, setSensitivity] = useState('NORMAL');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [source, setSource] = useState('');
  const [collectionMethod, setCollectionMethod] = useState('');
  const [collectionLocation, setCollectionLocation] = useState('');
  const [collectionDate, setCollectionDate] = useState('');
  const [tags, setTags] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadCases = async () => {
    if (fixedCaseId) {
      setCaseId(fixedCaseId);
      return;
    }
    try {
      const resp = await caseService.getAll({ limit: 200, includeClosed: true });
      const rows = Array.isArray(resp.data.data.cases) ? resp.data.data.cases : [];
      setCases(rows);
    } catch {
      setCases([]);
    }
  };

  React.useEffect(() => {
    loadCases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedCaseId]);

  const submit = async (e) => {
    e.preventDefault();
    if (!file) {
      toast.error('Select a file to register.');
      return;
    }
    if (!caseId) {
      toast.error('Select the case this evidence belongs to.');
      return;
    }
    if (!title.trim()) {
      toast.error('A title is required.');
      return;
    }
    if (!evidenceType) {
      toast.error('Select an evidence type.');
      return;
    }

    const form = new FormData();
    form.append('file', file);
    form.append('caseId', caseId);
    form.append('title', title.trim());
    form.append('evidenceType', evidenceType);
    form.append('sensitivity', sensitivity);
    if (description.trim()) form.append('description', description.trim());
    if (category.trim()) form.append('category', category.trim());
    if (source.trim()) form.append('source', source.trim());
    if (collectionMethod.trim()) form.append('collectionMethod', collectionMethod.trim());
    if (collectionLocation.trim()) form.append('collectionLocation', collectionLocation.trim());
    if (collectionDate) form.append('collectionDate', new Date(collectionDate).toISOString());
    const tagList = tags.split(',').map((t) => t.trim()).filter(Boolean);
    if (tagList.length) form.append('tags', JSON.stringify(tagList));

    setSubmitting(true);
    try {
      const resp = await evidenceService.register(form);
      toast.success('Evidence registered successfully');
      setFile(null);
      setTitle('');
      setEvidenceType('');
      setDescription('');
      setCategory('');
      setSource('');
      setCollectionMethod('');
      setCollectionLocation('');
      setCollectionDate('');
      setTags('');
      onUploaded?.(resp.data.data);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className={labelClass}>
          File <span className="text-red-400">*</span>
        </label>
        <input
          type="file"
          accept={ACCEPTED_TYPES}
          onChange={(e) => setFile(e.target.files?.[0] || null)}
          className={`${inputClass} file:mr-3 file:px-4 file:py-2 file:text-sm file:rounded-md file:border-0 file:bg-cyan-500/10 file:text-cyan-300 hover:file:bg-cyan-500/20`}
        />
        {file && (
          <p className="text-xs text-slate-500 mt-1">
            {file.name} · {(file.size / 1024).toFixed(1)} KB · Max 25 MB (PDF, images, DOC/DOCX, MP3, MP4)
          </p>
        )}
      </div>

      {!fixedCaseId && (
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="sm:col-span-2">
          <label className={labelClass}>
            Title <span className="text-red-400">*</span>
          </label>
          <input
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Seized phone extraction"
            maxLength={200}
          />
        </div>
        <div>
          <label className={labelClass}>
            Type <span className="text-red-400">*</span>
          </label>
          <select value={evidenceType} onChange={(e) => setEvidenceType(e.target.value)} className={inputClass}>
            <option value="">Select...</option>
            {EVIDENCE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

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

      <div>
        <label className={labelClass}>Source</label>
        <input
          className={inputClass}
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="Where did this evidence come from?"
          maxLength={500}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className={labelClass}>Collection Method</label>
          <input
            className={inputClass}
            value={collectionMethod}
            onChange={(e) => setCollectionMethod(e.target.value)}
            placeholder="e.g. Forensic extraction"
            maxLength={500}
          />
        </div>
        <div>
          <label className={labelClass}>Location</label>
          <input
            className={inputClass}
            value={collectionLocation}
            onChange={(e) => setCollectionLocation(e.target.value)}
            placeholder="Where collected"
            maxLength={300}
          />
        </div>
        <div>
          <label className={labelClass}>Collected Date</label>
          <input
            type="date"
            className={inputClass}
            value={collectionDate}
            onChange={(e) => setCollectionDate(e.target.value)}
          />
        </div>
      </div>

      <div>
        <label className={labelClass}>Tags</label>
        <input
          className={inputClass}
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="Comma separated (e.g. seized, phone)"
        />
      </div>

      <div>
        <label className={labelClass}>Description</label>
        <textarea rows={3} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>

      <div className="flex justify-end space-x-3 pt-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm border border-slate-600/60 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-700/40 transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="detectra-btn-primary px-4 py-2 text-sm rounded-md text-white disabled:opacity-60"
        >
          {submitting ? 'Registering...' : 'Register Evidence'}
        </button>
      </div>
    </form>
  );
}