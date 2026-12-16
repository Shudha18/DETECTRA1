import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserCircleIcon, AtSymbolIcon, PhoneIcon, IdentificationIcon } from '@heroicons/react/24/outline';
import WomenSafetyPageShell from '../../components/safety/WomenSafetyPageShell';
import authService from '../../services/auth.service';
import { describeApiError } from '../../utils/requestErrors';

export default function WomenProfilePage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authService.getProfile();
      const u = res?.data?.data?.user || res?.data?.data || res?.data || {};
      setProfile(u);
      setForm({ name: u.name || '', email: u.email || '', phone: u.phone || '' });
    } catch (err) {
      setError(describeApiError(err, 'Unable to load your profile.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await authService.updateProfile({
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
      });
      const u = res?.data?.data?.user || res?.data?.data || res?.data || {};
      setProfile(u);
      setEditOpen(false);
      setMsg({ type: 'ok', text: 'Profile updated. The change was recorded in the audit trail.' });
      navigate(0);
    } catch (err) {
      setMsg({ type: 'err', text: describeApiError(err, 'Profile could not be updated.') });
    } finally {
      setSaving(false);
    }
  };

  const row = (icon, labelText, value, fallback = '—') => (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800/70 bg-slate-50 dark:bg-slate-900/30 p-4">
      <div className="w-9 h-9 rounded-lg bg-indigo-950/60 border border-indigo-800/40 flex items-center justify-center text-indigo-300">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wider text-slate-500">{labelText}</p>
        <p className="text-sm text-slate-800 dark:text-slate-200 truncate">{value || fallback}</p>
      </div>
    </div>
  );

  return (
    <WomenSafetyPageShell
      title={<span className="flex items-center gap-2"><UserCircleIcon className="h-6 w-6 text-indigo-400" /> My Profile</span>}
      badge="Women Safety"
      description="View and update the details linked to your Women Safety account"
      crumb="My Profile"
      actions={
        profile && !editOpen && (
          <button
            onClick={() => setEditOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors"
          >
            Edit profile
          </button>
        )
      }
    >
      {msg && (
        <div role="status" aria-live="polite" className={`mb-5 rounded-xl p-4 text-sm ${msg.type === 'ok' ? 'bg-green-950/30 border border-green-800/40 text-green-300' : 'bg-red-950/30 border border-red-800/40 text-red-300'}`}>
          {msg.text}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20 text-sm text-slate-600 dark:text-slate-400">Loading profile…</div>
      ) : error ? (
        <div className="bg-red-950/40 border border-red-800/40 rounded-2xl p-8 text-center">
          <p className="text-red-300 text-sm">{error}</p>
          <button onClick={load} className="mt-4 px-4 py-2 text-xs text-red-200 bg-red-900/30 hover:bg-red-800/40 rounded-lg transition-colors">Retry</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {editOpen ? (
              <form onSubmit={save} className="detectra-card p-6 space-y-4">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">Edit profile</p>
                <div>
                  <label htmlFor="profile-name" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Full Name</label>
                  <input id="profile-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required maxLength={200}
                    className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent" />
                </div>
                <div>
                  <label htmlFor="profile-email" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Email</label>
                  <input id="profile-email" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} required
                    className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent" />
                </div>
                <div>
                  <label htmlFor="profile-phone" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Mobile Number</label>
                  <input id="profile-phone" type="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} pattern="[0-9+() -]{7,15}" placeholder="Optional"
                    className="w-full px-3 py-2 bg-white/80 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-700/60 rounded-lg text-sm text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-transparent placeholder-slate-600" />
                  <p className="mt-1 text-[11px] text-slate-500">Your mobile number is used to link safety contacts and is never shown to other users.</p>
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={saving} className="px-5 py-2 min-h-[40px] text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl transition-colors">
                    {saving ? 'Saving…' : 'Save changes'}
                  </button>
                  <button type="button" onClick={() => { setEditOpen(false); setMsg(null); }} className="px-5 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700/60 border border-slate-300 dark:border-slate-700/40 rounded-xl transition-colors">Cancel</button>
                </div>
              </form>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {row(<UserCircleIcon className="h-4 w-4" />, 'Full name', profile.name)}
                  {row(<AtSymbolIcon className="h-4 w-4" />, 'Email', profile.email)}
                  {row(<PhoneIcon className="h-4 w-4" />, 'Mobile number', profile.phone)}
                  {row(<IdentificationIcon className="h-4 w-4" />, 'Account role', 'Women Safety User')}
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800/70 bg-slate-50 dark:bg-slate-900/30 p-4">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-3">Account status</p>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="rounded-full border border-green-800/40 bg-green-950/30 px-3 py-1 text-green-300">{profile.status || 'ACTIVE'}</span>
                    <span className="rounded-full border border-slate-300 dark:border-slate-700/40 bg-white/80 dark:bg-slate-900/60 px-3 py-1">Role {profile.role || 'WOMEN_USER'}</span>
                    {profile.clearance && <span className="rounded-full border border-slate-300 dark:border-slate-700/40 bg-white/80 dark:bg-slate-900/60 px-3 py-1">Clearance {profile.clearance}</span>}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="space-y-4">
            <div className="detectra-card p-5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-2">Privacy</p>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Location is used only while an active safe journey or alert shares it, and is disclosed only to authorised
                safety responders. Your safety contacts, journeys and emergency records are scoped to your account.
              </p>
            </div>
            <div className="detectra-card p-5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-2">Audit</p>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Profile changes are recorded in the Detectra audit trail (event USER_UPDATED) with the changed fields, so
                any update is attributable and tamper-evident.
              </p>
            </div>
          </div>
        </div>
      )}
    </WomenSafetyPageShell>
  );
}