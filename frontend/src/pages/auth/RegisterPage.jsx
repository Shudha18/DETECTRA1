import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import useAuth from '../../hooks/useAuth';
import toast from 'react-hot-toast';
import { ShieldCheckIcon, ShieldExclamationIcon } from '@heroicons/react/24/outline';

export default function RegisterPage() {
  const [formData, setFormData] = useState({
    name: '', email: '', phone: '', password: '', confirmPassword: '',
  });
  const { register, loading } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (formData.password !== formData.confirmPassword) { toast.error('Passwords do not match'); return; }
    if (formData.password.length < 8) { toast.error('Password must be at least 8 characters'); return; }
    try {
      await register({
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
        phone: formData.phone.trim() || undefined,
      });
      toast.success('Registration successful! You are now logged in as a Women Safety user.');
      navigate('/women-safety/home');
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || 'Registration failed');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center detectra-hero-gradient px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-3">
            <ShieldCheckIcon className="w-6 h-6 text-cyan-400" />
            <span className="text-xl font-bold text-white">DETECTRA</span>
          </div>
          <h1 className="text-2xl font-bold text-white">Women Safety Registration</h1>
          <p className="mt-2 text-slate-400 text-sm">Create your Women Safety user account</p>
        </div>

        <div className="detectra-glass rounded-2xl p-8">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1">Full Name</label>
              <input name="name" value={formData.name} onChange={handleChange} required
                className="detectra-input w-full px-4 py-2.5 rounded-lg text-sm text-white placeholder-slate-500" placeholder="Your name" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1">Email</label>
              <input name="email" type="email" value={formData.email} onChange={handleChange} required
                className="detectra-input w-full px-4 py-2.5 rounded-lg text-sm text-white placeholder-slate-500" placeholder="you@example.com" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1">Mobile Number</label>
              <input name="phone" type="tel" value={formData.phone} onChange={handleChange}
                pattern="[0-9+() -]{7,15}"
                className="detectra-input w-full px-4 py-2.5 rounded-lg text-sm text-white placeholder-slate-500" placeholder="Optional — used for safety contact linkage" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Password</label>
                <input name="password" type="password" value={formData.password} onChange={handleChange} required minLength={8}
                  className="detectra-input w-full px-4 py-2.5 rounded-lg text-sm text-white placeholder-slate-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Confirm</label>
                <input name="confirmPassword" type="password" value={formData.confirmPassword} onChange={handleChange} required minLength={8}
                  className="detectra-input w-full px-4 py-2.5 rounded-lg text-sm text-white placeholder-slate-500" />
              </div>
            </div>
            <button type="submit" disabled={loading}
              className="detectra-btn-primary w-full py-2.5 rounded-lg text-sm font-semibold text-white disabled:opacity-50">
              {loading ? 'Creating account...' : 'Create Women Safety Account'}
            </button>
          </form>

          <div className="mt-5 space-y-2.5 rounded-xl border border-amber-800/40 bg-amber-950/30 p-3.5">
            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-amber-200/90">
              <ShieldExclamationIcon className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Your account is created directly with a password. A one-time-password (OTP) is not yet sent to your
                mobile — phone/OTP verification is not configured in this deployment and remains a deployment
                configuration item.
              </span>
            </p>
            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-400">
              <ShieldCheckIcon className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Location (GPS) is used only when you start a safe journey or raise an alert, and is shared only with
                authorised safety responders while an alert is active.
              </span>
            </p>
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">
            Already have an account? <Link to="/login" className="text-cyan-400 hover:text-cyan-300 font-medium">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}