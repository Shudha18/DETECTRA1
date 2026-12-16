import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import ProtectedRoute from '../components/common/ProtectedRoute';
import LoadingSpinner from '../components/common/LoadingSpinner';
import useAuth from '../hooks/useAuth';

/**
 * A route that belongs to DETECTRA's internal modules.
 *
 * Wraps <ProtectedRoute> with one extra rule: a WOMEN_USER can never enter, and
 * is sent to her own personal safety home instead of /forbidden.
 *
 * Two details that matter:
 *
 * 1. The order is auth -> WOMEN_USER -> roles/permissions. If the permission
 *    check ran first, a woman opening /cases would land on the generic
 *    "forbidden" page, which is written in internal RBAC language and points at
 *    a dashboard she does not have. Sending her to her own home is both kinder
 *    and more honest about what the product is.
 *
 * 2. An anonymous visitor is still sent to /login, not to the safety home. The
 *    safety service is owner-only, so redirecting an unauthenticated visitor
 *    there would be a dead end rather than a convenience.
 *
 * The client-side redirect is a usability measure, not the security boundary.
 * The server refuses these modules for WOMEN_USER independently
 * (denyWomenUser in backend/src/middleware/rbac.js), so editing the URL, or
 * calling the API directly, gets the same 403 either way.
 */
export default function InternalRoute({ roles = [], permissions = [], children }) {
  const { isAuthenticated, loading, role } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingSpinner message="Loading..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (role === 'WOMEN_USER') {
    return <Navigate to="/women-safety/home" state={{ redirectedFrom: location.pathname }} replace />;
  }

  return (
    <ProtectedRoute roles={roles} permissions={permissions}>
      {children}
    </ProtectedRoute>
  );
}
