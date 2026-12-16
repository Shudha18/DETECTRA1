import React from 'react';
// The outline family, like every other Women Safety screen. This component was
// the one place importing a solid glyph, so a completed step sat next to
// outline progress bars at a visibly different weight.
import { SAFETY_ICONS } from './safetyIcons';

const CheckGlyph = SAFETY_ICONS.check;

/**
 * Four-step on-boarding progress indicator for first-time Women Safety users.
 *
 * Deliberately driven entirely by the SERVER response: `steps` arrives from
 * GET /safety-profile/onboarding with the label, order and state for each
 * step. Nothing here hardcodes "Account / Safety Profile / Emergency Contact /
 * Ready", so the indicator can never drift from the backend's own definition of
 * progress.
 *
 * Accessibility: rendered as an ordered list with an accessible name, and the
 * current step is announced via aria-current.
 */
export default function SafetyProgressSteps({ steps = [], className = '' }) {
  if (!steps.length) return null;

  return (
    <nav aria-label="Setup progress" className={className}>
      <ol className="flex items-stretch gap-1.5 sm:gap-2">
        {steps.map((s, i) => {
          const isComplete = s.state === 'COMPLETE';
          const isCurrent = s.state === 'CURRENT';

          return (
            <li key={s.step} className="flex-1 min-w-0">
              <div
                aria-current={isCurrent ? 'step' : undefined}
                className={[
                  'h-1.5 rounded-full transition-colors duration-300',
                  isComplete ? 'bg-emerald-400/80' : isCurrent ? 'bg-cyan-400' : 'bg-slate-700/70',
                ].join(' ')}
              />
              <div className="mt-2.5 flex items-start gap-1.5">
                <span
                  aria-hidden="true"
                  className={[
                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                    isComplete
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : isCurrent
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'bg-slate-700/60 text-slate-500',
                  ].join(' ')}
                >
                  {isComplete ? <CheckGlyph className="h-3 w-3" /> : i + 1}
                </span>
                <span
                  className={[
                    'truncate text-xs font-medium leading-snug sm:text-sm',
                    isComplete
                      ? 'text-emerald-300/90'
                      : isCurrent
                        ? 'text-cyan-200'
                        : 'text-slate-500',
                  ].join(' ')}
                >
                  {s.label}
                </span>
              </div>
              <span className="sr-only">
                {s.label}: {isComplete ? 'complete' : isCurrent ? 'current step' : 'not started'}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
