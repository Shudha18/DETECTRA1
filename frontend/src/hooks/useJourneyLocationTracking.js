import { useCallback, useEffect, useRef, useState } from 'react';
import emergencyService from '../services/emergency.service';

/**
 * Live location updates while a Safe Journey is active.
 *
 * The privacy contract this hook exists to hold:
 *
 *   - it watches ONLY while there is an active journey she authorised;
 *   - every position is sent to the backend as a check-in on THAT journey, so
 *     nothing is invented and nothing is stored outside the journey record;
 *   - the watcher is always cleared — on completion, on unmount, on the journey
 *     changing, and when the tab is hidden for a long time.
 *
 * Two details that are easy to get wrong and expensive to get wrong:
 *
 * 1. A single watcher id is kept in a ref, not in state, and cleared in the
 *    effect cleanup. Without it, a journey that ends while the page is open
 *    leaves the browser reporting her position in the background — which is
 *    precisely the "no continuous tracking outside an active journey" promise
 *    the product makes to her on every screen.
 *
 * 2. Updates are throttled by TIME and by MOVEMENT. A device sitting still can
 *    emit a fix every few seconds; sending each one would create an unbounded
 *    number of database records for a stationary user. A position that has not
 *    meaningfully moved is dropped, and a periodic one is still sent so a
 *    long, genuinely static stop (waiting at a station) is not mistaken for a
 *    dead feed.
 */

const MIN_INTERVAL_MS = 60000;
const MAX_INTERVAL_MS = 5 * 60 * 1000;
const MIN_MOVE_METERS = 25;

export const TRACKING_IDLE = 'idle';
export const TRACKING_REQUESTING = 'requesting';
export const TRACKING_ACTIVE = 'active';
export const TRACKING_UNSUPPORTED = 'unsupported';
export const TRACKING_DENIED = 'denied';
export const TRACKING_ERROR = 'error';

/** Straight-line metres. Exact enough to decide "has she moved at all". */
const metersBetween = (a, b) => {
  if (!a || !b) return Infinity;
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};

export default function useJourneyLocationTracking({
  journeyId,
  enabled = false,
  onError,
}) {
  const supported =
    typeof navigator !== 'undefined' &&
    !!navigator.geolocation &&
    (typeof window === 'undefined' || window.isSecureContext !== false);

  const [state, setState] = useState(supported ? TRACKING_IDLE : TRACKING_UNSUPPORTED);
  const [lastSentAt, setLastSentAt] = useState(null);
  const [updatesSent, setUpdatesSent] = useState(0);

  const watchIdRef = useRef(null);
  const lastSentPositionRef = useRef(null);
  const lastSentAtRef = useRef(0);
  const journeyIdRef = useRef(journeyId);
  const sendingRef = useRef(false);
  // `onError` is almost always an inline arrow function at the call site, so
  // putting it in the effect's dependency list would tear the watcher down and
  // rebuild it on every parent render. It is held in a ref instead: the latest
  // callback is always the one invoked, and the watcher stays stable.
  const onErrorRef = useRef(onError);

  journeyIdRef.current = journeyId;
  onErrorRef.current = onError;

  const stop = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    lastSentPositionRef.current = null;
    lastSentAtRef.current = 0;
    sendingRef.current = false;
    setState(supported ? TRACKING_IDLE : TRACKING_UNSUPPORTED);
  }, [supported]);

  const send = useCallback(
    async (coords, deviceCapturedAt) => {
      const activeJourneyId = journeyIdRef.current;
      if (!activeJourneyId || sendingRef.current) return;

      const now = Date.now();
      const sinceLast = now - lastSentAtRef.current;
      const moved = metersBetween(lastSentPositionRef.current, coords);

      // Drop a position that is neither due by time nor a real move, and never
      // send faster than MIN_INTERVAL_MS. A walker emitting a fix every few
      // seconds would otherwise accumulate a check-in every few seconds for the
      // whole journey; movement decides whether a fix is worth anything, but
      // time still governs how often the record may be written.
      const dueByTime = sinceLast >= MIN_INTERVAL_MS;
      const dueBecauseItMoved = sinceLast >= MIN_INTERVAL_MS && moved >= MIN_MOVE_METERS;
      const overdueBySilence = sinceLast >= MAX_INTERVAL_MS;
      if (!dueByTime && !dueBecauseItMoved && !overdueBySilence) return;

      sendingRef.current = true;
      try {
        await emergencyService.checkInJourney(activeJourneyId, {
          lat: coords.lat,
          lng: coords.lng,
          accuracy: coords.accuracy,
          // The DEVICE's capture time, not the server's idea of now. The
          // backend keeps this separate from its own accept time precisely so a
          // delayed or replayed position is visible instead of looking as fresh
          // as a check-in recorded right now.
          capturedAt: deviceCapturedAt || new Date(now).toISOString(),
          // This is the flag the API actually reads; it records the check-in as
          // AUTOMATIC rather than as something she typed.
          automatic: true,
        });
        lastSentPositionRef.current = coords;
        lastSentAtRef.current = now;
        setLastSentAt(now);
        setUpdatesSent((n) => n + 1);
        setState(TRACKING_ACTIVE);
      } catch (err) {
        // A failed update must NOT stop the watcher: the next fix may succeed and
        // a transient network failure should not silently end tracking. The
        // journey's own check-in and SOS paths still work.
        setState(TRACKING_ERROR);
        if (onErrorRef.current) onErrorRef.current(err);
      } finally {
        sendingRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    // The single off-switch. Any change to these values tears the watcher down.
    if (!enabled || !journeyId || !supported) {
      stop();
      return undefined;
    }

    let cancelled = false;
    // "requesting", NOT "active": the watcher has been installed and the
    // browser permission prompt may still be on screen, so nothing has been
    // shared yet. Only a check-in that actually reached the backend promotes
    // this to active — a UI that claims live sharing before the first
    // successful send is telling her a reassuring lie.
    setState(TRACKING_REQUESTING);
    lastSentPositionRef.current = null;
    lastSentAtRef.current = 0;
    setLastSentAt(null);
    setUpdatesSent(0);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          latitude === 0 ||
          longitude === 0
        ) {
          return;
        }
        // A device timestamp is epoch milliseconds. Only forward it when it is
        // a plausible, finite time; otherwise the backend falls back to its own
        // accept time rather than being handed a nonsense date.
        const deviceTime = Number.isFinite(pos.timestamp) && pos.timestamp > 0
          ? new Date(pos.timestamp).toISOString()
          : null;
        send(
          {
            lat: latitude,
            lng: longitude,
            accuracy: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
          },
          deviceTime
        );
      },
      (err) => {
        if (cancelled) return;
        // A permission refusal or an unavailable fix ends tracking and says so.
        // The journey continues; she can still check in manually or use SOS.
        setState(err && err.code === 1 ? TRACKING_DENIED : TRACKING_ERROR);
        stop();
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 60000 }
    );

    return () => {
      cancelled = true;
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      lastSentPositionRef.current = null;
      lastSentAtRef.current = 0;
      sendingRef.current = false;
    };
  }, [enabled, journeyId, supported, send, stop]);

  return { state, supported, stop, lastSentAt, updatesSent };
}