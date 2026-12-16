import React from 'react';
import { Link } from 'react-router-dom';
import useAuth from '../hooks/useAuth';

export default function ForbiddenPage() {
  const { getDashboardPath } = useAuth();

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-slate-900 px-4">
      <div className="text-center">
        <h1 className="text-6xl font-bold text-red-600 mb-4">403</h1>
        <h2 className="text-2xl font-semibold text-gray-700 dark:text-slate-300 mb-2">Access Forbidden</h2>
        <p className="text-gray-500 dark:text-slate-400 mb-8 max-w-md">
          You don't have permission to access this resource. Please contact your administrator.
        </p>
        <Link
          to={getDashboardPath()}
          className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors"
        >
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
