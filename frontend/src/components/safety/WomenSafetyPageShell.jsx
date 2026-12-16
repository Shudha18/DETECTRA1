import React from 'react';
import { Link } from 'react-router-dom';
import Layout from '../common/Layout';
import PersonalSafetyLayout from './PersonalSafetyLayout';
import LoadingSpinner from '../common/LoadingSpinner';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import useAuth from '../../hooks/useAuth';

/**
 * Shared shell for every Women Safety module page.
 *
 * This component is used by BOTH audiences, which is the trap in it:
 *
 *   - A WOMEN_USER's own screens (Home, Setup, Journey).
 *   - Internal screens that happen to sit in the same module (SOSPage,
 *     EmergencyFeedPage, EscalationsPage, SafetyDashboard, the responder
 *     journey and contact screens).
 *
 * So it renders differently by role. A WOMEN_USER gets PersonalSafetyLayout,
 * which has no sidebar and no internal navigation. Everyone else keeps the
 * shared <Layout> exactly as before, so the responder experience and every
 * other role are untouched.
 *
 * The branch is on the signed-in role rather than on a prop, because the thing
 * that must never happen is a WOMEN_USER being rendered with internal chrome.
 * A prop would let a future page get that wrong; a role check cannot.
 */
export default function WomenSafetyPageShell({ title, description, badge, actions, children, crumb = 'Women Safety' }) {
  const { isWomenUser } = useAuth();

  // Her breadcrumb points at her own home, not at the generic "/dashboard"
  // redirect, which would send her straight back into a role dashboard.
  const homeCrumb = isWomenUser() ? '/women-safety/home' : '/dashboard';

  const content = (
    <div className="relative min-h-screen overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-b from-slate-100 via-slate-50 to-slate-100 dark:from-slate-950 dark:via-[#0a1122] dark:to-slate-950" aria-hidden="true" />
      <div className="detectra-grid-bg absolute inset-0 opacity-40 pointer-events-none motion-reduce:hidden" aria-hidden="true" />

      <div className="relative z-10 mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Breadcrumb. Hidden for her: the shell already has a header and a
            four-item navigation, and a second path line above it is noise. */}
        {!isWomenUser() && (
          <nav className="mb-4 text-[11px] text-slate-500">
            <Link to={homeCrumb} className="hover:text-slate-700 dark:hover:text-slate-300 transition-colors">Dashboard</Link>
            <span className="mx-1.5 text-slate-600">/</span>
            <span className="text-slate-600 dark:text-slate-400">{crumb}</span>
          </nav>
        )}

        {/* Page header. For her the real page heading is the first thing in the
            content flow, so the title is not repeated above it. */}
        <div className={`mb-6 flex flex-wrap items-end justify-between gap-4 ${isWomenUser() ? 'sr-only' : ''}`}>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight flex items-center gap-3">
              {title}
              {badge && (
                <span className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                  {badge}
                </span>
              )}
            </h1>
            {description && <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{description}</p>}
          </div>
          {actions}
        </div>

        {children}
      </div>
    </div>
  );

  if (isWomenUser()) {
    return <PersonalSafetyLayout>{content}</PersonalSafetyLayout>;
  }

  return <Layout>{content}</Layout>;
}

/**
 * Standard LOADING / EMPTY / ERROR panels shared by all safety pages.
 * Keeps every screen honest: a spinner while loading, an empty message when
 * there is no data, and a friendly retryable error instead of a blank page.
 */
export function SafetyPanelState({ loading, error, empty, emptyMessage = 'Nothing to show yet.', onRetry }) {
  if (loading) {
    return <div className="flex justify-center py-20"><LoadingSpinner size="lg" /></div>;
  }
  if (error) {
    return (
      <div className="bg-red-950/40 border border-red-800/40 rounded-2xl p-8 text-center">
        <ExclamationTriangleIcon className="h-8 w-8 text-red-400 mx-auto mb-3" />
        <p className="text-red-300 text-sm">{error}</p>
        {onRetry && (
          <button
            onClick={onRetry}
            className="mt-4 inline-flex min-h-[48px] items-center justify-center rounded-lg bg-red-900/30 px-5 py-2.5 text-sm font-medium text-red-200 transition-colors hover:bg-red-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
          >
            Retry
          </button>
        )}
      </div>
    );
  }
  if (empty) {
    return (
      <div className="bg-white/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-12 text-center">
        <p className="text-slate-600 dark:text-slate-400 text-sm">{emptyMessage}</p>
      </div>
    );
  }
  return null;
}