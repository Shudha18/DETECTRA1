import { useCallback, useEffect, useRef, useState } from 'react';
import useDeviceLocation from './useDeviceLocation';
import emergencyService from '../services/emergency.service';

/**
 * A real device fix PLUS the address Google resolves for that exact fix.
 *
 * The layering is deliberate. `useDeviceLocation` owns the browser GPS and
 * never invents a coordinate. This hook adds one thing on top: when (and only
 * when) a genuine, current fix exists, it asks the SERVER to turn those exact
 * coordinates into an address. It never geocodes a location it did not just
 * receive from the device, and it never falls back to an IP, a default, or a
 * previous position.
 *
 * Address states:
 *   IDLE          no fix yet
 *   RESOLVING     a fix exists; the lookup is in flight
 *   RESOLVED      an address came back (components may still be partially empty)
 *   NONE          the fix is real but Google has no address for that point
 *   UNCONFIGURED  no Google key on the server; the address simply cannot be looked up
 *   FAILED        the lookup errored; her coordinates are preserved regardless
 *
 * In every non-RESOLVED case the GPS position is still returned untouched, so
 * the journey can still start from where she really is.
 */

export const ADDRESS_IDLE = 'idle';
export const ADDRESS_RESOLVING = 'resolving';
export const ADDRESS_RESOLVED = 'resolved';
export const ADDRESS_NONE = 'none';
export const ADDRESS_UNCONFIGURED = 'unconfigured';
export const ADDRESS_FAILED = 'failed';

/**
 * Build the one-line display label as "City, State PIN" (for example
 * "Bhogpur, Punjab 144201"), using only the components the provider actually
 * returned. The city falls back through the settlement levels a provider may
 * use (locality -> sublocality -> neighbourhood -> district). A missing PIN or
 * state is simply omitted — never invented. Only when no structured component
 * exists at all does it fall back to the provider's own formatted string.
 */
export function formatResolvedAddress({ formattedAddress, components } = {}) {
  const c = components || {};
  const city = c.locality || c.sublocality || c.neighborhood || c.district || null;
  const region = [c.state, c.postalCode].filter(Boolean).join(' ');
  const line = [city, region].filter(Boolean).join(', ');
  if (line) return line;
  return formattedAddress || null;
}

export default function useResolvedLocation({ resolveFn } = {}) {
  const device = useDeviceLocation();

  const [addressState, setAddressState] = useState(ADDRESS_IDLE);
  const [address, setAddress] = useState(null);
  const [components, setComponents] = useState(null);
  const [addressError, setAddressError] = useState(null);

  // Monotonic id so a slow response for an old fix can never overwrite the
  // address of a newer one (or of a fix that has since been reset).
  const requestRef = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const resolve = useCallback(
    async (position) => {
      if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) {
        setAddressState(ADDRESS_IDLE);
        setAddress(null);
        setComponents(null);
        setAddressError(null);
        return null;
      }

      const requestId = requestRef.current + 1;
      requestRef.current = requestId;
      setAddressState(ADDRESS_RESOLVING);
      setAddressError(null);

      const call = resolveFn || emergencyService.reverseGeocode;

      // The hook talks to a service that resolves an axios response; the
      // injected test double may return a plain object. Normalize both.
      let payload;
      try {
        const raw = await call(position.lat, position.lng);
        payload = raw && raw.data && raw.data.data ? raw.data.data : raw && raw.data ? raw.data : raw;
      } catch (err) {
        if (!mounted.current || requestRef.current !== requestId) return null;
        setAddressState(ADDRESS_FAILED);
        setAddressError('Your location was found, but the address lookup failed.');
        return null;
      }

      if (!mounted.current || requestRef.current !== requestId) return null;

      if (!payload || payload.configured === false) {
        setAddressState(ADDRESS_UNCONFIGURED);
        setAddress(null);
        setComponents(null);
        setAddressError(
          (payload && payload.reason) ||
            'Address lookup is not available on this deployment. You can retry or enter your location manually.'
        );
        return null;
      }

      if (payload.resolved === false) {
        setAddressState(ADDRESS_NONE);
        setAddress(null);
        setComponents(null);
        setAddressError('No address is available for this location.');
        return null;
      }

      if (!payload.ok) {
        setAddressState(ADDRESS_FAILED);
        setAddressError(payload.reason || 'Your location was found, but the address lookup failed.');
        return null;
      }

      const display = formatResolvedAddress(payload);
      setAddress(display);
      setComponents(payload.components || null);
      setAddressState(display ? ADDRESS_RESOLVED : ADDRESS_NONE);
      setAddressError(display ? null : 'No address is available for this location.');
      return display;
    },
    [resolveFn]
  );

  // Resolve automatically whenever the device produces a NEW live fix. Keyed on
  // the coordinate numbers (not the object) so an unrelated re-render cannot
  // trigger a duplicate lookup, while a genuine re-take (even to the same
  // point) is still resolved because `useDeviceLocation` hands back a fresh
  // object on every successful request via the `position` dependency below.
  const position = device.position;
  useEffect(() => {
    if (device.isLive && position) {
      resolve(position);
    } else if (!position) {
      setAddressState(ADDRESS_IDLE);
      setAddress(null);
      setComponents(null);
      setAddressError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position, device.isLive]);

  return {
    ...device,
    addressState,
    address,
    components,
    addressError,
    hasAddress: addressState === ADDRESS_RESOLVED && Boolean(address),
    resolveAddress: () => resolve(device.position),
  };
}
