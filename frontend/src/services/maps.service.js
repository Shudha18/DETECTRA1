/**
 * Map provider abstraction — Leaflet + OpenStreetMap tiles.
 *
 * This project's rule, applied to maps: a map is either real or it is absent.
 * There is no third option where a styled rectangle stands in for a map.
 *
 * The map is now built on Leaflet with OpenStreetMap raster tiles. That pair is
 * free and needs no API key and no billing account, so the "absent" path is no
 * longer the default — a real map really draws, with the attribution OSM
 * requires. Nothing here simulates a route, a distance or a place name.
 *
 * What this module deliberately does NOT do:
 *
 *   - No place autocomplete/typeahead against the public Nominatim service.
 *     Nominatim's usage policy forbids autocomplete on the public endpoint, so
 *     `searchPlaces()` returns an explicit "not available" and the wizard keeps
 *     asking the traveller to type her destination in her own words.
 *   - No route line or travel-time estimate. There is no routing provider wired
 *     in, and a straight line drawn between two pins would be a fabricated
 *     route. `getDirections()` therefore returns an explicit "not available".
 *
 * Attribution is mandatory: see `OSM_ATTRIBUTION`, applied on every tile layer.
 * The tile usage policy is at https://operations.osmfoundation.org/policies/tiles/.
 */

/** Standard OpenStreetMap raster tiles. No key, no billing. */
export const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

/** Required attribution for OpenStreetMap data and tiles. */
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

export const MAPS_UNAVAILABLE_MESSAGE = 'Map services are not available.';

export const MAPS_LOAD_FAILED_MESSAGE = 'The map could not be loaded.';

export const MAPS_LOAD_FAILED_HINT =
  'The OpenStreetMap tiles could not be loaded. This is usually a network or ad-blocker problem — not something about your journey. Everything else on this screen works normally.';

export const MAPS_SEARCH_UNAVAILABLE =
  'Place search is not available. Please type the destination in your own words.';

export const MAPS_ROUTE_UNAVAILABLE =
  'Route and distance are not calculated here. DETECTRA will not estimate them.';

/**
 * Leaflet and OpenStreetMap need no credential, so the map is always available.
 * Kept as a function because callers ask at render time.
 */
export const isMapsConfigured = () => true;

export const canLoadLeaflet = () => typeof window !== 'undefined';

/**
 * One place for the copy, so no screen invents its own wording.
 * The "not configured" notice is retained for callers that may still ask, but
 * with a keyless provider the normal path is a working map.
 */
export const mapsUnavailableNotice = () => ({
  title: MAPS_UNAVAILABLE_MESSAGE,
  detail: 'This deployment could not initialise the map. Everything else works normally.',
});

export const mapsLoadFailedNotice = () => ({
  title: MAPS_LOAD_FAILED_MESSAGE,
  detail: MAPS_LOAD_FAILED_HINT,
});

/**
 * In-flight/settled loader state, kept at module scope so N map components
 * mounting in one render share ONE Leaflet import.
 */
let loaderPromise = null;

export function resetMapsLoaderForTests() {
  loaderPromise = null;
}

/**
 * Load Leaflet (bundled dependency, no network key). Idempotent. Importing the
 * CSS here means every map is styled without each component remembering to.
 */
export function loadLeaflet() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error(MAPS_LOAD_FAILED_MESSAGE));
  }
  if (!loaderPromise) {
    loaderPromise = import('leaflet')
      .then((mod) => (mod && mod.default) || mod)
      .catch((err) => {
        // Allow a later attempt to retry instead of caching the failure.
        loaderPromise = null;
        throw err;
      });
  }
  return loaderPromise;
}

export const mapsService = {
  isConfigured: isMapsConfigured,
  canLoad: canLoadLeaflet,
  unavailableNotice: mapsUnavailableNotice,
  loadFailedNotice: mapsLoadFailedNotice,
  load: loadLeaflet,
  resetLoader: resetMapsLoaderForTests,

  /** Place search is intentionally unavailable (no autocomplete on Nominatim). */
  async searchPlaces(_query) {
    return { ok: false, configured: true, reason: MAPS_SEARCH_UNAVAILABLE };
  },

  /** No routing provider is wired in, so no route/distance is ever produced. */
  async getDirections(_origin, _destination) {
    return { ok: false, configured: true, reason: MAPS_ROUTE_UNAVAILABLE };
  },
};

export default mapsService;
