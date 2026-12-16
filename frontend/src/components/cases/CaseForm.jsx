import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import LoadingSpinner from '../common/LoadingSpinner';
import {
  CASE_TYPE_OPTIONS,
  PRIORITY_OPTIONS,
  SENSITIVITY_OPTIONS,
} from '../../utils/caseOptions';

const INPUT_CLASS =
  'detectra-input w-full rounded-md px-3 py-2 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500';
const LABEL_CLASS = 'block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1';
const BTN_SECONDARY =
  'px-4 py-2 text-sm border border-slate-600 rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed';

const emptyForm = {
  title: '',
  description: '',
  type: 'CRIMINAL_INVESTIGATION',
  category: '',
  location: '',
  incidentDate: '',
  priority: 'MEDIUM',
  sensitivity: 'NORMAL',
  tags: '',
};

export default function CaseForm({ open, onClose, onSaved, initialData }) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      if (initialData) {
        setForm({
          title: initialData.title || '',
          description: initialData.description || '',
          type: initialData.type || 'CRIMINAL_INVESTIGATION',
          category: initialData.category || '',
          location: initialData.location || '',
          incidentDate: initialData.incidentDate ? new Date(initialData.incidentDate).toISOString().slice(0, 10) : '',
          priority: initialData.priority || 'MEDIUM',
          sensitivity: initialData.sensitivity || 'NORMAL',
          tags: (initialData.tags || []).join(', '),
        });
      } else {
        setForm(emptyForm);
      }
    }
  }, [open, initialData]);

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.title.trim() || !form.description.trim() || !form.type) {
      setError('Title, description and case type are required.');
      return;
    }

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      type: form.type,
      category: form.category.trim() || undefined,
      location: form.location.trim() || undefined,
      incidentDate: form.incidentDate ? new Date(form.incidentDate).toISOString() : undefined,
      priority: form.priority,
      sensitivity: form.sensitivity,
      tags: form.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    };

    setSaving(true);
    try {
      if (initialData) {
        await (await import('../../services/case.service')).default.update(initialData._id, payload);
      } else {
        await (await import('../../services/case.service')).default.create(payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      const message =
        err?.response?.data?.message || (initialData ? 'Failed to update case.' : 'Failed to create case.');
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={open} onClose={onClose} title={initialData ? 'Edit Case' : 'Create Case'} size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {!initialData && (
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            The authenticated user becomes the case creator and investigator of record. Operational
            cases are created by Investigation Officers; reviewer and specialist roles are assigned
            separately.
          </p>
        )}
        {error && (
          <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">
            {error}
          </div>
        )}

        <div>
          <label className={LABEL_CLASS}>Title *</label>
          <input className={INPUT_CLASS} value={form.title} onChange={handleChange('title')} maxLength={200} />
        </div>

        <div>
          <label className={LABEL_CLASS}>Description *</label>
          <textarea
            className={INPUT_CLASS}
            rows={4}
            value={form.description}
            onChange={handleChange('description')}
            maxLength={5000}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLASS}>Case Type *</label>
            <select className={INPUT_CLASS} value={form.type} onChange={handleChange('type')}>
              {CASE_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Category</label>
            <input className={INPUT_CLASS} value={form.category} onChange={handleChange('category')} maxLength={200} />
          </div>
          <div>
            <label className={LABEL_CLASS}>Priority</label>
            <select className={INPUT_CLASS} value={form.priority} onChange={handleChange('priority')}>
              {PRIORITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Sensitivity</label>
            <select className={INPUT_CLASS} value={form.sensitivity} onChange={handleChange('sensitivity')}>
              {SENSITIVITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Incident Date</label>
            <input type="date" className={INPUT_CLASS} value={form.incidentDate} onChange={handleChange('incidentDate')} />
          </div>
          <div>
            <label className={LABEL_CLASS}>Location</label>
            <input className={INPUT_CLASS} value={form.location} onChange={handleChange('location')} maxLength={300} />
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS}>Tags (comma separated)</label>
          <input className={INPUT_CLASS} value={form.tags} onChange={handleChange('tags')} placeholder="e.g. high-profile, urgent" />
        </div>

        <div className="flex justify-end space-x-3 pt-2">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="detectra-btn-primary px-4 py-2 text-sm rounded-md text-white disabled:opacity-60 inline-flex items-center"
          >
            {saving && <LoadingSpinner small />}
            {initialData ? 'Save Changes' : 'Create Case'}
          </button>
        </div>
      </form>
    </Modal>
  );
}