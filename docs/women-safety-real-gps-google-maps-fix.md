# DETECTRA — Safe Journey: Real GPS + Real Address (no paid services)

Module 9 (Women Safety → Safe Journey). When a user taps **Use My Current
Location**, DETECTRA now shows the **real address** for the **real device GPS
fix** as `City, State PIN` (for example `Bhogpur, Punjab 144201`), with the GPS
accuracy and the exact coordinates beneath it.

This pass replaces the previously unconfigured, key-dependent Google Maps
Geocoding dependency with **OpenStreetMap Nominatim** reverse geocoding and
**Leaflet + OpenStreetMap** tiles. Both are free and need **no API key and no
billing account**, so the feature works with zero configuration.

The example `Bhogpur, Punjab 144201` is a formatting reference only. It is
never hardcoded; the label is built entirely from the coordinates the device
produced and the address the provider returned for them.

## Root cause

The Safe Journey screen said **"Address lookup is not configured."** because the
backend reverse-geocoding provider (`backend/src/services/geocoding.service.js`)
required a `GOOGLE_MAPS_API_KEY`, and no such key existed anywhere in the
repository (`backend/.env` had none, `render.yaml` declared none). The service
short-circuited to `{ configured: false }` before making any request, so the UI
correctly reported that lookup was unavailable. The wiring itself was fine — the
endpoint, hook and UI all worked — but the feature could never produce an
address without a **paid, keyed** Google Maps account.

Two secondary gaps were also fixed:

1. The display label preferred Google's full `formatted_address` (which includes
   the country and street), not the requested `City, State PIN` shape.
2. The map panels depended on a Google Maps JavaScript API key, so they showed
   "not configured" too.

## What changed

### Backend — keyless server-side reverse geocoding (Nominatim)

`backend/src/services/geocoding.service.js` is now an OpenStreetMap Nominatim
provider. It keeps the same response contract as before, so the controller,
route, validators, hook and UI need no contract change:

- `GET /api/v1/geo/reverse?lat=..&lng=..` (authenticated, unchanged).
- Success → `{ ok, configured: true, resolved: true, formattedAddress, components, placeId }`.
- No address for a point → `{ ok: true, resolved: false, reason }` (honest).
- Provider rate-limit / outage → `{ ok: false, configured: true, reason }`.
- Kill switch (`GEOCODING_ENABLED=false`) → `{ ok: false, configured: false, reason }`.

**Nominatim policy compliance** (https://operations.osmfoundation.org/policies/nominatim/):

- **Backend proxy only.** The browser never calls Nominatim; requests go through
  the authenticated backend. This also keeps her coordinates off the third party
  from the client.
- **Identifying User-Agent.** Every request sends
  `NOMINATIM_USER_AGENT` (default names the application and a contact).
- **≤ 1 request/second, process-wide.** A serialized queue spaces requests by
  `NOMINATIM_MIN_INTERVAL_MS` (default 1100 ms).
- **Caching.** Resolved and "no address" answers are cached by rounded
  coordinate for `NOMINATIM_CACHE_TTL_MS` (default 24 h), so repeats never
  re-hit the public service. Failures are never cached, so a retry really
  retries.
- **No autocomplete.** Only a reverse lookup for a coordinate the user already
  holds is ever made; no typeahead against the public endpoint.
- **Self-host option.** `NOMINATIM_BASE_URL` points at a private instance when
  traffic outgrows the public service.

The provider maps only the fields Nominatim actually returns
(`locality`←city/town/village, `state`, `postalCode`, `district`←county,
`country`, …). A missing component is omitted, never invented.

### Frontend — real label, real components

- `frontend/src/hooks/useResolvedLocation.js` — `formatResolvedAddress()` now
  builds `City, State PIN` from the returned components (city falls back through
  locality → sublocality → neighbourhood → district). It falls back to the
  provider's own string only when no structured field exists.
- `frontend/src/components/safety/JourneyStartWizard.jsx` — after a fix is
  confirmed the panel shows:

  ```
  YOUR STARTING POINT
  Bhogpur, Punjab 144201
  Live location confirmed · Accurate to about 35 m
  Coordinates: 31.26784, 75.70297
  ```

  The resolved address is the main heading; accuracy and coordinates are smaller
  secondary text; the individual components appear under **Location details**.
  When a lookup fails, the real coordinates are preserved and shown, and a
  **Retry address lookup** button re-resolves the **same already-confirmed GPS
  fix** with a loading state.

### Frontend — Leaflet + OpenStreetMap map

- `frontend/src/services/maps.service.js` is now a Leaflet/OSM provider. It
  needs no key, so `isConfigured()` is always true; `load()` imports the bundled
  Leaflet library (no network key).
- `frontend/src/components/safety/SafetyMapPanel.jsx` draws a real Leaflet map
  with OpenStreetMap tiles and the required attribution, using SVG circle markers
  (no image assets). It never draws a route line or a distance, because no
  routing provider is wired in — `searchPlaces()` and `getDirections()` return
  explicit "not available" rather than estimates.
- Removed the "map services are not configured" notice from
  `WomenSafetyMovementPage` in favour of an honest "route/distance are not
  calculated here" note.

Google Maps code, keys, billing and paid dependencies were removed from this
path entirely.

## Data flow

```
browser GPS (navigator.geolocation — real fix, never invented)
  → GET /api/v1/geo/reverse?lat=..&lng=..
      → backend geocoding.service → Nominatim (rate-limited + cached, backend proxy)
  → { formattedAddress, components } → label "City, State PIN"
  → start journey: source { lat, lng, accuracy, capturedAt, address }
  → stored on SafeJourney.source and shown back on later screens
```

## Verification

- **Backend**: `npx jest --runInBand` → **1350/1350 pass**, 34 suites.
  - Rewritten `backend/__tests__/geocoding.service.test.js` (14 tests): keyless
    configuration, kill switch, coordinate validation, User-Agent + endpoint,
    custom base URL/UA, coordinate caching, ≥1 s request spacing, component
    mapping with no invented fields, "no address" as a non-result, HTTP 429/403,
    network failure and unreadable response.
  - `backend/__tests__/geo.route.contract.test.js` unchanged (service mocked):
    auth, validation and pass-through still hold.
- **Frontend**: `CI=true react-scripts test --watchAll=false` → **218/218 pass**,
  14 suites.
  - `journey-address-resolution.test.jsx`: the real `City, State PIN` label is
    displayed with its real components; a failed lookup keeps the coordinates and
    offers retry; the address is carried into the submitted journey.
  - `separate-product-pages.test.jsx`: the map renders real OpenStreetMap tiles
    with attribution; no distance/route is fabricated; Leaflet load failure is
    reported honestly.
- **Live reverse geocoding (executed against the real Nominatim service):**

  | Input (real device fix) | Live result |
  | --- | --- |
  | `31.26784, 75.70297` | `ok:true, configured:true, resolved:true` → label **"Phagwara Tahsil, Punjab 144411"**, components `{ district: "Phagwara Tahsil", state: "Punjab", postalCode: "144411", country: "India" }` |

  The label is whatever the coordinates actually resolve to — the example
  `Bhogpur` is not hardcoded and is not shown for these coordinates.

## Configuration status — NONE REQUIRED

Unlike the previous Google-based implementation, this feature is **fully
configured out of the box**. There is nothing to buy, enable or paste:

- No API key, no billing account, no Google Cloud project.
- Optional only: set `NOMINATIM_USER_AGENT` to your own contact for production
  courtesy, and `NOMINATIM_BASE_URL` to a self-hosted instance at high volume.

## Limitations (documented, not silently worked around)

- The **public** Nominatim endpoint is rate-limited (≤ 1 req/s) and intended for
  low-volume use. This deployment serializes and caches to stay within policy. If
  traffic grows beyond that, point `NOMINATIM_BASE_URL` at a self-hosted
  Nominatim rather than switching to a paid provider.
- **Place autocomplete and route/distance are not provided** — autocomplete is
  disallowed on the public Nominatim endpoint, and no routing provider is wired
  in. The UI states this explicitly and never fabricates a result.
- If the provider is unavailable or rate-limits us, the journey still starts from
  the **real coordinates**; only the address is missing, and retry is offered.

## Classification

| Item | Status |
| --- | --- |
| Real device GPS acquisition (unchanged, honest) | **PASS** |
| Keyless reverse geocoding (Nominatim, backend proxy) | **PASS** |
| `City, State PIN` label built from the real response | **PASS** |
| Nominatim policy: proxy, User-Agent, ≤1 req/s, cache, no autocomplete | **PASS** |
| Address persisted to `SafeJourney.source` and shown back | **PASS** |
| Leaflet + OpenStreetMap map with attribution | **PASS** |
| Backend + frontend suites | **PASS** |
| Live Google/paid dependency removed | **PASS** |
| Real address lookup on a live request (Nominatim) | **PASS** |
