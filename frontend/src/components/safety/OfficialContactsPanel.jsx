import React from 'react';
import { PhoneIcon, EnvelopeIcon, ClockIcon } from '@heroicons/react/24/outline';

/**
 * The DETECTRA-side contacts a woman can be told to call.
 *
 * Everything here comes from GET /safety-profile/official-contacts, which reads
 * server configuration. This component has no hard-coded number and no fallback
 * of its own, because a wrong emergency number is worse than an honest gap: it
 * is the one field on this screen where a plausible-looking placeholder would
 * cost real time in a real emergency.
 *
 * So when a deployment has not configured a contact, the server returns
 * `available: false` with a sentence explaining it, and that sentence is what
 * gets rendered. The panel also states plainly which alerting channels are not
 * wired up, rather than letting the absence imply that raising SOS already
 * notified somebody by SMS or by phone call.
 */
export default function OfficialContactsPanel({ contacts, loading, error, onRetry }) {
  if (loading) {
    return (
      <section aria-labelledby="official-heading" className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-5">
        <h2 id="official-heading" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Who to contact
        </h2>
        <p className="mt-2 text-sm text-slate-500">Loading contact details…</p>
      </section>
    );
  }

  if (error) {
    return (
      <section aria-labelledby="official-heading" className="rounded-2xl border border-red-900/50 bg-red-950/30 p-5">
        <h2 id="official-heading" className="text-sm font-semibold text-red-200">
          Who to contact
        </h2>
        <p className="mt-2 text-sm text-red-300/90">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-lg border border-red-800/60 px-4 text-sm font-medium text-red-200 transition-colors hover:bg-red-900/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70"
          >
            Try again
          </button>
        )}
      </section>
    );
  }

  if (!contacts) return null;

  const emergency = contacts.emergency || {};
  const officer = contacts.safetyOfficer || {};
  // The server names this object `externalDispatch`. The panel used to read
  // `contacts.channels`, which is undefined against the real payload, so the
  // "what happens when you raise SOS" list silently never rendered and the
  // screen said nothing about whether an SMS, a phone call or a police
  // dispatch would be sent. The woman's most important question about pressing
  // SOS was being answered by an object that does not exist.
  const channels = contacts.externalDispatch || contacts.channels || {};

  return (
    <section aria-labelledby="official-heading" className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 p-5">
      <h2 id="official-heading" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
        Who to contact
      </h2>

      <div className="mt-3 space-y-3">
        <ContactRow
          Icon={PhoneIcon}
          label={emergency.label || 'Emergency number'}
          available={emergency.available}
          value={emergency.value}
          hint={emergency.message}
          href={emergency.available && emergency.value ? `tel:${String(emergency.value).replace(/\s+/g, '')}` : null}
        />

        <ContactRow
          Icon={officer.method === 'EMAIL' ? EnvelopeIcon : PhoneIcon}
          label={officer.label || 'Women Safety Officer'}
          available={officer.available}
          value={officer.value}
          hint={officer.hours ? `Available ${officer.hours}` : officer.message}
          href={
            officer.available && officer.value
              ? officer.method === 'EMAIL'
                ? `mailto:${officer.value}`
                : `tel:${String(officer.value).replace(/\s+/g, '')}`
              : null
          }
        />
      </div>

      {/* What raising SOS actually does, in this deployment. The server reports
          each channel honestly, so the screen never implies an SMS or a phone
          call went out when it did not. */}
      {Object.keys(channels).some((k) => typeof channels[k] === 'boolean') && (
        <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            What happens when you raise SOS
          </p>
          <ul className="mt-2 space-y-1.5">
            <ChannelLine
              ok={channels.sms}
              okText="An SMS is sent to your emergency contacts."
              offText="Your emergency contacts are not sent an SMS — this deployment has no SMS provider configured."
            />
            <ChannelLine
              ok={channels.voiceCall}
              okText="A phone call is placed to your emergency contacts."
              offText="No phone call is placed automatically to your emergency contacts."
            />
            <ChannelLine
              ok={channels.pushNotification}
              okText="A push notification is sent to the safety response team."
              offText="The safety response team is not notified by push — they see your SOS when they open the response board."
            />
            <ChannelLine
              ok={channels.policeDispatch}
              okText="Police are dispatched automatically."
              offText="DETECTRA does not contact the police for you. If you are in danger, call your local emergency number."
            />
          </ul>
        </div>
      )}

      {!contacts.configured && (
        <p className="mt-3.5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-3 text-xs leading-relaxed text-amber-100/90">
          <ClockIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            This deployment has not published a DETECTRA emergency number or officer contact yet. The
            entries above say so rather than showing a placeholder. Your own emergency contacts
            still work as normal.
          </span>
        </p>
      )}
    </section>
  );
}

function ContactRow({ Icon, label, available, value, hint, href }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 p-3.5">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={[
            'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
            available ? 'bg-cyan-500/15' : 'bg-slate-100 dark:bg-slate-800/60',
          ].join(' ')}
        >
          <Icon className={['h-4.5 w-4.5', available ? 'text-cyan-300' : 'text-slate-500'].join(' ')} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          {available && value ? (
            <a
              href={href || undefined}
              className="mt-0.5 block break-words text-base font-semibold text-cyan-200 underline decoration-cyan-500/40 underline-offset-4 transition-colors hover:decoration-cyan-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
            >
              {value}
            </a>
          ) : (
            <p className="mt-0.5 text-sm font-medium text-slate-500">Not available</p>
          )}
          {hint && <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p>}
        </div>
      </div>
    </div>
  );
}

function ChannelLine({ ok, okText, offText }) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className={[
          'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
          ok ? 'bg-cyan-400' : 'bg-slate-600',
        ].join(' ')}
      />
      <span className={['text-xs leading-relaxed', ok ? 'text-slate-600 dark:text-slate-400' : 'text-slate-500'].join(' ')}>
        {ok ? okText : offText}
      </span>
    </li>
  );
}
