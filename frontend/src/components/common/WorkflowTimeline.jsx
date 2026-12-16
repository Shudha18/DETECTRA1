import React from 'react';
import {
  CheckCircleIcon as CheckSolid,
  ClockIcon,
  ExclamationCircleIcon,
  ArrowLeftCircleIcon,
} from '@heroicons/react/24/outline';
import { XCircleIcon as XSolid } from '@heroicons/react/24/solid';

const ERROR_STATES = ['SENT_BACK', 'CORRECTION_REQUIRED', 'REJECTED'];

function StatusIcon({ state, reducedMotion }) {
  if (state === 'done') {
    return <CheckSolid className="h-8 w-8 text-emerald-400" />;
  }
  if (state === 'error') {
    return <XSolid className="h-8 w-8 text-red-400" />;
  }
  if (state === 'returned') {
    return (
      <div className="relative">
        <div className="h-8 w-8 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
          <ArrowLeftCircleIcon className="h-5 w-5 text-amber-400" />
        </div>
        <div
          className={`absolute inset-0 rounded-full border-2 border-amber-400/60 ${
            reducedMotion ? 'opacity-40' : 'animate-ping opacity-20'
          }`}
        />
      </div>
    );
  }
  if (state === 'current') {
    return (
      <div className="relative">
        <div className="h-8 w-8 rounded-full bg-indigo-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
          <ClockIcon className="h-5 w-5 text-slate-900 dark:text-white" />
        </div>
        <div
          className={`absolute -inset-1 rounded-full border-2 border-indigo-400 ${
            reducedMotion ? 'opacity-30' : 'animate-ping opacity-20'
          }`}
        />
      </div>
    );
  }
  return (
    <div className="h-8 w-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center">
      <ExclamationCircleIcon className="h-4 w-4 text-slate-500" />
    </div>
  );
}

export default function WorkflowTimeline({ steps = [], currentStep = 0 }) {
  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;

  return (
    <div className="flow-root">
      <ul className="-mb-8">
        {steps.map((step, index) => {
          const isLast = index === steps.length - 1;
          const status = step.status;
          const isCurrent = index === currentStep;
          const isDone =
            status === 'COMPLETED' || status === 'APPROVED' || index < currentStep;
          const isError = ERROR_STATES.includes(status);
          const isReturned = status === 'SENT_BACK' || status === 'CORRECTION_REQUIRED';

          let state = 'pending';
          if (isDone && !isCurrent) state = 'done';
          else if (isError && isCurrent) state = isReturned ? 'returned' : 'error';
          else if (isCurrent) state = 'current';

          const textColor = state === 'done'
            ? 'text-emerald-300'
            : state === 'error'
              ? 'text-red-300'
              : isCurrent
                ? 'text-indigo-300'
                : 'text-slate-600 dark:text-slate-400';

          return (
            <li key={index}>
              <div className={`relative ${!isLast ? 'pb-8' : ''}`}>
                {!isLast && (
                  <div
                    className={`absolute left-4 top-4 -ml-px h-full w-0.5 ${
                      isDone ? 'bg-emerald-500/70' : 'bg-slate-700'
                    }`}
                  />
                )}

                <div className="relative flex items-start space-x-3">
                  <div className="relative">
                    <StatusIcon state={state} reducedMotion={reducedMotion} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className={`text-sm font-medium ${textColor}`}>
                        {step.title || step.name}
                      </p>
                      {status && (
                        <span className="text-[11px] font-medium text-slate-500 border border-slate-300 dark:border-slate-700 rounded-md px-1.5 py-0.5">
                          {status.replace(/_/g, ' ').toLowerCase()}
                        </span>
                      )}
                    </div>
                    {step.description && (
                      <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{step.description}</p>
                    )}
                    {step.assignee && (
                      <p className="mt-0.5 text-xs text-slate-500">Assigned to: {step.assignee}</p>
                    )}
                    {step.timestamp && (
                      <p className="mt-0.5 text-xs text-slate-500">{step.timestamp}</p>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}