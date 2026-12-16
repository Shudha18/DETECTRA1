import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheckIcon } from '@heroicons/react/24/outline';
import SafetyPrivacyNotice from '../../components/safety/SafetyPrivacyNotice';

/**
 * Chrome for the PRE-LOGIN Women Safety pages (entry + registration).
 *
 * These two screens sit outside the authenticated dashboard on purpose: a
 * woman who has never used DETECTRA must be able to reach them from the public
 * landing page without a token, a role or any knowledge of the platform. Once
 * she has an account, every other Women Safety screen uses
 * `WomenSafetyPageShell`, which renders inside the real dashboard shell.
 *
 * Visually continuous with the platform: same `detectra-hero-gradient`, same
 * glass cards, same type scale.
 */
export default function WomenSafetyPublicShell({ title, subtitle, children, footer, maxWidth = 'max-w-2xl' }) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="detectra-hero-gradient absolute inset-0" aria-hidden="true" />

      <div className="relative flex min-h-screen flex-col">
        <nav className="border-b border-white/5 px-4 py-4 sm:px-6">
          <div className="mx-auto flex max-w-5xl items-center justify-between">
            {/* The wordmark returns to the WOMEN SAFETY entry, not the
                DETECTRA platform home. A woman registering at 2am should not be
                able to wander into the investigation platform by tapping the
                logo. */}
            <Link to="/women-safety" className="flex items-center gap-2.5">
              <ShieldCheckIcon className="h-6 w-6 text-cyan-400" aria-hidden="true" />
              <span className="text-base font-bold tracking-tight">DETECTRA</span>
            </Link>
            {/* Sign in goes to the SAFETY sign-in page. This used to point at
                /login, which is DETECTRA's staff entry point. */}
            <Link
              to="/women-safety/login"
              className="rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:border-white/20 hover:text-white"
            >
              Sign in
            </Link>
          </div>
        </nav>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
          <div className={maxWidth}>
            {title && (
              <header className="mb-7">
                <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h1>
                {subtitle && (
                  <p className="mt-2 text-sm leading-relaxed text-slate-400 sm:text-base">{subtitle}</p>
                )}
              </header>
            )}
            {children}
          </div>
        </main>

        <footer className="border-t border-white/5 px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-5xl space-y-4">
            {footer}
            <SafetyPrivacyNotice />
          </div>
        </footer>
      </div>
    </div>
  );
}
