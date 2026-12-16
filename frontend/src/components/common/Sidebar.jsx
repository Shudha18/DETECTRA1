import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import useAuth from '../../hooks/useAuth';
import {
  HomeIcon,
  FolderOpenIcon,
  DocumentTextIcon,
  ArrowsRightLeftIcon,
  ShieldCheckIcon,
  ClipboardDocumentListIcon,
  ShieldExclamationIcon,
  ShareIcon,
  CpuChipIcon,
  MagnifyingGlassIcon,
  BellAlertIcon,
  UserGroupIcon,
  XMarkIcon,
  UsersIcon,
  MapPinIcon,
  BookOpenIcon,
} from '@heroicons/react/24/outline';

const navSections = [
  {
    title: 'Main',
    items: [
      { label: 'Dashboard', path: '/dashboard', icon: HomeIcon, roles: null },
      { label: 'Demo Workflow Guide', path: '/demo-guide', icon: BookOpenIcon },
    ],
  },
  {
    title: 'Investigation',
    items: [
      { label: 'Cases', path: '/cases', icon: FolderOpenIcon, permission: 'cases.view' },
      { label: 'Documents', path: '/documents', icon: DocumentTextIcon, permission: 'documents.view' },
      { label: 'Workflow', path: '/workflow', icon: ArrowsRightLeftIcon, permission: 'workflow.view' },
    ],
  },
  {
    title: 'Evidence & Audit',
    items: [
      { label: 'Evidence', path: '/evidence', icon: ShieldCheckIcon, permission: 'evidence.view' },
{ label: 'Audit Log',     path: '/audit',    icon: ClipboardDocumentListIcon, permission: 'audit.view' },
      { label: 'Security',      path: '/security', icon: ShieldExclamationIcon,      permission: 'audit.view' },
      { label: 'Sharing',    path: '/sharing',  icon: ShareIcon,                 permission: 'cases.view' },
    ],
  },
  {
    title: 'Intelligence',
    items: [
      { label: 'Intelligence Search', path: '/search', icon: MagnifyingGlassIcon, permission: 'cases.view' },
      { label: 'AI Analysis', path: '/ai-analysis', icon: CpuChipIcon, permission: 'documents.verify' },
    ],
  },
  {
    title: 'Women Safety',
    items: [
      { label: 'My Safety Home', path: '/women-safety/home', icon: ShieldCheckIcon, roles: ['WOMEN_USER'] },
      { label: 'Safety Home', path: '/safety', icon: ShieldCheckIcon, permission: 'safety.view' },
      { label: 'Emergency Feed', path: '/safety/emergency', icon: ShieldExclamationIcon, permission: 'safety.emergency_view' },
      { label: 'Raise SOS', path: '/safety/sos', icon: BellAlertIcon, permission: 'safety.emergency_trigger' },
      { label: 'Emergency Contacts', path: '/safety/contacts', icon: UserGroupIcon, permission: 'safety.emergency_contacts' },
      { label: 'Safe Journeys', path: '/safety/journeys', icon: MapPinIcon, permission: 'safety.journey_track' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { label: 'User Management', path: '/admin/users', icon: UsersIcon, permission: 'users.view' },
    ],
  },
];

export default function Sidebar({ isOpen, onClose }) {
  const { hasPermission, role, getDashboardPath } = useAuth();
  const dashboardPath = getDashboardPath ? getDashboardPath() : '/dashboard';
  const location = useLocation();

  const canSeeItem = (item) => {
    if (item.roles) {
      return item.roles.includes(role);
    }
    if (item.permission) {
      return hasPermission(item.permission);
    }
    return true;
  };

  const isItemActive = (item) => {
    const target = item.path === '/dashboard' ? dashboardPath : item.path;
    if (target === '/') return location.pathname === '/';
    return location.pathname === target || location.pathname.startsWith(`${target}/`);
  };

  return (
    <aside
      className={`
        fixed top-0 left-0 z-40 h-screen w-64 bg-slate-50 dark:bg-slate-900 text-white
        transform transition-transform duration-200 ease-in-out
        lg:translate-x-0
        ${isOpen ? 'translate-x-0' : '-translate-x-full'}
      `}
    >
      <div className="flex items-center justify-between h-16 px-6 border-b border-slate-300 dark:border-slate-700">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
            <ShieldCheckIcon className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-bold tracking-tight">Detectra</span>
        </div>
        <button
          onClick={onClose}
          className="lg:hidden text-slate-600 dark:text-slate-400 hover:text-white"
        >
          <XMarkIcon className="w-5 h-5" />
        </button>
      </div>

      <nav className="mt-4 px-3 overflow-y-auto h-[calc(100%-4rem)]">
        {navSections.map((section) => {
          const visibleItems = section.items.filter((item) => canSeeItem(item));
          if (visibleItems.length === 0) return null;
          const sectionActive = visibleItems.some((item) => isItemActive(item));

          return (
            <div key={section.title} className="mb-6">
              <p className={`px-3 mb-2 text-xs font-semibold uppercase tracking-wider transition-colors ${sectionActive ? 'text-indigo-300' : 'text-slate-500'}`}>
                {section.title}
              </p>
              {visibleItems.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path === '/dashboard' ? dashboardPath : item.path}
                  end={item.path === '/dashboard' || item.path === '/safety' || item.path === '/women-safety/home'}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `flex items-center px-3 py-2.5 mb-1 rounded-lg text-sm font-medium transition-colors
                    ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 hover:text-white'
                    }`
                  }
                >
                  <item.icon className="w-5 h-5 mr-3 flex-shrink-0" />
                  {item.label}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
