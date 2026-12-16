import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Honest browser Geolocation for Safe Journey.
 *
 * The rule this hook exists to enforce: a coordinate is only ever described as
 * a LIVE position if a real, current device fix produced it. Every failure
 * mode ends in an explicit state instead of a fallback coordinate, because a
 * Safe Journey that starts from a made-up point is worse than one that refuses
 * to start.
 *
 * Nothing is polled in the background. A fix is taken on demand, so the woman
 * is not tracked before she starts or after she finishes.
 */

export const LOCATION_UNSUPPORTED = 'unsupported';
export const LOCATION_INSECURE = 'insecure';
export const LOCATION_IDLE = 'idle';
export const LOCATION_REQUESTING = 'requesting';
export const LOCATION_LIVE = 'live';
export const LOCATION_DENIED = 'denied';
export const LOCATION_UNAVAILABLE = 'unavailable';
export const LOCATION_INVALID = 'invalid';

// The server refuses a "live" start whose capturedAt is older than this, so
// the client never reports a position it knows is stale.
export const MAX_POSITION_AGE_MS = 10 * 60 * 1000;

const COPY = {
  [LOCATION_UNSUPPORTED]:
    'This browser cannot report your location, so a monitored journey cannot be started here. You can still use SOS.',
  [LOCATION_INSECURE]:
    'This page is not on a secure connection, so the browser blocks location entirely. Open DETECTRA over https (or on localhost) and try again — this is a browser security rule, not a fault with your phone.',
  [LOCATION_DENIED]:
    'Location access is required to start a monitored journey. Please allow location for this site in your browser settings, then try again.',
  [LOCATION_UNAVAILABLE]:
    'We could not get your current location. Please check that location services are switched on and try again.',
  [LOCATION_INVALID]:
    'Your device reported a position we cannot trust, so we did not use it. Please try again outside, or open the browser location settings and retry.',
};

/**
 * @returns state, error (null when the last attempt succeeded), request(), reset()
 */
export default function useDeviceLocation() {
  // An insecure origin (a LAN address over plain http, which is how this gets
  // opened on a phone) has no navigator.geolocation AT ALL. Saying "your
  // browser cannot report your location" sends her off to change browser
  // settings that were never the problem, so name the real cause.
  const insecure =
    typeof window !== 'undefined' && window.isSecureContext === false;
  const supported =
    typeof navigator !== 'undefined' && !!navigator.geolocation && !insecure;
  const unavailable = insecure ? LOCATION_INSECURE : LOCATION_UNSUPPORTED;

  const [state, setState] = useState(
    insecure ? LOCATION_INSECURE : supported ? LOCATION_IDLE : LOCATION_UNSUPPORTED
  );
  const [position, setPosition] = useState(null);
  const [error, setError] = useState(
    insecure ? COPY[LOCATION_INSECURE] : supported ? null : COPY[LOCATION_UNSUPPORTED]
  );
  const mounted = useRef(true);

  // Re-arm on every mount, not just the first one. React 18 StrictMode mounts,
  // unmounts and remounts in development, and a cleanup-only effect leaves this
  // ref stuck at false forever afterwards. Every later fix was then thrown away
  // by the `!mounted.current` guard below, so the button looked like it did
  // nothing and the panel sat on "Finding your location..." for good.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const request = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState(unavailable);
      setError(COPY[unavailable]);
      setPosition(null);
      return Promise.resolve(null);
    }

    setState(LOCATION_REQUESTING);
    setError(null);

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!mounted.current) return resolve(null);

          const { latitude, longitude, accuracy } = pos.coords;
          const capturedAt = pos.timestamp;
          const age = Date.now() - capturedAt;

          // Reject anything the device reports that is not a usable current
          // fix. Range checks catch NaN / null-island, and the age check stops
          // a cached position being passed off as live.
          const latOk = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && latitude !== 0;
          const lngOk = Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 && longitude !== 0;
          const accOk = Number.isFinite(accuracy) && accuracy >= 0;
          const timeOk = Number.isFinite(capturedAt) && age >= 0 && age <= MAX_POSITION_AGE_MS;

          if (!latOk || !lngOk || !accOk || !timeOk) {
            setState(LOCATION_INVALID);
            setError(COPY[LOCATION_INVALID]);
            setPosition(null);
            return resolve(null);
          }

          const next = {
            lat: latitude,
            lng: longitude,
            accuracy: Math.round(accuracy),
            // Sent to the server so it can verify the fix really was live.
            capturedAt: new Date(capturedAt).toISOString(),
          };
          setPosition(next);
          setState(LOCATION_LIVE);
          setError(null);
          return resolve(next);
        },
        (err) => {
          if (!mounted.current) return resolve(null);
          // A refusal is the common case and deserves a specific, actionable
          // message rather than a generic failure.
          const denied = err && (err.code === 1 || err.code === 2);
          const next = denied ? LOCATION_DENIED : LOCATION_UNAVAILABLE;
          setState(next);
          setError(COPY[next]);
          setPosition(null);
          return resolve(null);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );
    });
  }, [unavailable]);

  const reset = useCallback(() => {
    setState(insecure ? LOCATION_INSECURE : supported ? LOCATION_IDLE : LOCATION_UNSUPPORTED);
    setPosition(null);
    setError(insecure ? COPY[LOCATION_INSECURE] : supported ? null : COPY[LOCATION_UNSUPPORTED]);
  }, [supported, insecure]);

  return { state, position, error, request, reset, isLive: state === LOCATION_LIVE && !!position };
}
