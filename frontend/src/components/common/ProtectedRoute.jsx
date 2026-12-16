import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import useAuth from '../../hooks/useAuth';
import LoadingSpinner from './LoadingSpinner';

export default function ProtectedRoute({ children, roles = [], permissions = [] }) {
  const { isAuthenticated, loading, role, hasPermission } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <LoadingSpinner message="Loading..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (roles.length > 0 && !roles.includes(role)) {
    return <Navigate to="/forbidden" replace />;
  }

  if (permissions.length > 0) {
    const hasAll = permissions.every((p) => hasPermission(p));
    if (!hasAll) {
      return <Navigate to="/forbidden" replace />;
    }
  }

  return children;
}
