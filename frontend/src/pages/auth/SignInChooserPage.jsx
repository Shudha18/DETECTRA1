import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheckIcon, BuildingOffice2Icon } from '@heroicons/react/24/outline';

/**
 * The sign-in DOOR, not a sign-in FORM.
 *
 * The reason this page exists: DETECTRA has one sign-in screen and it is written
 * for staff — it opens with a "Sign in as" role selector listing Investigation
 * Officer, Forensic Officer, Court User, Auditor and so on. That is correct for
 * the internal platform and wrong for Women Safety, where the person at the
 * keyboard may be a woman who needs help and has no idea what a forensic
 * officer is.
 *
 * So rather than choosing which single form /login should be, /login now asks
 * which product you are signing in to:
 *
 *   Women Safety  -> /women-safety/login   (personal safety app, no roles)
 *   DETECTRA staff-> /internal-login       (role selection, unchanged)
 *
 * This keeps DETECTRA's internal entry point completely intact — an officer
 * bookmarking /login now gets one extra click and then byte-identical behaviour
 * — while a woman never has to see a role list again.
 */
export default function SignInChooserPage() {
  return (
    <div className="min-h-screen bg-slate-950 px-4 py-10 text-slate-100 sm:px-6">
      <div className="mx-auto max-w-md">
        <div className="text-center">
          <ShieldCheckIcon className="mx-auto h-9 w-9 text-cyan-400" aria-hidden="true" />
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-white">Sign in to DETECTRA</h1>
          <p className="mt-2 text-sm text-slate-400">Choose the product you are signing in to.</p>
        </div>

        <div className="mt-8 space-y-3">
          <Link
            to="/women-safety/login"
            className="detectra-glass-card flex items-center gap-4 rounded-2xl p-5 transition-colors hover:border-cyan-500/40"
          >
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15"
            >
              <ShieldCheckIcon className="h-6 w-6 text-cyan-300" />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-semibold text-white">Women Safety</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">
                Personal safety while you travel. No account terms, no role selection.
              </span>
            </span>
          </Link>

          <Link
            to="/internal-login"
            className="detectra-glass-card flex items-center gap-4 rounded-2xl p-5 transition-colors hover:border-slate-500/40"
          >
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-700/50"
            >
              <BuildingOffice2Icon className="h-6 w-6 text-slate-300" />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-semibold text-white">
                DETECTRA staff
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">
                Officers, forensic, legal, court, audit and administration staff.
              </span>
            </span>
          </Link>
        </div>

        <p className="mt-8 text-center text-xs text-slate-500">
          New to Women Safety?{' '}
          <Link
            to="/women-safety/register"
            className="font-medium text-cyan-300 hover:text-cyan-200"
          >
            Create Safety Account
          </Link>
        </p>
      </div>
    </div>
  );
}