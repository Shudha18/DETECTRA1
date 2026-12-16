import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuth from '../../hooks/useAuth';
import toast from 'react-hot-toast';
import { ShieldCheckIcon, EyeSlashIcon, EyeIcon } from '@heroicons/react/24/outline';

const ROLES = [
  { value: 'SUPER_ADMIN', label: 'Super Administrator', desc: 'System administration, users, permissions and security oversight.' },
  { value: 'INVESTIGATION_OFFICER', label: 'Investigation Officer', desc: 'Cases, documents, evidence and investigation activities.' },
  { value: 'SENIOR_OFFICER', label: 'Senior Officer', desc: 'Supervision, review and approval oversight.' },
  { value: 'SUPER_OFFICER', label: 'Super Officer', desc: 'High-level investigation supervision and final operational oversight.' },
  { value: 'FORENSIC_OFFICER', label: 'Forensic Officer', desc: 'Forensic evidence examination and technical analysis.' },
  { value: 'LEGAL_OFFICER', label: 'Legal Officer', desc: 'Legal review, document validation and legal workflow.' },
  { value: 'COURT_USER', label: 'Court User', desc: 'Authorized court-facing access to approved case information.' },
  { value: 'AUDITOR', label: 'Auditor', desc: 'Audit trails, security events and compliance review.' },
  { value: 'SAFETY_RESPONDER', label: 'Safety Responder', desc: 'Emergency response and women-safety incident handling.' },
  { value: 'WOMEN_USER', label: 'Women Safety User', desc: 'SOS, emergency contacts and safe journey features.' },
  { value: 'READ_ONLY_OFFICER', label: 'Read-Only Officer', desc: 'Authorized read-only investigation information.' },
];

const DEMO_CREDENTIALS = {
  SUPER_ADMIN: { email: 'superadmin@detectra.com', password: 'Detectra@123' },
  INVESTIGATION_OFFICER: { email: 'investigation.officer@detectra.com', password: 'Detectra@123' },
  SENIOR_OFFICER: { email: 'senior.officer@detectra.com', password: 'Detectra@123' },
  SUPER_OFFICER: { email: 'super.officer@detectra.com', password: 'Detectra@123' },
  FORENSIC_OFFICER: { email: 'forensic.officer@detectra.com', password: 'Detectra@123' },
  LEGAL_OFFICER: { email: 'legal.officer@detectra.com', password: 'Detectra@123' },
  COURT_USER: { email: 'court.user@detectra.com', password: 'Detectra@123' },
  AUDITOR: { email: 'auditor@detectra.com', password: 'Detectra@123' },
  SAFETY_RESPONDER: { email: 'safety.responder@detectra.com', password: 'Detectra@123' },
  WOMEN_USER: { email: 'women.user@detectra.com', password: 'Detectra@123' },
  READ_ONLY_OFFICER: { email: 'readonly.officer@detectra.com', password: 'Detectra@123' },
};

const ROLE_DASHBOARDS = {
  SUPER_ADMIN: '/admin/dashboard',
  INVESTIGATION_OFFICER: '/investigator/dashboard',
  SENIOR_OFFICER: '/senior/dashboard',
  SUPER_OFFICER: '/super/dashboard',
  FORENSIC_OFFICER: '/forensic/dashboard',
  LEGAL_OFFICER: '/legal/dashboard',
  COURT_USER: '/court/dashboard',
  AUDITOR: '/auditor/dashboard',
  SAFETY_RESPONDER: '/safety/dashboard',
  WOMEN_USER: '/women/dashboard',
  READ_ONLY_OFFICER: '/readonly/dashboard',
};

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [needsMFA, setNeedsMFA] = useState(false);
  const [mfaUid, setMfaUid] = useState('');
  const { login, verifyMFA, loading } = useAuth();
  const navigate = useNavigate();

  const selectedRoleInfo = ROLES.find((r) => r.value === selectedRole);
  const selectedCreds = DEMO_CREDENTIALS[selectedRole];

  const handleRoleChange = (e) => {
    const value = e.target.value;
    setSelectedRole(value);
    const creds = DEMO_CREDENTIALS[value];
    if (creds) {
      setEmail(creds.email);
      setPassword(creds.password);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!selectedRole) {
      toast.error('Please select a sign-in role');
      return;
    }
    try {
      const result = await login(email, password);
      toast.success('Login successful');
      if (result.mfaEnabled) {
        setNeedsMFA(true);
        setMfaUid(result.user._id);
        return;
      }
      const actualRole = result.user?.role;
      if (actualRole && actualRole !== selectedRole) {
        toast.error(`Your account is not authorized for this role. Signed in as ${actualRole.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}.`);
        const dashPath = ROLE_DASHBOARDS[actualRole] || '/dashboard';
        navigate(dashPath);
        return;
      }
      navigate(ROLE_DASHBOARDS[selectedRole] || '/dashboard');
    } catch (error) {
      const msg = error?.response?.data?.message || error?.message || 'Login failed';
      toast.error(msg);
    }
  };

  const handleMFA = async (e) => {
    e.preventDefault();
    try {
      const result = await verifyMFA(mfaUid, mfaCode);
      toast.success('Verification successful');
      const actualRole = result?.user?.role || result?.role;
      if (actualRole && actualRole !== selectedRole) {
        toast.error(`Your account is not authorized for this role.`);
      }
      navigate('/dashboard');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'MFA verification failed');
    }
  };

  return (
    <div className="min-h-screen flex detectra-hero-gradient">
      {/* Left: branding */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden items-center justify-center detectra-grid-bg">
        <div className="detectra-glow" />
        <div className="relative z-10 max-w-md px-8 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 mb-6">
            <ShieldCheckIcon className="w-3.5 h-3.5" />
            Secure Platform
          </div>
          <h1 className="text-4xl font-bold tracking-tight mb-4">DETECTRA</h1>
          <p className="text-slate-400 text-sm leading-relaxed">
            Secure Intelligence for Investigations, Evidence & Digital Documents
          </p>
          <div className="mt-12 grid grid-cols-3 gap-4">
            {['RBAC', 'MFA', 'Audit'].map((item) => (
              <div key={item} className="detectra-glass-card rounded-lg p-3 text-center">
                <p className="text-xs font-bold text-cyan-300 uppercase">{item}</p>
              </div>
            ))}
          </div>
        </div>
        {/* Animated scan line */}
        <div className="detectra-scan-line" />
      </div>

      {/* Right: login card */}
      <div className="w-full lg:w-1/2 flex items-center justify-center px-4 sm:px-8 py-12">
        <div className="w-full max-w-md">
          {/* Mobile branding */}
          <div className="text-center mb-8 lg:hidden">
            <div className="inline-flex items-center gap-2 mb-3">
              <ShieldCheckIcon className="w-6 h-6 text-cyan-400" />
              <span className="text-xl font-bold">DETECTRA</span>
            </div>
          </div>

          <div className="detectra-glass rounded-2xl p-8">
            <h2 className="text-xl font-bold text-white mb-1">Sign in to your account</h2>
            <p className="text-sm text-slate-400 mb-6">Access the secure investigation platform</p>

            {!needsMFA ? (
              <form onSubmit={handleLogin} className="space-y-4">
                {/* Role dropdown */}
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Sign in as</label>
                  <select
                    value={selectedRole}
                    onChange={handleRoleChange}
                    required
                    className="detectra-input w-full px-4 py-2.5 rounded-lg text-sm text-white"
                  >
                    <option value="" className="bg-slate-800">Select your role</option>
                    {ROLES.map((r) => (
                      <option key={r.value} value={r.value} className="bg-slate-800">{r.label}</option>
                    ))}
                  </select>
                  {selectedRoleInfo && (
                    <p className="mt-1.5 text-xs text-slate-500">{selectedRoleInfo.desc}</p>
                  )}
                  {selectedCreds && (
                    <p className="mt-1 text-[11px] text-cyan-400/80">
                      Demo credentials auto-filled — {selectedCreds.email}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Professional Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="detectra-input w-full px-4 py-2.5 rounded-lg text-sm text-white placeholder-slate-500"
                    placeholder="you@detectra.com"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="detectra-input w-full px-4 py-2.5 pr-10 rounded-lg text-sm text-white placeholder-slate-500"
                      placeholder="Enter your password"
                    />
                    <button type="button" onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300">
                      {showPassword ? <EyeSlashIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button type="submit" disabled={loading}
                  className="detectra-btn-primary w-full py-2.5 rounded-lg text-sm font-semibold text-white disabled:opacity-50">
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleMFA} className="space-y-4">
                <p className="text-sm text-slate-400 text-center">
                  Enter the 6-digit code from your authenticator app
                </p>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">MFA Code</label>
                  <input type="text" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)}
                    required maxLength={6}
                    className="detectra-input w-full px-4 py-2.5 rounded-lg text-white text-center text-2xl tracking-widest placeholder-slate-500"
                    placeholder="000000" />
                </div>
                <button type="submit" disabled={loading}
                  className="detectra-btn-primary w-full py-2.5 rounded-lg text-sm font-semibold text-white disabled:opacity-50">
                  {loading ? 'Verifying...' : 'Verify'}
                </button>
              </form>
            )}

          <p className="mt-6 text-center text-xs text-slate-500">
            Contact your administrator for account access.
          </p>
          </div>

          <p className="mt-4 text-center text-[11px] text-slate-600">
            AI analysis provides decision-support indicators. Final verification remains with designated officers.
          </p>
        </div>
      </div>
    </div>
  );
}
