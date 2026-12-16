import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from '../components/common/ProtectedRoute';
import InternalRoute from './InternalRoute';
import WomenSafetyRoute from './WomenSafetyRoute';
import HomePage from '../pages/HomePage';
import SignInChooserPage from '../pages/auth/SignInChooserPage';
import LoginPage from '../pages/auth/LoginPage';
import NotFoundPage from '../pages/NotFoundPage';
import ForbiddenPage from '../pages/ForbiddenPage';

import SuperAdminDashboard from '../pages/dashboards/SuperAdminDashboard';
import InvestigationOfficerDashboard from '../pages/dashboards/InvestigationOfficerDashboard';
import SeniorOfficerDashboard from '../pages/dashboards/SeniorOfficerDashboard';
import SuperOfficerDashboard from '../pages/dashboards/SuperOfficerDashboard';
import ForensicOfficerDashboard from '../pages/dashboards/ForensicOfficerDashboard';
import LegalOfficerDashboard from '../pages/dashboards/LegalOfficerDashboard';
import CourtUserDashboard from '../pages/dashboards/CourtUserDashboard';
import AuditorDashboard from '../pages/dashboards/AuditorDashboard';
import SafetyResponderDashboard from '../pages/dashboards/SafetyResponderDashboard';
import WomenUserDashboard from '../pages/dashboards/WomenUserDashboard';
import ReadOnlyOfficerDashboard from '../pages/dashboards/ReadOnlyOfficerDashboard';

import CaseListPage from '../pages/cases/CaseListPage';
import CaseDetailPage from '../pages/cases/CaseDetailPage';
import DocumentListPage from '../pages/documents/DocumentListPage';
import DocumentUploadPage from '../pages/documents/DocumentUploadPage';
import WorkflowPage from '../pages/workflow/WorkflowPage';
import EvidencePage from '../pages/evidence/EvidencePage';
import AuditLogPage from '../pages/audit/AuditLogPage';
import SecurityDashboardPage from '../pages/security/SecurityDashboardPage';
import SharingPage from '../pages/sharing/SharingPage';
import AIAnalysisPage from '../pages/ai/AIAnalysisPage';
import SearchPage from '../pages/SearchPage';
import SafetyDashboard from '../pages/safety/SafetyDashboard';
import EmergencyFeedPage from '../pages/safety/EmergencyFeedPage';
import EmergencyDetailPage from '../pages/safety/EmergencyDetailPage';
import SOSPage from '../pages/safety/SOSPage';
import EmergencyContactsPage from '../pages/safety/EmergencyContactsPage';
import SafeJourneysPage from '../pages/safety/SafeJourneysPage';
import WomenProfilePage from '../pages/safety/WomenProfilePage';
import EscalationsPage from '../pages/safety/EscalationsPage';
import WomenSafetyEntryPage from '../pages/women/WomenSafetyEntryPage';
import WomenSafetyRegisterPage from '../pages/women/WomenSafetyRegisterPage';
import WomenSafetyLoginPage from '../pages/women/WomenSafetyLoginPage';
import WomenSafetyMovementPage from '../pages/women/WomenSafetyMovementPage';
import WomenSafetyHistoryPage from '../pages/women/WomenSafetyHistoryPage';
import WomenSafetyProfilePage from '../pages/women/WomenSafetyProfilePage';
import WomenSafetySetupPage from '../pages/women/WomenSafetySetupPage';
import WomenSafetyHomePage from '../pages/women/WomenSafetyHomePage';
import WomenSafetyJourneyPage from '../pages/women/WomenSafetyJourneyPage';
import UserManagementPage from '../pages/admin/UserManagementPage';
import DemoWorkflowGuidePage from '../pages/demo/DemoWorkflowGuidePage';
import useAuth from '../hooks/useAuth';

const ALL_ROLES = [
  'SUPER_ADMIN', 'INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER',
  'FORENSIC_OFFICER', 'LEGAL_OFFICER', 'COURT_USER', 'AUDITOR',
  'SAFETY_RESPONDER', 'WOMEN_USER', 'READ_ONLY_OFFICER',
];

const INVESTIGATION_ROLES = ['SUPER_ADMIN', 'INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER'];
const FORENSIC_ROLES = ['SUPER_ADMIN', 'INVESTIGATION_OFFICER', 'FORENSIC_OFFICER'];
const AUDIT_ROLES = ['SUPER_ADMIN', 'AUDITOR'];
const SAFETY_ROLES = ['SUPER_ADMIN', 'SAFETY_RESPONDER'];
const LEGAL_ROLES = ['SUPER_ADMIN', 'LEGAL_OFFICER'];
const COURT_ROLES = ['SUPER_ADMIN', 'COURT_USER'];
// The Women oversight console is an internal screen, so SUPER_ADMIN keeps it and
// WOMEN_USER is removed. She reaches her own personal safety home instead, both
// from this route and from getDashboardPath().
const WOMEN_OVERSIGHT_ROLES = ['SUPER_ADMIN'];
// The self-service Women Safety surfaces are owner-only, so their guard
// deliberately does NOT include SUPER_ADMIN. They are wrapped in
// <WomenSafetyRoute> rather than <ProtectedRoute> so that an anonymous visitor
// is sent to the SAFETY sign-in page and an internal role is kept inside
// DETECTRA instead of being redirected into the survivor's product.
// Every internal role, for the demo guide. WOMEN_USER is absent on purpose: the
// guide describes how DETECTRA runs its own investigation workflow and has no
// bearing on her safety, and it was previously reachable by every signed-in role.
const DEMO_GUIDE_ROLES = ALL_ROLES.filter((r) => r !== 'WOMEN_USER');

export default function AppRoutes() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<HomePage />} />
      {/* /login asks WHICH product first. DETECTRA staff continue to
          /internal-login, which is the unchanged role-selection screen, so
          every one of the existing 11 role dashboards keeps working exactly as
          before. A woman is never shown a role list again. */}
      <Route path="/login" element={<SignInChooserPage />} />
      <Route path="/internal-login" element={<LoginPage />} />
      <Route path="/forbidden" element={<ForbiddenPage />} />

      {/* Women Safety — public entry into the safety service */}
      <Route path="/women-safety" element={<WomenSafetyEntryPage />} />
      <Route path="/women-safety/register" element={<WomenSafetyRegisterPage />} />
      {/* The second authentication entry point. No role selection, and its
          success path can only ever be /women-safety/home. */}
      <Route path="/women-safety/login" element={<WomenSafetyLoginPage />} />

      {/* Women Safety — signed-in experience. WOMEN_USER only, matching the
          server exactly: the safety-profile API refuses every other role,
          including SUPER_ADMIN, because a survivor's address, mobile number and
          contacts are owner-only.

          These are the only four destinations a WOMEN_USER can reach. The server
          mounts the internal modules behind a hard boundary, and the client
          mirrors that with <InternalRoute> on every module route below, so a
          bookmarked or typed internal URL lands her back here. */}
      <Route path="/women-safety/setup" element={<WomenSafetyRoute><WomenSafetySetupPage /></WomenSafetyRoute>} />
      <Route path="/women-safety/home" element={<WomenSafetyRoute><WomenSafetyHomePage /></WomenSafetyRoute>} />
      <Route path="/women-safety/journey" element={<WomenSafetyRoute><WomenSafetyJourneyPage /></WomenSafetyRoute>} />
      <Route path="/women-safety/movement" element={<WomenSafetyRoute><WomenSafetyMovementPage /></WomenSafetyRoute>} />
      <Route path="/women-safety/contacts" element={<WomenSafetyRoute><EmergencyContactsPage /></WomenSafetyRoute>} />
      <Route path="/women-safety/sos" element={<WomenSafetyRoute><SOSPage /></WomenSafetyRoute>} />
      <Route path="/women-safety/history" element={<WomenSafetyRoute><WomenSafetyHistoryPage /></WomenSafetyRoute>} />
      <Route path="/women-safety/profile" element={<WomenSafetyRoute><WomenSafetyProfilePage /></WomenSafetyRoute>} />

      {/* Role-specific dashboards */}
      <Route path="/admin/dashboard" element={<ProtectedRoute roles={['SUPER_ADMIN']}><SuperAdminDashboard /></ProtectedRoute>} />
      <Route path="/investigator/dashboard" element={<ProtectedRoute roles={INVESTIGATION_ROLES}><InvestigationOfficerDashboard /></ProtectedRoute>} />
      <Route path="/senior/dashboard" element={<ProtectedRoute roles={['SUPER_ADMIN', 'SENIOR_OFFICER']}><SeniorOfficerDashboard /></ProtectedRoute>} />
      <Route path="/super/dashboard" element={<ProtectedRoute roles={['SUPER_ADMIN', 'SUPER_OFFICER']}><SuperOfficerDashboard /></ProtectedRoute>} />
      <Route path="/forensic/dashboard" element={<ProtectedRoute roles={FORENSIC_ROLES}><ForensicOfficerDashboard /></ProtectedRoute>} />
      <Route path="/legal/dashboard" element={<ProtectedRoute roles={LEGAL_ROLES}><LegalOfficerDashboard /></ProtectedRoute>} />
      <Route path="/court/dashboard" element={<ProtectedRoute roles={COURT_ROLES}><CourtUserDashboard /></ProtectedRoute>} />
      <Route path="/auditor/dashboard" element={<ProtectedRoute roles={AUDIT_ROLES}><AuditorDashboard /></ProtectedRoute>} />
      <Route path="/safety/dashboard" element={<ProtectedRoute roles={SAFETY_ROLES}><SafetyResponderDashboard /></ProtectedRoute>} />
      <Route path="/women/dashboard" element={<ProtectedRoute roles={WOMEN_OVERSIGHT_ROLES}><WomenUserDashboard /></ProtectedRoute>} />
      <Route path="/women/profile" element={<ProtectedRoute roles={WOMEN_OVERSIGHT_ROLES}><WomenProfilePage /></ProtectedRoute>} />
      <Route path="/safety/escalations" element={<ProtectedRoute roles={['SUPER_ADMIN', 'SAFETY_RESPONDER', 'LEGAL_OFFICER']}><EscalationsPage /></ProtectedRoute>} />
      <Route path="/readonly/dashboard" element={<ProtectedRoute roles={['SUPER_ADMIN', 'READ_ONLY_OFFICER']}><ReadOnlyOfficerDashboard /></ProtectedRoute>} />

      {/* Generic dashboard redirect */}
      <Route path="/dashboard" element={<ProtectedRoute roles={ALL_ROLES}><DashboardRedirect /></ProtectedRoute>} />

      {/* Module routes. <InternalRoute> is <ProtectedRoute> plus the rule that a
          WOMEN_USER is redirected to her own home. It replaces <ProtectedRoute>
          here rather than nesting inside it, so the WOMEN_USER check runs before
          the permission check and she never sees the internal /forbidden page. */}
      <Route path="/cases" element={<InternalRoute permissions={['cases.view']}><CaseListPage /></InternalRoute>} />
      <Route path="/cases/:id" element={<InternalRoute permissions={['cases.view']}><CaseDetailPage /></InternalRoute>} />
      <Route path="/documents" element={<InternalRoute permissions={['documents.view']}><DocumentListPage /></InternalRoute>} />
      <Route path="/documents/upload" element={<InternalRoute permissions={['documents.upload']}><DocumentUploadPage /></InternalRoute>} />
      <Route path="/workflow" element={<InternalRoute permissions={['workflow.view']}><WorkflowPage /></InternalRoute>} />
      <Route path="/evidence" element={<InternalRoute permissions={['evidence.view']}><EvidencePage /></InternalRoute>} />
      <Route path="/audit" element={<InternalRoute permissions={['audit.view']}><AuditLogPage /></InternalRoute>} />
      <Route path="/security" element={<InternalRoute permissions={['audit.view']}><SecurityDashboardPage /></InternalRoute>} />
      <Route path="/sharing" element={<InternalRoute permissions={['cases.view']}><SharingPage /></InternalRoute>} />
      <Route path="/search" element={<InternalRoute permissions={['cases.view']}><SearchPage /></InternalRoute>} />
      <Route path="/ai-analysis" element={<InternalRoute permissions={['documents.verify']}><AIAnalysisPage /></InternalRoute>} />
      <Route path="/safety" element={<InternalRoute permissions={['safety.view']}><SafetyDashboard /></InternalRoute>} />
      <Route path="/safety/emergency" element={<InternalRoute permissions={['safety.emergency_view']}><EmergencyFeedPage /></InternalRoute>} />
      <Route path="/safety/emergency/:eventId" element={<InternalRoute permissions={['safety.emergency_view']}><EmergencyDetailPage /></InternalRoute>} />
      <Route path="/safety/hub" element={<InternalRoute permissions={['safety.view']}><SafetyDashboard /></InternalRoute>} />

      {/* The shared internal safety screens a responder uses. A WOMEN_USER holds
          none of the permissions that gate them, but the routes stay as
          <InternalRoute> rather than <ProtectedRoute> so that reaching them is
          an explicit redirect to her home instead of a permission error. */}
      <Route path="/safety/sos" element={<InternalRoute permissions={['safety.emergency_trigger']}><SOSPage /></InternalRoute>} />
      <Route path="/safety/contacts" element={<InternalRoute permissions={['safety.emergency_contacts']}><EmergencyContactsPage /></InternalRoute>} />
      <Route path="/safety/journeys" element={<InternalRoute permissions={['safety.journey_track']}><SafeJourneysPage /></InternalRoute>} />

      {/* Admin routes */}
      <Route path="/admin/users" element={<InternalRoute permissions={['users.view']}><UserManagementPage /></InternalRoute>} />

      {/* Demo guide — internal roles only. WOMEN_USER excluded. */}
      <Route path="/demo-guide" element={<InternalRoute roles={DEMO_GUIDE_ROLES}><DemoWorkflowGuidePage /></InternalRoute>} />


      {/* Catch all */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function DashboardRedirect() {
  const { getDashboardPath } = useAuth();
  return <Navigate to={getDashboardPath()} replace />;
}
