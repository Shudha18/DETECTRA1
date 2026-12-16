import React, { useEffect, useMemo, useState } from 'react';
import {
  MapPinIcon,
  ArrowPathIcon,
  CheckIcon,
  ClockIcon,
  TruckIcon,
  PencilSquareIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PaperAirplaneIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';
import { LOCATION_LIVE, LOCATION_REQUESTING } from '../../hooks/useDeviceLocation';
import useResolvedLocation, {
  ADDRESS_RESOLVING,
  ADDRESS_RESOLVED,
  ADDRESS_NONE,
  ADDRESS_UNCONFIGURED,
  ADDRESS_FAILED,
} from '../../hooks/useResolvedLocation';

/**
 * Safe Journey creation, as a short sequence of ordinary questions.
 *
 * The server still owns the whole journey lifecycle; this component only
 * collects what a traveler would otherwise be asked, one screen at a time:
 *
 *   1. Where are you starting?   -> live device position
 *   2. Where are you going?      -> live device position, or a place she types
 *   3. How are you travelling?   -> vehicle, number, how long, route notes
 *   4. Review and start          -> nothing is sent until she confirms
 *
 * Splitting it up matters for two reasons. A woman who does not want to be
 * tracked can stop before the confirm step without ever pressing "start", and
 * a slow phone-GPS lock cannot strand her on one long form.
 */

const inputClass =
  'detectra-input mt-1.5 w-full rounded-xl px-4 py-3 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-600';

const DURATIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120];

/**
 * One decision per screen.
 *
 * The previous four-step wizard put the vehicle, the duration, the check-in
 * interval and the route notes on a single "Travel details" screen, and put
 * review and the start button on the same screen. On a phone that is a scroll
 * of small controls before any feedback, and a start button sitting next to the
 * things being started — the worst possible place for a control whose effect is
 * not reversible with one tap.
 *
 * The six steps are the six questions, in the order they depend on each other:
 * where you are (required for anything to mean anything), where you are going,
 * how you are travelling (which changes the plausible durations), when you
 * expect to arrive, a read-back, and finally the start itself on its own
 * screen where the only thing to do is confirm.
 */
const STEPS = [
  { key: 'start', title: 'Where are you right now?', short: 'Now' },
  { key: 'destination', title: 'Where are you going?', short: 'To' },
  { key: 'vehicle', title: 'How are you travelling?', short: 'Vehicle' },
  { key: 'time', title: 'When do you expect to arrive?', short: 'Time' },
  { key: 'review', title: 'Check the details', short: 'Review' },
  { key: 'startJourney', title: 'Start your journey', short: 'Start' },
];

// Duration options that suit the selected vehicle, so she is not asked to
// declare a 3-hour walk in a car.
const durationForVehicle = (vehicleType) => {
  if (vehicleType === 'WALK' || vehicleType === 'BICYCLE') {
    return DURATIONS.filter((d) => d <= 60);
  }
  if (vehicleType === 'BUS' || vehicleType === 'METRO_RAIL') {
    return DURATIONS.filter((d) => d >= 15);
  }
  return DURATIONS;
};

function vehicleLabel(options, value) {
  const found = options.find((o) => o.value === value);
  return found ? found.label : 'Something else';
}

function accuracyLabel(accuracy) {
  if (!Number.isFinite(accuracy)) return '';
  if (accuracy < 20) return 'Very accurate';
  if (accuracy < 75) return 'Accurate';
  if (accuracy < 200) return 'Roughly right';
  return 'Low accuracy';
}

/**
 * Above this radius the "fix" is almost certainly a network or cell-tower
 * estimate rather than GPS — on a laptop with no GPS, or on Wi-Fi, browsers
 * happily return the ISP's city centroid and call it a location. That is a real
 * reading, so it is not discarded, but a journey that claims to be monitored
 * from a point kilometres away is a lie, so it is flagged instead of presented
 * as "Live Location" without qualification.
 */
const COARSE_ACCURACY_M = 1000;

export default function JourneyStartWizard({ options, onStart, busy, startError }) {
  const [step, setStep] = useState(0);
  // Real device fix + the address Google resolves for that exact fix. The
  // coordinates are never invented; the address is never fabricated.
  const start = useResolvedLocation();
  const destinationLoc = useResolvedLocation();

  const [form, setForm] = useState({
    destination: '',
    destinationMode: 'MANUAL_LOCATION',
    vehicleType: 'CAB_PRIVATE',
    vehicleNumber: '',
    estimatedDurationMin: 30,
    routeDetails: '',
    checkInIntervalMinutes: 15,
  });

  // Vehicle choices and the number rule come from the server, so this screen
  // can never offer a vehicle the API would reject.
  const vehicles = useMemo(
    () => (options?.vehicleTypes?.length ? options.vehicleTypes : [{ value: 'CAB_PRIVATE', label: 'Private cab', vehicleNumberApplicable: true }]),
    [options]
  );

  useEffect(() => {
    // Default the vehicle to something sensible for the first screen.
    if (vehicles.length && !vehicles.some((v) => v.value === form.vehicleType)) {
      setForm((f) => ({ ...f, vehicleType: vehicles[0].value }));
    }
  }, [vehicles, form.vehicleType]);

  const activeVehicle = vehicles.find((v) => v.value === form.vehicleType);
  const numberApplies = !!activeVehicle?.vehicleNumberApplicable;
  const durations = durationForVehicle(form.vehicleType);
  const destinationProviderReady = !!options?.destinationSearch?.configured;

  useEffect(() => {
    if (!durations.includes(form.estimatedDurationMin)) {
      setForm((f) => ({ ...f, estimatedDurationMin: durations[Math.min(3, durations.length - 1)] }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.vehicleType, durations.join(',')]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setMode = (mode) => setForm((f) => ({ ...f, destinationMode: mode }));

  /* ------------------------------ step 1 ------------------------------- */
  const stepValid = step === 0 ? start.isLive : step === 1 ? isDestinationValid(form) : true;

  const goNext = async () => {
    if (step === 0) {
      // Re-take the fix if it is not already confirmed live, so the journey
      // always starts from where she is now.
      if (!start.isLive) {
        const fixed = await start.request();
        // The old code advanced whatever happened. If the fix failed, she was
        // moved to the destination step with no starting point, and the journey
        // would then be submitted with source: null — a monitored journey
        // pretending to know where it began. Stay here until it is real.
        if (!fixed) return;
      }
      setStep(1);
      return;
    }
    if (step === 1 && form.destinationMode === 'LIVE_LOCATION' && !destinationLoc.isLive) {
      await destinationLoc.request();
      return;
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const submit = (e) => {
    e.preventDefault();
    if (step !== STEPS.length - 1) {
      goNext();
      return;
    }
    onStart({
      // The exact device fix, plus the address Google resolved for it when one
      // was available. Never a substituted or default location.
      source: start.position
        ? { ...start.position, ...(start.address ? { address: start.address } : {}) }
        : undefined,
      destination: form.destination.trim() || undefined,
      destinationLocation:
        form.destinationMode === 'LIVE_LOCATION'
          ? {
              lat: destinationLoc.position.lat,
              lng: destinationLoc.position.lng,
              accuracy: destinationLoc.position.accuracy,
              mode: 'LIVE_LOCATION',
              ...(destinationLoc.address ? { address: destinationLoc.address } : {}),
            }
          : form.destination.trim()
            ? { address: form.destination.trim(), mode: 'MANUAL_LOCATION' }
            : undefined,
      vehicleType: form.vehicleType,
      vehicleNumber: numberApplies && form.vehicleNumber.trim() ? form.vehicleNumber.trim() : undefined,
      routeDetails: form.routeDetails.trim() || undefined,
      estimatedDurationMin: Number(form.estimatedDurationMin),
      checkInIntervalMinutes: Number(form.checkInIntervalMinutes),
    });
  };

  /* ------------------------------ render ------------------------------- */
  return (
    <form onSubmit={submit} className="detectra-glass-card rounded-2xl p-5 sm:p-7">
      {/* step indicator */}
      <ol className="mb-6 flex items-center gap-1.5" aria-label="Journey steps">
        {STEPS.map((s, i) => {
          const done = i < step;
          const current = i === step;
          return (
            <li key={s.key} className="flex flex-1 items-center gap-1.5">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span
                  className={`h-1.5 rounded-full transition-colors ${done || current ? 'bg-cyan-400' : 'bg-white/10'}`}
                  aria-hidden="true"
                />
                <span
                  className={`truncate text-[11px] font-semibold uppercase tracking-wider ${
                    current ? 'text-cyan-300' : done ? 'text-slate-600 dark:text-slate-400' : 'text-slate-600'
                  }`}
                >
                  <span className="sr-only">
                    Step {i + 1} of {STEPS.length}: {done ? 'completed' : current ? 'current' : 'not started'} —{' '}
                  </span>
                  {s.short}
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      <h2 className="text-lg font-bold text-slate-900 dark:text-white">{STEPS[step].title}</h2>

      {/* -------------------------- step 1: start ------------------------ */}
      {step === 0 && (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            A Safe Journey starts from where you are right now. We use your phone&rsquo;s location, not
            anything you type, so the check-in window means something.
          </p>

          <LocationCapture
            label="Your starting point"
            loc={start}
            emptyText="We have not confirmed your location yet."
          />

          <button
            type="button"
            onClick={start.request}
            disabled={start.state === LOCATION_REQUESTING}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-5 text-sm font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <ArrowPathIcon className={`h-4 w-4 ${start.state === LOCATION_REQUESTING ? 'animate-spin' : ''}`} aria-hidden="true" />
            {start.isLive ? 'Try again' : '\ud83d\udccd Use My Current Location'}
          </button>

          {start.isLive && (
            <p className="text-xs leading-relaxed text-slate-500">
              Check that this is where you are, then choose Continue to use this location.
              {start.addressState === ADDRESS_UNCONFIGURED || start.addressState === ADDRESS_FAILED
                ? ' You can still continue \u2014 the journey records your real coordinates.'
                : ''}
            </p>
          )}
        </div>
      )}

      {/* ---------------------- step 2: destination ---------------------- */}
      {step === 1 && (
        <div className="mt-4 space-y-5">
          <fieldset>
            <legend className="text-sm font-medium text-slate-800 dark:text-slate-200">How do you want to set your destination?</legend>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <ModeCard
                active={form.destinationMode === 'LIVE_LOCATION'}
                onClick={() => setMode('LIVE_LOCATION')}
                title="Use this place"
                hint="For where you are going right now"
                icon={MapPinIcon}
              />
              <ModeCard
                active={form.destinationMode === 'MANUAL_LOCATION'}
                onClick={() => setMode('MANUAL_LOCATION')}
                title="Type a place"
                hint="For somewhere you are not yet at"
                icon={PencilSquareIcon}
              />
            </div>
          </fieldset>

          {form.destinationMode === 'LIVE_LOCATION' ? (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Useful if you are leaving right now. We record the position of your device as your
                destination.
              </p>
              <LocationCapture
                label="Your destination"
                loc={destinationLoc}
                emptyText="Destination not captured yet."
              />
              <button
                type="button"
                onClick={destinationLoc.request}
                disabled={destinationLoc.state === LOCATION_REQUESTING}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-5 text-sm font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
              >
                <ArrowPathIcon
                  className={`h-4 w-4 ${destinationLoc.state === LOCATION_REQUESTING ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {destinationLoc.isLive ? 'Check again' : 'Capture this place'}
              </button>
            </div>
          ) : (
            <div>
              <label htmlFor="jw-dest" className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Where are you going?
              </label>
              <input
                id="jw-dest"
                type="text"
                value={form.destination}
                onChange={set('destination')}
                maxLength={300}
                placeholder="For example: Andheri station, then home"
                autoComplete="off"
                className={inputClass}
              />

              {!destinationProviderReady && (
                <p className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/20 px-3.5 py-3 text-xs leading-relaxed text-amber-200/90">
                  <InformationCircleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Place autocomplete and tap-to-select are not switched on for this system, so
                    please write the destination in your own words. We will store exactly what you type.
                  </span>
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ------------------------- step 3: vehicle ---------------------- */}
      {step === 2 && (
        <div className="mt-4 space-y-5">
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            This decides what we ask you next. A walk is not asked to declare a three-hour trip,
            and a vehicle number is only ever offered for a vehicle somebody else could look for.
          </p>
          <div>
            <label htmlFor="jw-vehicle" className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200">
              <TruckIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
              How are you travelling?
            </label>
            <select id="jw-vehicle" value={form.vehicleType} onChange={set('vehicleType')} className={`${inputClass} appearance-none`}>
              {vehicles.map((v) => (
                <option key={v.value} value={v.value} className="bg-slate-50 dark:bg-slate-900">
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          {numberApplies && (
            <div>
              <label htmlFor="jw-vehnum" className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Vehicle number <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <input
                id="jw-vehnum"
                type="text"
                value={form.vehicleNumber}
                onChange={set('vehicleNumber')}
                maxLength={20}
                placeholder="e.g. MH12 AB 1234"
                autoComplete="off"
                className={`${inputClass} uppercase`}
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Helps your contacts identify the vehicle. Leave it blank if you would rather not share it.
              </p>
            </div>
          )}

        </div>
      )}

      {/* --------------------------- step 4: time ------------------------ */}
      {step === 3 && (
        <div className="mt-4 space-y-5">
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Your expected arrival is worked out from the moment you actually start, not from the
            time you filled this in.
          </p>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="jw-duration" className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200">
                <ClockIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
                How long will it take?
              </label>
              <select
                id="jw-duration"
                value={form.estimatedDurationMin}
                onChange={set('estimatedDurationMin')}
                className={`${inputClass} appearance-none`}
              >
                {durations.map((d) => (
                  <option key={d} value={d} className="bg-slate-50 dark:bg-slate-900">
                    {d < 60 ? `${d} minutes` : d === 60 ? 'About 1 hour' : `${d / 60} hours`}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-slate-500">
                Your expected arrival is worked out from the time you actually start.
              </p>
            </div>

            <div>
              <label htmlFor="jw-interval" className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Check in every
              </label>
              <select
                id="jw-interval"
                value={form.checkInIntervalMinutes}
                onChange={set('checkInIntervalMinutes')}
                className={`${inputClass} appearance-none`}
              >
                {[5, 10, 15, 20, 30, 45, 60].map((m) => (
                  <option key={m} value={m} className="bg-slate-50 dark:bg-slate-900">
                    {m} minutes
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-slate-500">
                If a check-in is missed, your emergency contact may be alerted.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="jw-route" className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Route or road details <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <textarea
              id="jw-route"
              value={form.routeDetails}
              onChange={set('routeDetails')}
              maxLength={300}
              rows={2}
              placeholder="e.g. Main highway, then the market road"
              className={`${inputClass} resize-y`}
            />
            <p className="mt-1.5 text-xs text-slate-500">
              These are your own words. We do not calculate driving directions, so nothing here is
              generated or guessed.
            </p>
          </div>
        </div>
      )}

      {/* ------------------------- step 5: review ------------------------ */}
      {step === 4 && (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Nothing has been started yet. Check the details below, then move to the last step when
            you are ready to leave.
          </p>

          <dl className="divide-y divide-white/5 rounded-xl border border-white/5 bg-black/20">
            <ReviewRow
              label="Starting from"
              value={
                start.address
                  ? `${start.address} \u00b7 live (\u00b1${start.position?.accuracy} m)`
                  : `Live location (${accuracyLabel(start.position?.accuracy)}${start.position?.accuracy != null ? `, \u00b1${start.position.accuracy} m` : ''})`
              }
              note={start.address ? 'Resolved from your device location' : null}
            />
            <ReviewRow
              label="Going to"
              value={
                form.destinationMode === 'LIVE_LOCATION'
                  ? 'Live location of this place'
                  : form.destination.trim() || 'Not set'
              }
              muted={form.destinationMode === 'MANUAL_LOCATION' && !form.destination.trim()}
              note={form.destinationMode === 'MANUAL_LOCATION' ? 'Written by you' : null}
            />
            <ReviewRow label="Travelling by" value={vehicleLabel(vehicles, form.vehicleType)} />
            {numberApplies && form.vehicleNumber.trim() && <ReviewRow label="Vehicle number" value={form.vehicleNumber.trim().toUpperCase()} />}
            <ReviewRow
              label="Expected time"
              value={
                form.estimatedDurationMin < 60
                  ? `About ${form.estimatedDurationMin} minutes`
                  : `About ${form.estimatedDurationMin / 60} hours`
              }
            />
            <ReviewRow
              label="Check in every"
              value={`${form.checkInIntervalMinutes} minutes`}
            />
            {form.routeDetails.trim() && (
              <ReviewRow label="Route notes" value={form.routeDetails.trim()} note="Written by you" />
            )}
          </dl>

          <p className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs leading-relaxed text-amber-200/90">
            Starting a journey records your location and shares it with the safety team for
            monitoring. You are not being tracked anywhere else.
          </p>
        </div>
      )}

      {/* ---------------------- step 6: start journey -------------------- */}
      {step === 5 && (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            One last look, then start. Once it starts you can check in as you go, and you can close
            it the moment you arrive.
          </p>

          {/* The three things she most needs to see, big, on the last screen. */}
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/[0.07] p-4">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {start.address || 'Live location'}
              </span>
              <ChevronRightIcon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="sr-only">to</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {form.destinationMode === 'LIVE_LOCATION' ? 'This place' : form.destination.trim() || 'Not set'}
              </span>
            </p>
            <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">
              {vehicleLabel(vehicles, form.vehicleType)}
              {numberApplies && form.vehicleNumber.trim() ? ` · ${form.vehicleNumber.trim().toUpperCase()}` : ''}
              {' · '}
              {form.estimatedDurationMin < 60
                ? `about ${form.estimatedDurationMin} minutes`
                : `about ${form.estimatedDurationMin / 60} hours`}
            </p>
          </div>

          <p className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs leading-relaxed text-amber-200/90">
            Starting a journey records your location and shares it with the safety team for
            monitoring. You are not being tracked anywhere else, and nothing here contacts the
            police automatically.
          </p>
        </div>
      )}

      {startError && (
        <p role="alert" className="mt-5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
          {startError}
        </p>
      )}

      {/* ------------------------- navigation ---------------------------- */}
      <div className="mt-7 flex flex-col-reverse gap-2.5 sm:flex-row">
        {step > 0 && (
          <button
            type="button"
            onClick={() => setStep((s) => s - 1)}
            disabled={busy}
            className="inline-flex min-h-[56px] items-center justify-center gap-1.5 rounded-xl border border-slate-600 px-5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:bg-slate-800/50 disabled:opacity-50 sm:w-auto"
          >
            <ChevronLeftIcon className="h-4 w-4" aria-hidden="true" />
            Back
          </button>
        )}

        {step === 4 ? (
          /* On the review step the primary control still only advances, so the
             journey cannot be started from a screen full of information.

             This branch is checked BEFORE the generic "Continue" below on
             purpose. The review step is index 4 and the last step is index 5,
             so `step < STEPS.length - 1` is ALSO true at 4 — putting it first
             made this label unreachable and the review screen quietly advanced
             with a button labelled just "Continue". */
          <button
            type="submit"
            disabled={busy}
            className="detectra-btn-primary inline-flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-xl px-6 text-base font-bold text-white disabled:opacity-50"
          >
            Looks right, continue
            <ChevronRightIcon className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : step < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={goNext}
            disabled={(step === 0 && start.state === LOCATION_REQUESTING) || (step === 1 && form.destinationMode === 'LIVE_LOCATION' && destinationLoc.state === LOCATION_REQUESTING)}
            className="detectra-btn-primary inline-flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-xl px-6 text-base font-bold text-white disabled:opacity-50"
          >
            Continue
            <ChevronRightIcon className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={busy}
            className="detectra-btn-primary inline-flex min-h-[64px] flex-1 items-center justify-center gap-2 rounded-xl px-6 text-lg font-bold text-white disabled:opacity-50"
          >
            <PaperAirplaneIcon className="h-6 w-6" aria-hidden="true" />
            {busy ? 'Starting your journey…' : 'Start Safe Journey'}
          </button>
        )}
      </div>

      {step < STEPS.length - 1 && !stepValid && (
        <p className="mt-3 text-center text-xs text-slate-500">
          {step === 0
            ? 'Confirm your location to continue.'
            : step === 1
              ? 'Add a destination to continue.'
              : ''}
        </p>
      )}
    </form>
  );
}

/* -------------------------------------------------------------------------- */

function isDestinationValid(form) {
  return form.destinationMode === 'LIVE_LOCATION' ? true : form.destination.trim().length > 0;
}

function ReviewRow({ label, value, muted, note }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
      <dt className="text-xs uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className={`text-right text-sm font-medium ${muted ? 'text-slate-500' : 'text-slate-900 dark:text-slate-100'}`}>
        {value}
        {note && <span className="ml-1.5 text-[11px] font-normal text-slate-500">({note})</span>}
      </dd>
    </div>
  );
}

function ModeCard({ active, onClick, title, hint, icon: Icon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-h-[76px] items-start gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors ${
        active
          ? 'border-cyan-400/60 bg-cyan-500/10'
          : 'border-white/10 bg-black/20 hover:border-white/20'
      }`}
    >
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-500'}`} aria-hidden="true" />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
          {title}
          {active && <CheckIcon className="h-4 w-4 text-cyan-300" aria-hidden="true" />}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-slate-600 dark:text-slate-400">{hint}</span>
      </span>
    </button>
  );
}

/**
 * Shows a position ONLY when there is a real one. The label always says where
 * the number came from, so a stale or typed value can never read as "Live".
 *
 * Once a real fix exists, the address Google resolved for those exact
 * coordinates is shown beneath it, component by component. A component Google
 * did not return is omitted; nothing is filled in from a guess.
 */
function LocationCapture({ label, loc, emptyText }) {
  const live = loc.state === LOCATION_LIVE && loc.position;
  const coarse = live && loc.position.accuracy > COARSE_ACCURACY_M;
  const addressFailed =
    live && [ADDRESS_NONE, ADDRESS_UNCONFIGURED, ADDRESS_FAILED].includes(loc.addressState);

  return (
    <div
      className={`rounded-xl border px-4 py-3.5 ${
        live ? 'border-emerald-500/30 bg-emerald-500/[0.07]' : 'border-white/10 bg-black/20'
      }`}
    >
      <div className="flex items-center gap-2">
        {live ? (
          <CheckIcon className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
        ) : (
          <MapPinIcon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        )}
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">{label}</p>
        <span className="sr-only" role="status">
          {live ? 'Live location confirmed' : 'No live location yet'}
        </span>
      </div>

      <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
        {live
          ? loc.addressState === ADDRESS_RESOLVED && loc.address
            ? loc.address
            : 'Live Location'
          : loc.state === LOCATION_REQUESTING
            ? 'Finding your location\u2026'
            : emptyText}
      </p>

      {live && (
        <p className="mt-1 text-xs text-emerald-200/80">
          Live location confirmed &middot; Accurate to about {loc.position.accuracy} m
        </p>
      )}

      {live && (
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
          Coordinates: {loc.position.lat.toFixed(5)}, {loc.position.lng.toFixed(5)}
        </p>
      )}

      {/* The address the provider resolved for these coordinates. */}
      {live && loc.addressState === ADDRESS_RESOLVING && (
        <p role="status" className="mt-2.5 text-xs text-slate-700 dark:text-slate-300">
          Looking up the address for this location&hellip;
        </p>
      )}

      {live && loc.addressState === ADDRESS_RESOLVED && loc.address && (
        <LocationDetails components={loc.components} accuracy={loc.position.accuracy} />
      )}

      {addressFailed && (
        <div className="mt-2.5 rounded-lg border border-amber-500/25 bg-amber-950/20 px-3 py-2.5">
          <p className="text-xs leading-relaxed text-amber-100/90">{loc.addressError}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-amber-100/60">
            Your coordinates are still recorded exactly and shown above.
          </p>
          <button
            type="button"
            onClick={loc.resolveAddress}
            disabled={loc.addressState === ADDRESS_RESOLVING}
            className="mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
          >
            <ArrowPathIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Retry address lookup
          </button>
        </div>
      )}

      {coarse && (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-amber-200/90">
          <ExclamationTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            This fix is only accurate to within {Math.round(loc.position.accuracy / 100) / 10} km, which
            usually means your device estimated it from the network instead of GPS. Move somewhere
            with a clearer signal, or turn on location services, and check again before starting.
          </span>
        </p>
      )}

      {loc.error && (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-amber-200/90">
          <ExclamationTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {loc.error}
        </p>
      )}
    </div>
  );
}

/**
 * The individual address components the provider actually returned, shown
 * beneath the resolved label. A field that is unavailable is omitted entirely
 * rather than being shown as a placeholder, because the whole point of this
 * change is that a missing component must not be presented as if it were known.
 */
function LocationDetails({ components, accuracy }) {
  const c = components || {};
  const rows = [
    ['Street', [c.streetNumber, c.route].filter(Boolean).join(' ') || null],
    ['Area', c.neighborhood || c.sublocality || null],
    ['City/Town', c.locality || null],
    ['District', c.district || null],
    ['State', c.state || null],
    ['PIN Code', c.postalCode || null],
    ['Country', c.country || null],
  ].filter(([, value]) => Boolean(value));

  return (
    <div className="mt-2.5 rounded-lg border border-emerald-500/20 bg-black/20 px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/80">
        Location details
      </p>
      {rows.length > 0 && (
        <dl className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-2">
              <dt className="text-[11px] uppercase tracking-wider text-slate-500">{label}</dt>
              <dd className="min-w-0 truncate text-right text-xs text-slate-700 dark:text-slate-300">{value}</dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-[11px] uppercase tracking-wider text-slate-500">GPS accuracy</dt>
            <dd className="min-w-0 truncate text-right text-xs text-slate-700 dark:text-slate-300">
              {Number.isFinite(accuracy) ? `\u00b1${accuracy} m` : 'Not available'}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
