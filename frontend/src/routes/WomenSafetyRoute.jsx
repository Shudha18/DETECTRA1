import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import ProtectedRoute from '../components/common/ProtectedRoute';
import LoadingSpinner from '../components/common/LoadingSpinner';
import useAuth from '../hooks/useAuth';

/**
 * A route that belongs to the Women Safety product — the personal safety app.
 *
 * This is the mirror image of <InternalRoute>, and the pair together is the
 * routing separation the product depends on:
 *
 *   <InternalRoute>  a WOMEN_USER can never enter DETECTRA's internal modules.
 *   <WomenSafetyRoute> an internal role can never enter the safety app.
 *
 * Three rules, in this order:
 *
 * 1. Anonymous -> /women-safety/login (NOT /login).
 *    The internal /login is the role-selection screen for officers. Bouncing a
 *    woman who signed out into it is what put a survivor in front of a list of
 *    "Investigation Officer / Forensic Officer / Court User" before the product
 *    existed. She is sent to the safety sign-in page instead, with the page she
 *    was trying to reach kept in router state so login can return her to it.
 *
 * 2. An authenticated internal role -> that role's OWN dashboard.
 *    Deliberately not /forbidden and not redirected into the safety app. An
 *    officer who opens /women-safety/home keeps their normal DETECTRA landing
 *    page, and no internal role is ever silently moved into the survivor's
 *    product. Because getDashboardPath() never returns a /women-safety path for
 *    an internal role, this cannot loop: the destination of this redirect has
 *    no WomenSafetyRoute on it.
 *
 * 3. WOMEN_USER -> the safety page.
 *
 * The client-side redirect is a usability measure, not the security boundary.
 * Every Women Safety API call is owner-scoped on the server by the verified
 * token identity, so editing the URL gains nothing.
 */
export default function WomenSafetyRoute({ children }) {
  const { isAuthenticated, loading, role, getDashboardPath } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingSpinner message="Loading..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/women-safety/login" state={{ from: location }} replace />;
  }

  if (role !== 'WOMEN_USER') {
    return <Navigate to={getDashboardPath()} replace />;
  }

  // WOMEN_USER is a real internal authorization identity in this codebase, so
  // the ordinary permission/role guard still applies for consistency. WOMEN_USER
  // holds none of the internal permissions, which is exactly why the two
  // audiences cannot be merged.
  return (
    <ProtectedRoute roles={['WOMEN_USER']}>
      {children}
    </ProtectedRoute>
  );
}