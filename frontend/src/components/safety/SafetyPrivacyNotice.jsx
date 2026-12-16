import React from 'react';
import { LockClosedIcon } from '@heroicons/react/24/outline';

/**
 * Privacy notice shown across the Women Safety experience.
 *
 * The wording is deliberately careful. It describes access in terms of the
 * platform's actual access controls and the woman's own settings, and it makes
 * no absolute promise. Specifically it does NOT claim that police can track
 * anyone, and it does NOT imply continuous tracking outside an active journey —
 * location sharing only happens while a journey or an emergency is running.
 */
export default function SafetyPrivacyNotice({ className = '' }) {
  return (
    <aside
      aria-label="Privacy notice"
      className={`flex gap-3 rounded-xl border border-slate-300 dark:border-slate-700/50 bg-white/60 dark:bg-slate-900/40 p-4 ${className}`}
    >
      <LockClosedIcon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        Your safety information and journey location are shared only with authorized safety personnel
        according to your safety settings and the platform&apos;s access controls.
        <span className="mt-1.5 block text-slate-500">
          Your location is shared while a journey or emergency is active — not continuously.
          Your emergency contacts are never called or messaged automatically.
        </span>
      </p>
    </aside>
  );
}
