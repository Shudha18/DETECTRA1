import React from 'react';

/**
 * Large, unambiguous action button for the Women Safety home screen.
 *
 * Mobile-first: every variant is at least 56px tall (min-h-14), so the primary
 * actions are comfortable one-handed. Destructive styling is only used for the
 * emergency variant — red is reserved for emergency states and is not used as
 * general decoration anywhere in this experience.
 */
const VARIANTS = {
  primary: 'detectra-btn-primary text-white',
  neutral:
    'border border-slate-600/70 bg-slate-100 dark:bg-slate-800/40 text-slate-900 dark:text-slate-100 hover:border-slate-500 hover:bg-slate-800/70',
  safe: 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20',
  caution: 'border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20',
  emergency:
    'border border-red-500/50 bg-red-600/90 text-white hover:bg-red-600 focus-visible:ring-red-400/70',
};

export default function SafetyActionButton({
  icon: Icon,
  title,
  description,
  variant = 'neutral',
  onClick,
  disabled = false,
  type = 'button',
  className = '',
  ...rest
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={[
        'flex w-full items-center gap-4 rounded-2xl px-5 py-4 text-left transition-all duration-200',
        'min-h-[72px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:transform-none',
        VARIANTS[variant] || VARIANTS.neutral,
        className,
      ].join(' ')}
      {...rest}
    >
      {Icon && (
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-black/25">
          <Icon className="h-6 w-6" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{title}</span>
        {description && (
          <span className="mt-0.5 block text-xs font-normal opacity-80">{description}</span>
        )}
      </span>
    </button>
  );
}
