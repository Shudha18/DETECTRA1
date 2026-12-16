import React, { useEffect, useState } from 'react';
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  PhoneIcon,
  MapPinIcon,
  TruckIcon,
  ClockIcon,
  XMarkIcon,
  ArrowPathIcon,
  ShieldExclamationIcon,
} from '@heroicons/react/24/outline';
import useDeviceLocation, { LOCATION_REQUESTING } from '../../hooks/useDeviceLocation';

/**
 * The three things a woman can do while travelling, kept visually and
 * behaviourally distinct because they mean very different things:
 *
 *   🟢 I'M SAFE       — routine. Confirms she is fine. Creates no alert.
 *   🟠 I FEEL UNSAFE  — a safety alert. Creates a THREAT_REPORT for a responder.
 *   🔴 SOS            — an emergency. Reuses the existing Part 3 SOS flow.
 *
 * The middle one is the one that gets confused with SOS in the wrong direction:
 * a woman who feels unsafe but is not in immediate danger must reach a
 * responder WITHOUT triggering a full emergency dispatch. So the unsafe form is
 * a separate dialog, it says in words what will happen, and it never touches
 * the SOS endpoint. Equally, SOS is never reachable from inside the unsafe
 * dialog by accident.
 *
 * Nothing here invents data. If live location is unavailable the alert still
 * goes through and the screen says plainly that no position was attached,
 * because withholding a safety alert over a missing GPS lock would be the
 * worse failure.
 */

const FEEL_UNSAFE_REASONS = [
  { value: 'FOLLOWED', label: 'Someone is following me' },
  { value: 'RECEIVED_THREATS', label: 'I received threats or abuse' },
  { value: 'INTRUDED_PERSONAL_SPACE', label: 'Someone will not leave me alone' },
  { value: 'DRIVER_BEHAVIOR', label: 'The driver is behaving badly' },
  { value: 'DANGEROUS_ENVIRONMENT', label: 'The place feels unsafe' },
  { value: 'HEALTH_EMERGENCY', label: 'I feel unwell' },
  { value: 'OTHER', label: 'Something else' },
  { value: 'UNSPECIFIED', label: 'I would rather not say' },
];

const actionClass =
  'inline-flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-xl px-5 text-left text-base font-semibold transition-colors disabled:opacity-50';

export default function JourneySafetyActions({ journey, vehicles, onCheckIn, onUnsafe, onSos, onStillTravelling, busy, overdue }) {
  const [dialog, setDialog] = useState(null); // 'safe' | 'unsafe' | 'sos' | null

  const close = () => setDialog(null);

  return (
    <>
      <div className="space-y-2.5">
        {/* When the journey is running late, this is the action that actually
            fits the situation: she is fine, just behind schedule. It sits
            above "I'm safe" because saying "I'm safe" alone would leave the
            overdue signal on the responder's screen with no new expected
            arrival to show for it. */}
        {overdue && onStillTravelling && (
          <button
            type="button"
            onClick={() => setDialog('travelling')}
            disabled={busy}
            className={`${actionClass} border border-cyan-500/40 bg-cyan-500/10 text-cyan-100 hover:bg-cyan-500/20`}
          >
            <MapPinIcon className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>
              I'M STILL TRAVELLING
              <span className="block text-xs font-normal text-cyan-100/70">
                Update your expected arrival time
              </span>
            </span>
          </button>
        )}

        {/* 🟢 routine */}
        <button
          type="button"
          onClick={() => setDialog('safe')}
          disabled={busy}
          className={`${actionClass} border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20`}
        >
          <CheckCircleIcon className="h-6 w-6 shrink-0" aria-hidden="true" />
          <span>
            I'M SAFE
            <span className="block text-xs font-normal text-emerald-200/70">Confirm you are fine and still travelling</span>
          </span>
        </button>

        {/* 🟠 attention */}
        <button
          type="button"
          onClick={() => setDialog('unsafe')}
          disabled={busy}
          className={`${actionClass} border border-amber-500/50 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20`}
        >
          <ExclamationTriangleIcon className="h-6 w-6 shrink-0" aria-hidden="true" />
          <span>
            I FEEL UNSAFE
            <span className="block text-xs font-normal text-amber-200/70">Alert a Safety Responder that you need watching</span>
          </span>
        </button>

        {/* 🔴 emergency */}
        <button
          type="button"
          onClick={() => setDialog('sos')}
          className={`${actionClass} border-2 border-red-500/60 bg-red-500/15 text-red-100 hover:bg-red-500/25`}
        >
          <PhoneIcon className="h-6 w-6 shrink-0" aria-hidden="true" />
          <span>
            SOS — EMERGENCY HELP
            <span className="block text-xs font-normal text-red-200/70">For immediate danger. Raises a full emergency alert.</span>
          </span>
        </button>
      </div>

      {dialog === 'safe' && (
        <ConfirmSafeDialog
          onCancel={close}
          busy={busy}
          onConfirm={async () => {
            close();
            await onCheckIn();
          }}
        />
      )}

      {dialog === 'travelling' && (
        <StillTravellingDialog
          journey={journey}
          busy={busy}
          onCancel={close}
          onSubmit={async (payload) => {
            await onStillTravelling(payload);
            close();
          }}
        />
      )}

      {dialog === 'unsafe' && (
        <FeelUnsafeDialog
          journey={journey}
          vehicles={vehicles}
          busy={busy}
          onCancel={close}
          onSos={() => {
            close();
            onSos();
          }}
          onSubmit={async (payload) => {
            await onUnsafe(payload);
            close();
          }}
        />
      )}

      {dialog === 'sos' && (
        <SosHandOffDialog
          journey={journey}
          onCancel={close}
          onConfirm={() => {
            close();
            onSos();
          }}
        />
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* 🟢 I'm safe                                                                */
/* -------------------------------------------------------------------------- */

function ConfirmSafeDialog({ onConfirm, onCancel, busy }) {
  const ref = React.useRef(null);
  useFocusTrap(ref, onCancel);

  return (
    <DialogShell ref={ref} onCancel={onCancel} labelledBy="safe-confirm-title" tone="emerald">
      <div className="flex items-start gap-3">
        <CheckCircleIcon className="h-7 w-7 shrink-0 text-emerald-400" aria-hidden="true" />
        <h2 id="safe-confirm-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Are you safe and continuing your journey?
        </h2>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        This records a check-in so your safety team knows you are fine. It does not raise an
        alert and no emergency contact is notified.
      </p>

      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-slate-600 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          autoFocus
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-emerald-500/50 bg-emerald-500/20 px-5 text-sm font-bold text-emerald-100 transition-colors hover:bg-emerald-500/30 disabled:opacity-50"
        >
          {busy ? 'Recording…' : "Yes, I'm Safe"}
        </button>
      </div>
    </DialogShell>
  );
}

/* -------------------------------------------------------------------------- */
/* 🔵 I'm still travelling                                                     */
/* -------------------------------------------------------------------------- */

/**
 * She is running late and is telling us she is fine and still on her way.
 *
 * The tone matters here more than anywhere else on this screen: a woman who is
 * merely behind schedule is being told, by a screen that otherwise deals in
 * emergencies, that she is on schedule again. Nothing here implies an incident
 * happened or that anyone was dispatched.
 *
 * A position is requested because a late journey with a real fix is more useful
 * to a responder than a late journey without one — but permission being refused
 * never blocks her from updating her arrival time.
 */
function StillTravellingDialog({ journey, onSubmit, onCancel, busy }) {
  const ref = React.useRef(null);
  useFocusTrap(ref, onCancel);
  const loc = useDeviceLocation();
  const [error, setError] = useState('');

  useEffect(() => {
    if (loc.state === LOCATION_REQUESTING) loc.request().catch(() => {});
    // Requested once on open. A refusal is reported, never treated as a reason
    // to stop her updating her journey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setError('');
    const position = loc.isLive ? loc.position : null;
    try {
      await onSubmit(
        position
          ? { lat: position.lat, lng: position.lng, accuracy: position.accuracy, capturedAt: position.capturedAt }
          : {}
      );
    } catch (err) {
      setError(
        err?.response?.data?.message
          || 'We could not update your expected arrival time. Please try again.'
      );
    }
  };

  return (
    <DialogShell ref={ref} onCancel={onCancel} labelledBy="travelling-title" tone="cyan">
      <div className="flex items-start gap-3">
        <MapPinIcon className="h-7 w-7 shrink-0 text-cyan-300" aria-hidden="true" />
        <h2 id="travelling-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Still on your way?
        </h2>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        Thanks for letting us know. We will set a new expected arrival time from now, using the
        journey length you told us about. This is only a timing update — it does not raise an alert.
      </p>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
          <dt className="text-[11px] uppercase tracking-wider text-slate-500">Was expected</dt>
          <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">{fmtTime(journey.expectedArrivalAt)}</dd>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
          <dt className="text-[11px] uppercase tracking-wider text-slate-500">Destination</dt>
          <dd className="mt-1 break-words text-sm font-medium text-slate-800 dark:text-slate-200">
            {journey.destination || 'Not set'}
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        {loc.state === LOCATION_REQUESTING
          ? 'Getting your location to update your journey…'
          : loc.isLive
            ? `Location captured (accuracy ${Math.round(loc.position.accuracy || 0)} m).`
            : 'Your location is not being shared, and that is fine — your arrival time will still be updated.'}
      </p>
      {loc.error && <p className="mt-2 text-xs leading-relaxed text-amber-200/90">{loc.error}</p>}
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-200">
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-slate-600 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy || loc.state === LOCATION_REQUESTING}
          autoFocus
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-cyan-500/50 bg-cyan-500/20 px-5 text-sm font-bold text-cyan-50 transition-colors hover:bg-cyan-500/30 disabled:opacity-50"
        >
          {busy ? 'Updating…' : "Yes, I'm Still Travelling"}
        </button>
      </div>
    </DialogShell>
  );
}

/* -------------------------------------------------------------------------- */
/* 🟠 I feel unsafe                                                           */
/* -------------------------------------------------------------------------- */

function FeelUnsafeDialog({ journey, vehicles, onSubmit, onCancel, onSos, busy }) {
  const ref = React.useRef(null);
  const loc = useDeviceLocation();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [attempted, setAttempted] = useState(false);
  useFocusTrap(ref, onCancel);

  const vehicle = vehicles?.find((v) => v.value === journey.vehicleType);

  // Try for a position as soon as she opens this, because if she is in trouble
  // she should not have to go looking for a button.
  useEffect(() => {
    if (loc.state === 'idle') loc.request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setAttempted(true);
    if (!reason) return;
    await onSubmit({
      reasonCategory: reason,
      reason: details.slice(0, 500) || undefined,
      details: details || undefined,
      // Attached only when a real fix exists. No coordinate is ever invented.
      ...(loc.isLive
        ? {
            lat: loc.position.lat,
            lng: loc.position.lng,
            accuracy: loc.position.accuracy,
            capturedAt: loc.position.capturedAt,
          }
        : {}),
    });
  };

  return (
    <DialogShell ref={ref} onCancel={onCancel} labelledBy="unsafe-title" tone="amber" wide>
      <div className="flex items-start gap-3">
        <ExclamationTriangleIcon className="h-7 w-7 shrink-0 text-amber-400" aria-hidden="true" />
        <div>
          <h2 id="unsafe-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">I Feel Unsafe</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">Tell us what is happening.</p>
        </div>
      </div>

      {/* Explicitly not SOS. This is the distinction the whole screen exists for. */}
      <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs leading-relaxed text-amber-100/90">
        This raises a <strong>safety alert</strong> for the authorized Safety Responder so they can watch
        your journey. It is <strong>not</strong> an emergency dispatch.
        {` If you are in immediate danger, use SOS instead.`}
      </p>

      {/* ---------------- what the system already knows ---------------- */}
      <section className="mt-5 rounded-xl border border-white/10 bg-black/25">
        <h3 className="border-b border-white/10 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
          Already attached — you do not need to enter this
        </h3>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-2">
          <Known label="Journey" value={journey.destination || journey.destinationLocation?.address || 'No destination set'} icon={<MapPinIcon className="h-3.5 w-3.5" aria-hidden="true" />} />
          <Known label="Travelling by" value={vehicle?.label || journey.vehicleType || 'Not recorded'} icon={<TruckIcon className="h-3.5 w-3.5" aria-hidden="true" />} />
          {journey.vehicleNumber && <Known label="Vehicle number" value={journey.vehicleNumber} icon={<TruckIcon className="h-3.5 w-3.5" aria-hidden="true" />} />}
          <Known label="Expected arrival" value={fmtTime(journey.expectedArrivalAt)} icon={<ClockIcon className="h-3.5 w-3.5" aria-hidden="true" />} />
          <Known label="Started" value={fmtTime(journey.startedAt)} icon={<ClockIcon className="h-3.5 w-3.5" aria-hidden="true" />} />
          <Known
            label="Current location"
            value={loc.isLive ? `Live — accurate to about ${loc.position.accuracy} m` : 'Not available'}
            icon={<MapPinIcon className="h-3.5 w-3.5" aria-hidden="true" />}
            muted={!loc.isLive}
          />
        </dl>
        {loc.state === LOCATION_REQUESTING && (
          <p className="px-4 pb-3 text-xs text-slate-600 dark:text-slate-400">Getting your current location…</p>
        )}
        {!loc.isLive && loc.state !== LOCATION_REQUESTING && (
          <p className="border-t border-white/10 px-4 py-3 text-xs leading-relaxed text-amber-200/90">
            {loc.error || 'Your current location could not be read.'} You can still send the alert —
            it will be raised <strong>without coordinates</strong> rather than with a made-up position.
            <button
              type="button"
              onClick={loc.request}
              className="ml-2 inline-flex min-h-[40px] items-center gap-1 py-1 underline hover:text-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
            >
              <ArrowPathIcon className="h-3 w-3" aria-hidden="true" /> Try again
            </button>
          </p>
        )}
      </section>

      {/* ---------------- what she needs to add ---------------- */}
      <div className="mt-5 space-y-4">
        <div>
          <label htmlFor="unsafe-reason" className="text-sm font-medium text-slate-800 dark:text-slate-200">
            What is happening?
          </label>
          <select
            id="unsafe-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="detectra-input mt-1.5 w-full appearance-none rounded-xl px-4 py-3 text-base text-slate-900 dark:text-slate-100"
          >
            <option value="" className="bg-slate-50 dark:bg-slate-900">Choose one…</option>
            {FEEL_UNSAFE_REASONS.map((r) => (
              <option key={r.value} value={r.value} className="bg-slate-50 dark:bg-slate-900">{r.label}</option>
            ))}
          </select>
          {attempted && !reason && (
            <p role="alert" className="mt-1.5 text-xs text-amber-300">
              Please choose what is happening so the responder knows what kind of help you need.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="unsafe-details" className="text-sm font-medium text-slate-800 dark:text-slate-200">
            Anything else you want to say <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <textarea
            id="unsafe-details"
            value={details}
            onChange={(e) => setDetails(e.target.value.slice(0, 2000))}
            rows={3}
            maxLength={2000}
            placeholder="For example: the driver is refusing to stop at the address I gave him"
            className="detectra-input mt-1.5 w-full resize-y rounded-xl px-4 py-3 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-600"
          />
        </div>
      </div>

      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-slate-600 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="inline-flex min-h-[52px] flex-[2] items-center justify-center rounded-xl border border-amber-500/50 bg-amber-500/25 px-5 text-sm font-bold text-amber-50 transition-colors hover:bg-amber-500/35 disabled:opacity-50"
        >
          {busy ? 'Sending…' : 'Send Safety Alert'}
        </button>
      </div>

      {/* An explicit, separate way out — never a stray tap away. */}
      <button
        type="button"
        onClick={onSos}
        className="mt-3 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-red-500/40 px-4 py-2.5 text-sm font-semibold text-red-200 transition-colors hover:bg-red-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
      >
        <PhoneIcon className="h-4 w-4" aria-hidden="true" />
        I am in immediate danger — use SOS instead
      </button>
    </DialogShell>
  );
}

/* -------------------------------------------------------------------------- */
/* 🔴 SOS hand-off                                                            */
/* -------------------------------------------------------------------------- */

function SosHandOffDialog({ journey, onConfirm, onCancel }) {
  const ref = React.useRef(null);
  useFocusTrap(ref, onCancel);

  return (
    <DialogShell ref={ref} onCancel={onCancel} labelledBy="sos-title" tone="red">
      <div className="flex items-start gap-3">
        <PhoneIcon className="h-7 w-7 shrink-0 text-red-400" aria-hidden="true" />
        <h2 id="sos-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Raise an emergency SOS?
        </h2>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        SOS raises a full emergency alert for immediate danger. This is different from
        &ldquo;I feel unsafe&rdquo;, which only asks a responder to watch your journey.
      </p>

      <ul className="mt-4 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        <li>· Your account and active journey{journey.destination ? ` to ${journey.destination}` : ''} are attached.</li>
        <li>· Your live location is attached if your device allows it.</li>
        <li>· You can only have one open SOS at a time.</li>
      </ul>

      <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs leading-relaxed text-amber-100/90">
        This alerts the authorized Safety Responder inside Detectra. Detectra does not contact the
        police or any emergency service, so if you are in danger please also call your local
        emergency number.
      </p>

      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-slate-600 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          autoFocus
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border-2 border-red-500/60 bg-red-500/25 px-5 text-sm font-bold text-red-50 transition-colors hover:bg-red-500/35"
        >
          Yes, raise SOS
        </button>
      </div>
    </DialogShell>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * Post-alert state for a safety alert.
 *
 * The wording is deliberate. There is NO notification mechanism in this system
 * — no push, no SMS, no email — so this must not claim a notification was
 * "sent". What is true is that the alert is recorded and available to the
 * authorized Safety Responder in the response queue.
 */
export function SafetyAlertActive({ result, onViewEmergency, onDismiss }) {
  return (
    <section className="rounded-2xl border-2 border-amber-500/50 bg-amber-500/[0.09] p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15" aria-hidden="true">
          <ExclamationTriangleIcon className="h-6 w-6 text-amber-300" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300">
            🟠 Safety Alert Active
          </p>
          <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
            Your alert is now available to the authorized Safety Responder.
          </h2>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-amber-100/85">
        {/* Only claim the position when we actually know one was disclosed.
            Saying a responder can see where she is, when no location was
            available or when we cannot verify it, would be the one claim here
            that is not true. */}
        A Safety Responder can now see that you feel unsafe and which journey you are on
        {result?.emergencyEvent?.locationShared === true && ', and where you last were'}
        {result?.emergencyEvent?.locationShared === false && '. No location was attached to this alert'}
        . Keep your phone with you and use <strong>I&rsquo;m safe</strong> when you are comfortable
        again.
      </p>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3">
          <dt className="text-[11px] uppercase tracking-wider text-slate-500">Alert reference</dt>
          <dd className="mt-1 break-all text-sm font-medium text-slate-900 dark:text-slate-100">
            {result?.emergencyEvent?.eventId || 'Recorded on your journey'}
          </dd>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3">
          <dt className="text-[11px] uppercase tracking-wider text-slate-500">Raised</dt>
          {/* Server-recorded time, not the device clock, so what is shown here
              always matches what a responder sees on the alert. */}
          <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
            {fmtTime(result?.emergencyEvent?.createdAt) || 'Just now'}
          </dd>
        </div>
      </dl>

      <p className="mt-4 flex items-start gap-2 rounded-xl border border-white/10 bg-black/25 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        <ShieldExclamationIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Detectra has no push, SMS or email notification, so nothing was sent to your phone or to
          anyone outside the response queue. If you are in immediate danger, use SOS — and call your
          local emergency number.
        </span>
      </p>

      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
        {result?.emergencyEvent?.eventId && (
          <button
            type="button"
            onClick={onViewEmergency}
            className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-amber-500/50 bg-amber-500/20 px-5 text-sm font-semibold text-amber-100 transition-colors hover:bg-amber-500/30"
          >
            View the alert
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex min-h-[52px] flex-1 items-center justify-center rounded-xl border border-slate-600 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800/60"
        >
          Back to my journey
        </button>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

export function DialogShell({ children, onCancel, labelledBy, tone, wide, ref }) {
  const toneRing = { emerald: 'border-emerald-500/40', amber: 'border-amber-500/45', red: 'border-red-500/50' }[tone];
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-900/50 dark:bg-slate-950/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onClick={(e) => e.stopPropagation()}
        className={`detectra-card my-auto w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'} rounded-t-2xl border-2 ${toneRing} p-5 sm:rounded-2xl sm:p-6`}
      >
        {children}
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close"
          className="absolute right-2 top-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-800 dark:hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
        >
          <XMarkIcon className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function Known({ label, value, icon, muted }) {
  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 shrink-0 text-slate-500">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[11px] uppercase tracking-wider text-slate-500">{label}</dt>
        <dd className={`text-xs font-medium ${muted ? 'text-amber-300/90' : 'text-slate-800 dark:text-slate-200'}`}>{value}</dd>
      </div>
    </div>
  );
}

function fmtTime(value) {
  if (!value) return 'Not set';
  return new Date(value).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Escape closes the dialog; Tab is kept inside it. */
export function useFocusTrap(ref, onClose) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab' || !ref.current) return;
      const focusable = ref.current.querySelectorAll(
        'button:not([disabled]), select, textarea, input, a[href]'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ref, onClose]);
}
