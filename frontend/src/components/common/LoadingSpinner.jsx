import React from 'react';

export default function LoadingSpinner({ message = 'Loading...', small = false }) {
  if (small) {
    return (
      <span className="inline-flex items-center justify-center">
        <span className="w-4 h-4 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin" />
        {message && <span className="ml-2 text-sm text-gray-500 dark:text-slate-400">{message}</span>}
      </span>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center space-y-3">
      <div className="relative w-12 h-12">
        <div className="absolute inset-0 border-4 border-gray-200 dark:border-slate-600 rounded-full" />
        <div className="absolute inset-0 border-4 border-transparent border-t-blue-600 rounded-full animate-spin" />
      </div>
      {message && (
        <p className="text-sm text-gray-500 dark:text-slate-400">{message}</p>
      )}
    </div>
  );
}