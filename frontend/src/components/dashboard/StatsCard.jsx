import React from 'react';

const colorStyles = {
  blue: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  green: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  red: 'bg-red-500/10 text-red-600 dark:text-red-400',
  purple: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
  amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  slate: 'bg-slate-500/10 text-slate-600 dark:text-slate-400',
  indigo: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
  pink: 'bg-pink-500/10 text-pink-600 dark:text-pink-400',
  teal: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
};

export default function StatsCard({ label, value, icon: Icon, color = 'blue', subtext, onClick }) {
  const colorClass = colorStyles[color] || colorStyles.blue;

  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={`w-full text-left bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 p-6 transition ${
        onClick ? 'hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 cursor-pointer' : 'cursor-default'
      }`}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-500 dark:text-slate-400">{label}</p>
          <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">{value}</p>
          {subtext && <p className="mt-1 text-xs text-gray-400 dark:text-slate-500">{subtext}</p>}
        </div>
        {Icon && (
          <div className={`p-3 rounded-lg ${colorClass}`}>
            <Icon className="w-6 h-6" />
          </div>
        )}
      </div>
    </button>
  );
}