/**
 * Server-side address lookup (OpenStreetMap Nominatim) — zero cost, no API key.
 *
 * Why this lives on the server rather than in the browser:
 *
 *   - Nominatim's usage policy requires an identifiable application, a single
 *     point of contact and a request rate of no more than one per second. Those
 *     are only enforceable when ONE process makes the requests, so the browser
 *     never calls Nominatim directly.
 *   - The coordinates being resolved are the user's own device fix. Keeping the
 *     lookup behind the authenticated backend means no third party sees them
 *     from the browser and no key handling is needed at all.
 *
 * Policy compliance (https://operations.osmfoundation.org/policies/nominatim/):
 *
 *   - Every request carries a descriptive `User-Agent` that names this
 *     application (override with NOMINATIM_USER_AGENT to add a real contact).
 *   - Requests are serialized and spaced by at least one second across the whole
 *     process (NOMINATIM_MIN_INTERVAL_MS, default 1100).
 *   - Successful and "no address" answers are cached by rounded coordinate so a
 *     repeated lookup never re-hits the public service
 *     (NOMINATIM_CACHE_TTL_MS, default 24h).
 *   - There is no autocomplete/typeahead here. Only a reverse lookup for a
 *     coordinate the user already holds is ever made.
 *   - NOMINATIM_BASE_URL may point at a self-hosted instance for higher volume.
 *
 * The one rule this module enforces: an address is only ever the one Nominatim
 * returns for the exact coordinates it was given. When the service is
 * unreachable, rate-limits us, or simply has no address for a point, this
 * returns an explicit failure or an explicit "resolved: false" — it never
 * invents a street, a city, a PIN code or a country, and it never falls back to
 * a server location or an IP-derived guess.
 */

const logger = require('../utils/logger');

const DEFAULT_BASE_URL = 'https://nominatim.openstreetmap.org';
const REQUEST_TIMEOUT_MS = 8000;

/** Nominatim asks that a descriptive, contactable agent identify the app. */
const DEFAULT_USER_AGENT =
  'DETECTRA-SafeJourney/1.0 (+https://detectra.local; safety-contact@detectra.local)';

/**
 * The exact wording a client may show when the feature is switched off. Kept
 * here so the UI cannot drift from the server's own idea of "not available".
 * Nominatim needs no key, so this is only reachable via the explicit
 * GEOCODING_ENABLED=false kill switch.
 */
const NOT_CONFIGURED_MESSAGE =
  'Address lookup is not available on this deployment. Your location is still recorded.';

const validLat = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
const validLng = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;

// Read configuration at CALL time so a deployment (or a test) can change it
// without tearing down the module registry, and so no value is captured while
// the process boots.
const readBaseUrl = () =>
  String(process.env.NOMINATIM_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
const readUserAgent = () => String(process.env.NOMINATIM_USER_AGENT || DEFAULT_USER_AGENT).trim();
const readMinInterval = () => {
  const value = Number(process.env.NOMINATIM_MIN_INTERVAL_MS);
  return Number.isFinite(value) && value >= 0 ? value : 1100;
};
const readCacheTtl = () => {
  const value = Number(process.env.NOMINATIM_CACHE_TTL_MS);
  return Number.isFinite(value) && value >= 0 ? value : 24 * 60 * 60 * 1000;
};

/** Explicit kill switch. Nominatim needs no key, so this defaults ON. */
const isConfigured = () =>
  String(process.env.GEOCODING_ENABLED || 'true').toLowerCase() !== 'false';

/* -------------------------------------------------------------------------- */
/* Rate limiting — at most one request per interval, process-wide.             */
/* -------------------------------------------------------------------------- */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let chain = Promise.resolve();
let lastStartedAt = 0;

/** Resolve once it is this process's turn, spaced from the previous request. */
function throttle() {
  const minInterval = readMinInterval();
  const run = chain.then(async () => {
    const wait = Math.max(0, minInterval - (Date.now() - lastStartedAt));
    if (wait > 0) await sleep(wait);
    lastStartedAt = Date.now();
  });
  // The next caller waits for this one, but a rejection must not poison the
  // queue, so failures are swallowed on the chain itself.
  chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/* -------------------------------------------------------------------------- */
/* Cache — repeated lookups for the same rounded point never re-hit the API.   */
/* -------------------------------------------------------------------------- */

const CACHE_MAX_ENTRIES = 1000;
const cache = new Map();

const cacheKey = (lat, lng) => `${lat.toFixed(5)},${lng.toFixed(5)}`;

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > readCacheTtl()) {
    cache.delete(key);
    return null;
  }
  // Refresh recency for a simple LRU-ish eviction.
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}

function cacheSet(key, value) {
  cache.set(key, { at: Date.now(), value });
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

/* -------------------------------------------------------------------------- */
/* Nominatim response -> the flat fields this product uses.                    */
/* -------------------------------------------------------------------------- */

/**
 * Map Nominatim's `address` object to the flat component names the UI and the
 * SafeJourney model use. Availability genuinely varies by country, so every
 * field is optional and a missing one is simply absent — never defaulted.
 */
function extractAddressComponents(result) {
  const a = (result && result.address) || {};
  const out = {};
  const set = (field, value) => {
    if (!out[field] && value) out[field] = String(value);
  };

  set('streetNumber', a.house_number);
  set('route', a.road);
  set('neighborhood', a.neighbourhood);
  set('sublocality', a.suburb || a.city_district);
  // "City" from Nominatim's point of view: whichever settlement level exists.
  set('locality', a.city || a.town || a.village || a.hamlet || a.municipality);
  set('district', a.county || a.state_district);
  set('state', a.state);
  set('postalCode', a.postcode);
  set('country', a.country);

  return out;
}

/**
 * Coordinates -> human-readable address.
 *
 * @returns {Promise<{ok:boolean, configured:boolean, resolved?:boolean,
 *   lat?:number, lng?:number, formattedAddress?:string|null,
 *   components?:object, placeId?:string|null, reason?:string}>}
 */
async function reverseGeocode({ lat, lng } = {}) {
  const latitude = Number(lat);
  const longitude = Number(lng);

  // Strict coordinate validation before anything leaves the process.
  if (!validLat(latitude) || !validLng(longitude)) {
    return { ok: false, configured: isConfigured(), reason: 'Valid coordinates are required.' };
  }

  if (!isConfigured()) {
    return { ok: false, configured: false, reason: NOT_CONFIGURED_MESSAGE };
  }

  const key = cacheKey(latitude, longitude);
  const cached = cacheGet(key);
  if (cached) return cached;

  // Space requests so the process never exceeds one per interval.
  await throttle();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = new URL(`${readBaseUrl()}/reverse`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(latitude));
    url.searchParams.set('lon', String(longitude));
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('zoom', '18');
    url.searchParams.set('accept-language', 'en');

    const response = await fetch(url.toString(), {
      signal: controller.signal,
      headers: {
        // Nominatim policy: identify the application, not a generic client.
        'User-Agent': readUserAgent(),
        Accept: 'application/json',
      },
    });

    // The status is safe to log; the coordinates are the user's own data, so
    // they are not logged at all.
    if (response.status === 429) {
      logger.warn('Reverse geocoding was rate limited by the provider.');
      return {
        ok: false,
        configured: true,
        reason: 'The address service is receiving too many requests. Please try again in a moment.',
      };
    }
    if (response.status === 403) {
      logger.warn('Reverse geocoding was refused by the provider.');
      return {
        ok: false,
        configured: true,
        reason: 'The address service refused this request. Please try again later.',
      };
    }

    const data = await response.json().catch(() => null);

    if (!data || typeof data !== 'object') {
      logger.warn('Reverse geocoding returned an unreadable response.');
      return {
        ok: false,
        configured: true,
        reason: 'We could not reach the address service. Please try again.',
      };
    }

    // Nominatim signals "nothing here" with an `error` field (often HTTP 404).
    // The coordinates are real; the provider simply has no address for them.
    if (data.error || (!data.address && !data.display_name)) {
      const value = {
        ok: true,
        configured: true,
        resolved: false,
        lat: latitude,
        lng: longitude,
        formattedAddress: null,
        components: {},
        reason: 'No address is available for these coordinates.',
      };
      cacheSet(key, value);
      return value;
    }

    const value = {
      ok: true,
      configured: true,
      resolved: true,
      lat: latitude,
      lng: longitude,
      formattedAddress: data.display_name || null,
      placeId: data.place_id != null ? String(data.place_id) : null,
      components: extractAddressComponents(data),
    };
    cacheSet(key, value);
    return value;
  } catch (err) {
    const timeout = err && err.name === 'AbortError';
    logger.warn(`Reverse geocoding request failed: ${timeout ? 'timeout' : 'network error'}`);
    return {
      ok: false,
      configured: true,
      reason: timeout
        ? 'The address service took too long to respond. Please try again.'
        : 'We could not reach the address service. Please try again.',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Test-only: clear the cache and reset the rate-limit gate. */
function resetForTests() {
  cache.clear();
  chain = Promise.resolve();
  lastStartedAt = 0;
}

module.exports = {
  isConfigured,
  reverseGeocode,
  extractAddressComponents,
  NOT_CONFIGURED_MESSAGE,
  resetForTests,
};
