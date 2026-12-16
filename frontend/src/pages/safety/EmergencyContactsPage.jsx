import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  PhoneIcon, PlusIcon, PencilIcon, TrashIcon, CheckCircleIcon,
  UserGroupIcon, XMarkIcon,
} from '@heroicons/react/24/outline';
import emergencyService from '../../services/emergency.service';
import WomenSafetyPageShell, { SafetyPanelState } from '../../components/safety/WomenSafetyPageShell';
import { describeApiError } from '../../utils/requestErrors';

const RELATIONSHIPS = ['Parent', 'Sibling', 'Partner', 'Friend', 'Guardian', 'Other'];

// Mirror of the backend normalizer: optional '+', 7-15 digits total, accepts
// spaces / dashes / parentheses / dots. Server remains the authority.
const isValidPhone = (raw) => {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 40 || !/^[0-9+\s()\-.]+$/.test(s)) return false;
  const normalized = s.replace(/[\s()\-.]+/g, '');
  return /^\+?\d{7,15}$/.test(normalized);
};

const EMPTY_FORM = {
  name: '', phone: '', relationship: '', email: '',
  isPrimary: false, consentToShareInEmergency: true,
};

export default function EmergencyContactsPage() {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await emergencyService.listContacts();
      setContacts(res?.data?.data || res?.data || []);
    } catch (err) {
      setError(describeApiError(err, 'Unable to load emergency contacts.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setEditingId(null);
    setShowForm(false);
  };

  const setField = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFormErrors((e) => ({ ...e, [key]: undefined }));
  };

  const openAdd = () => {
    if (showForm && !editingId) { resetForm(); return; }
    resetForm();
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const startEdit = (c) => {
    setForm({
      name: c.name || '',
      phone: c.phone || '',
      relationship: c.relationship || '',
      email: c.email || '',
      isPrimary: !!c.isPrimary,
      consentToShareInEmergency: !!c.consentToShareInEmergency,
    });
    setFormErrors({});
    setEditingId(c.contactId);
    setShowForm(true);
  };

  const validate = () => {
    const errors = {};
    if (!form.name.trim()) errors.name = 'Name is required.';
    else if (form.name.trim().length > 100) errors.name = 'Name must be at most 100 characters.';
    if (!form.phone.trim()) errors.phone = 'Phone number is required.';
    else if (!isValidPhone(form.phone)) errors.phone = 'Enter a valid phone number (7-15 digits, optional leading +).';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || submitLock.current) return;
    if (!validate()) return;
    submitLock.current = true;
    setSubmitting(true);
    setToast(null);
    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      relationship: form.relationship.trim() || undefined,
      email: form.email.trim() || undefined,
      isPrimary: form.isPrimary,
      consentToShareInEmergency: form.consentToShareInEmergency,
    };
    try {
      if (editingId) {
        await emergencyService.updateContact(editingId, payload);
        setToast({ type: 'ok', msg: 'Contact updated.' });
      } else {
        await emergencyService.createContact(payload);
        setToast({ type: 'ok', msg: 'Contact added.' });
      }
      resetForm();
      load();
    } catch (err) {
      setToast({ type: 'err', msg: describeApiError(err, 'Unable to save contact. Please try again.') });
    } finally {
      setSubmitting(false);
      submitLock.current = false;
    }
  };

  const requestDelete = (contactId) => setConfirmDelete(contactId);

  const handleDelete = async (contactId) => {
    if (submitting) return;
    setDeletingId(contactId);
    setToast(null);
    try {
      await emergencyService.removeContact(contactId);
      setToast({ type: 'ok', msg: 'Contact removed.' });
      setConfirmDelete(null);
      load();
    } catch (err) {
      setToast({ type: 'err', msg: describeApiError(err, 'Unable to remove contact. Please try again.') });
      setConfirmDelete(null);
    } finally {
      setDeletingId(null);
    }
  };

  const openPrimary = (c) => {
    // Switching primary is handled by the server (it demotes existing primaries).
    setToast(null);
    setSubmitting(true);
    emergencyService.updateContact(c.contactId, { isPrimary: true })
      .then(() => {
        setToast({ type: 'ok', msg: `Primary contact updated to ${c.name}.` });
        load();
      })
      .catch((err) => setToast({ type: 'err', msg: describeApiError(err, 'Could not set primary contact.') }))
      .finally(() => setSubmitting(false));
  };

  return (
    <WomenSafetyPageShell
      title={<span className="flex items-center gap-2"><PhoneIcon className="h-6 w-6 text-indigo-400" /> Emergency Contacts</span>}
      badge="Women Safety"
      description="People you trust for emergency situations"
      crumb="Emergency Contacts"
      actions={(
        <button
          onClick={openAdd}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors"
        >
          <PlusIcon className="h-4 w-4" /> {showForm && !editingId ? 'Cancel' : 'Add contact'}
        </button>
      )}
    >
      <div className="detectra-card p-4 mb-6 bg-white/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/70">
        <p className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400">
          <UserGroupIcon className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
          <span>
            Contacts are stored securely on your account and are available to authorized safety workflows only.
            Automatic notification of contacts (SMS / call / email) during an SOS is <span className="text-slate-700 dark:text-slate-300">not implemented</span>.
          </span>
        </p>
      </div>

      {toast && (
        <div role="alert" className={`mb-5 rounded-xl p-4 text-sm ${toast.type === 'ok' ? 'bg-green-950/30 border border-green-800/40 text-green-300' : 'bg-red-950/30 border border-red-800/40 text-red-300'}`}>
          {toast.msg}
        </div>
      )}

      {showForm && (
        <AddEditForm
          editingId={editingId}
          form={form}
          errors={formErrors}
          submitting={submitting}
          onField={setField}
          onSubmit={handleSubmit}
          onCancel={resetForm}
        />
      )}

      {loading || error ? (
        <SafetyPanelState loading={loading} error={error} onRetry={load} />
      ) : contacts.length === 0 ? (
        <div className="bg-white/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-12 text-center">
          <PhoneIcon className="h-8 w-8 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-600 dark:text-slate-400 text-sm">No emergency contacts added yet.</p>
          <button
            onClick={openAdd}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-colors"
          >
            <PlusIcon className="h-4 w-4" /> Add emergency contact
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {contacts.map((c, idx) => (
            <div key={c.contactId} className="detectra-card p-5 flex flex-col sm:flex-row sm:items-center gap-3">
              <span className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
                {idx + 1}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{c.name}</span>
                  {c.isPrimary && <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-900/30 text-indigo-300 border border-indigo-800/40">Primary</span>}
                  {c.isVerified && <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-900/30 text-green-300 border border-green-800/40">Verified</span>}
                  {c.consentToShareInEmergency && <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700/40">Consent</span>}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1"><PhoneIcon className="h-3 w-3 text-slate-600" /> {c.phone}</span>
                  {c.relationship && <span>{c.relationship}</span>}
                  {c.email && <span className="text-slate-500">{c.email}</span>}
                </div>
              </div>
              {!c.isPrimary && (
                <button
                  onClick={() => openPrimary(c)}
                  disabled={submitting}
                  className="px-3 py-2 text-[11px] font-medium text-indigo-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-indigo-900/30 border border-slate-300 dark:border-slate-700/40 rounded-lg transition-colors disabled:opacity-50"
                >
                  Set primary
                </button>
              )}
              <div className="flex gap-2 shrink-0">
                <button onClick={() => startEdit(c)} aria-label={`Edit contact ${c.name}`} title={`Edit ${c.name}`} className="p-2 text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 rounded-lg transition-colors">
                  <PencilIcon className="h-4 w-4" />
                </button>
                <button onClick={() => requestDelete(c.contactId)} aria-label={`Remove contact ${c.name}`} title={`Remove ${c.name}`} className="p-2 text-red-400 hover:text-red-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-red-900/30 rounded-lg transition-colors">
                  <TrashIcon className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmDelete && (
        <DeleteConfirmDialog
          deleting={deletingId === confirmDelete}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => handleDelete(confirmDelete)}
        />
      )}
    </WomenSafetyPageShell>
  );
}

function AddEditForm({ editingId, form, errors, submitting, onField, onSubmit, onCancel }) {
  return (
    <div className="detectra-card p-6 mb-6">
      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-4">
        {editingId ? 'Edit contact' : 'Add emergency contact'}
      </p>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Full Name" error={errors.name} requiredId="contact-name">
            <input
              id="contact-name"
              value={form.name}
              onChange={(e) => onField('name', e.target.value)}
              maxLength={100}
              autoFocus
              aria-invalid={!!errors.name}
              className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
          </Field>
          <Field label="Phone Number" error={errors.phone} requiredId="contact-phone">
            <input
              id="contact-phone"
              value={form.phone}
              onChange={(e) => onField('phone', e.target.value)}
              type="tel"
              inputMode="tel"
              maxLength={40}
              placeholder="+91 98765 43210"
              aria-invalid={!!errors.phone}
              className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
          </Field>
          <Field label="Relationship" error={errors.relationship} inputId="contact-relationship">
            <input
              id="contact-relationship"
              value={form.relationship}
              onChange={(e) => onField('relationship', e.target.value)}
              list="relationship-options"
              maxLength={100}
              placeholder="Sibling"
              className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
            <datalist id="relationship-options">
              {RELATIONSHIPS.map((r) => <option key={r} value={r} />)}
            </datalist>
          </Field>
          <Field label="Email (optional)" error={errors.email} inputId="contact-email">
            <input
              id="contact-email"
              value={form.email}
              onChange={(e) => onField('email', e.target.value)}
              type="email"
              maxLength={254}
              aria-invalid={!!errors.email}
              className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
          </Field>
        </div>

        <div className="flex flex-wrap gap-5 text-xs text-slate-700 dark:text-slate-300">
          <ToggleButton checked={form.isPrimary} onToggle={() => onField('isPrimary', !form.isPrimary)} label="Primary contact">
            <CheckCircleIcon className="h-3.5 w-3.5 text-slate-900 dark:text-white" />
          </ToggleButton>
          <ToggleButton checked={form.consentToShareInEmergency} onToggle={() => onField('consentToShareInEmergency', !form.consentToShareInEmergency)} label="Consent to share in emergency">
            <CheckCircleIcon className="h-3.5 w-3.5 text-slate-900 dark:text-white" />
          </ToggleButton>
        </div>

        <div className="flex gap-2 flex-wrap">
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl transition-colors"
          >
            {submitting ? 'Saving...' : editingId ? 'Update contact' : 'Save contact'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="px-5 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, error, children, requiredId, inputId }) {
  return (
    <div>
      <label htmlFor={requiredId || inputId} className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
        {label}{requiredId ? ' *' : ''}
      </label>
      {children}
      {error && <p role="alert" className="mt-1 text-[11px] text-red-400">{error}</p>}
    </div>
  );
}

function ToggleButton({ checked, onToggle, label, children }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className="inline-flex items-center gap-2 select-none"
    >
      <span className={`inline-flex h-5 w-5 items-center justify-center rounded border ${checked ? 'bg-indigo-600 border-indigo-600' : 'bg-white/80 dark:bg-slate-900/60 border-slate-300 dark:border-slate-700/60'}`}>
        {checked && children}
      </span>
      {label}
    </button>
  );
}

/* Isolated confirmation overlay for intentional removal. Closes on Cancel /
   Escape / backdrop; never replaces the page; autoFocus lands on the Remove
   control so an accidental Enter cannot delete. */
function DeleteConfirmDialog({ deleting, onCancel, onConfirm }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-contact-title"
    >
      <div className="absolute inset-0 bg-black/70" aria-hidden="true" onClick={onCancel} />
      <div className="relative w-full max-w-sm detectra-card bg-white/95 dark:bg-slate-900/95 border-red-500/30 p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <p id="delete-contact-title" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Remove this emergency contact?
          </p>
          <button onClick={onCancel} aria-label="Close dialog" className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-2">This cannot be undone. The contact will be removed from your safety profile.</p>
        <div className="mt-6 flex gap-2 justify-end">
          <button
            onClick={onCancel}
            disabled={deleting}
            className="px-4 py-2 text-xs text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={deleting}
            autoFocus
            className="px-4 py-2 text-xs font-medium bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-xl transition-colors"
          >
            {deleting ? 'Removing...' : 'Remove'}
          </button>
        </div>
      </div>
    </div>
  );
}