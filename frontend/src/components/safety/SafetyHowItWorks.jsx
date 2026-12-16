import React, { useState } from 'react';
import { ChevronDownIcon, QuestionMarkCircleIcon } from '@heroicons/react/24/outline';

/**
 * "How Women Safety works" — the short explanation shown the first time a
 * woman opens Women Safety.
 *
 * Kept to six short steps on purpose. Investigation vocabulary (RBAC, cases,
 * workflows, responders, escalations) is deliberately absent: this panel is
 * product language only.
 *
 * Collapsed by default on small screens so the home screen is not buried under
 * text, but the heading is always visible so the panel is discoverable.
 */
const STEPS = [
  {
    title: 'Start your journey',
    body: 'Tell DETECTRA you are heading somewhere and when you expect to arrive.',
  },
  {
    title: 'Tell us where you are going',
    body: 'Add your destination. DETECTRA watches for you arriving safely.',
  },
  {
    title: 'Share your location while travelling',
    body: 'Your phone shares your location during a journey, not before or after it.',
  },
  {
    title: 'Tap “I Reached Safely”',
    body: 'When you arrive, one tap ends the journey and stops monitoring.',
  },
  {
    title: 'Tap “I Feel Unsafe” if you need help',
    body: 'If something feels wrong, tell us straight away.',
  },
  {
    title: 'Use SOS in an emergency',
    body: 'SOS alerts the safety response team immediately.',
  },
];

export default function SafetyHowItWorks({ defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="detectra-glass-card rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="safety-how-it-works"
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.02] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 min-h-[56px]"
      >
        <span className="flex items-center gap-3">
          <QuestionMarkCircleIcon className="h-5 w-5 shrink-0 text-cyan-400" aria-hidden="true" />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">How Women Safety works</span>
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div id="safety-how-it-works" className="border-t border-white/5 px-5 py-4">
          <ol className="space-y-3.5">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-500/15 text-[11px] font-bold text-cyan-300"
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">{s.title}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-slate-600 dark:text-slate-400">{s.body}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
