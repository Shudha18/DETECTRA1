import React from 'react';
import { Bars3Icon, BellIcon, ArrowRightOnRectangleIcon, SunIcon, MoonIcon } from '@heroicons/react/24/outline';
import useAuth from '../../hooks/useAuth';
import { useTheme } from '../../context/ThemeContext';

export default function Header({ onToggleSidebar, sidebarOpen }) {
  const { user, logout, role } = useAuth();
  const { darkMode, toggleTheme } = useTheme();

  const getRoleBadgeColor = (userRole) => {
    const colors = {
      SUPER_ADMIN: 'bg-red-100 text-red-800',
      INVESTIGATION_OFFICER: 'bg-blue-100 text-blue-800',
      SENIOR_OFFICER: 'bg-indigo-100 text-indigo-800',
      SUPER_OFFICER: 'bg-purple-100 text-purple-800',
      FORENSIC_OFFICER: 'bg-green-100 text-green-800',
      LEGAL_OFFICER: 'bg-yellow-100 text-yellow-800',
      COURT_USER: 'bg-orange-100 text-orange-800',
      AUDITOR: 'bg-gray-100 text-gray-800',
      SAFETY_RESPONDER: 'bg-pink-100 text-pink-800',
      WOMEN_USER: 'bg-rose-100 text-rose-800',
      READ_ONLY_OFFICER: 'bg-slate-100 text-slate-800',
    };
    return colors[userRole] || 'bg-slate-100 text-slate-800';
  };

  const formatRole = (userRole) => {
    if (!userRole) return '';
    return userRole
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  };

  return (
    <header className="sticky top-0 z-20 h-16 bg-white dark:bg-slate-900/80 dark:backdrop-blur-md border-b border-gray-200 dark:border-slate-800 flex items-center justify-between px-6">
      <div className="flex items-center">
        <button
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={sidebarOpen}
          className="text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-white lg:hidden mr-4"
        >
          <Bars3Icon className="w-6 h-6" />
        </button>
        <h1 className="text-lg font-semibold text-gray-800 dark:text-white hidden sm:block">
          Detectra
        </h1>
      </div>

      <div className="flex items-center space-x-4">
        <button
          onClick={toggleTheme}
          className="text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-white"
        >
          {darkMode ? <SunIcon className="w-5 h-5" /> : <MoonIcon className="w-5 h-5" />}
        </button>

        <button className="relative text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-white" aria-label="Notifications">
          <BellIcon className="w-5 h-5" />
        </button>

        {role && (
          <span className={`hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getRoleBadgeColor(role)}`}>
            {formatRole(role)}
          </span>
        )}

        <div className="hidden md:flex items-center space-x-3">
          <div className="text-right">
            <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {user?.name || 'User'}
            </p>
            <p className="text-xs text-gray-500 dark:text-slate-400">
              {user?.email || ''}
            </p>
          </div>
          <div className="w-9 h-9 rounded-full bg-blue-600 flex items-center justify-center text-white text-sm font-bold">
            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
          </div>
        </div>

        <button
          onClick={logout}
          className="text-gray-500 dark:text-slate-400 hover:text-red-500 dark:hover:text-red-400"
          title="Logout"
        >
          <ArrowRightOnRectangleIcon className="w-5 h-5" />
        </button>
      </div>
    </header>
  );
}
