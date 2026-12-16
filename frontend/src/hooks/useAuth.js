import { useContext } from 'react';
import { AuthContext } from '../context/AuthContext';

export default function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  const {
    user, token, loading, isAuthenticated, role, permissions,
    login, loginWomenSafety, register, registerWomenSafety, logout, verifyMFA, refreshToken,
    hasPermission, hasAnyPermission,
  } = context;

  const hasRole = (roles) => {
    if (!role) return false;
    if (Array.isArray(roles)) {
      return roles.includes(role);
    }
    return role === roles;
  };

  const isAdmin = () => hasRole('SUPER_ADMIN');
  const isInvestigator = () => hasRole('INVESTIGATION_OFFICER');
  const isOfficer = () => hasRole(['INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER']);
  const isForensic = () => hasRole('FORENSIC_OFFICER');
  const isLegal = () => hasRole('LEGAL_OFFICER');
  const isCourtUser = () => hasRole('COURT_USER');
  const isAuditor = () => hasRole('AUDITOR');
  const isSafetyResponder = () => hasRole('SAFETY_RESPONDER');
  const isWomenUser = () => hasRole('WOMEN_USER');

  const getDashboardPath = () => {
    const dashboardMap = {
      SUPER_ADMIN: '/admin/dashboard',
      INVESTIGATION_OFFICER: '/investigator/dashboard',
      SENIOR_OFFICER: '/senior/dashboard',
      SUPER_OFFICER: '/super/dashboard',
      FORENSIC_OFFICER: '/forensic/dashboard',
      LEGAL_OFFICER: '/legal/dashboard',
      COURT_USER: '/court/dashboard',
      AUDITOR: '/auditor/dashboard',
      SAFETY_RESPONDER: '/safety/dashboard',
      // A survivor's landing page is her own personal safety home, never
      // /women/dashboard. That route renders WomenUserDashboard, which is an
      // internal operations console: it shows role manuals, AI corpus search
      // and the workflow chain. Sending her here on login is what put a woman
      // in front of DETECTRA's own investigation tooling.
      WOMEN_USER: '/women-safety/home',
      READ_ONLY_OFFICER: '/readonly/dashboard',
    };
    return dashboardMap[role] || '/investigator/dashboard';
  };

  return {
    user,
    token,
    loading,
    isAuthenticated,
    role,
    permissions,
    login,
    loginWomenSafety,
    register,
    registerWomenSafety,
    logout,
    verifyMFA,
    refreshToken,
    hasRole,
    hasPermission,
    hasAnyPermission,
    isAdmin,
    isInvestigator,
    isOfficer,
    isForensic,
    isLegal,
    isCourtUser,
    isAuditor,
    isSafetyResponder,
    isWomenUser,
    getDashboardPath,
  };
}
