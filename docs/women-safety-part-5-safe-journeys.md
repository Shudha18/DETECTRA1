# Women Safety — Part 5: Safe Journeys

Real-world hardening of the Safe Journeys feature (journey lifecycle, LIVE/MANUAL location, delay handling, safety actions, SOS integration, responder visibility, location privacy). Continuation of `women-safety-part-1..4`.

## 1. Existing Safe Journey architecture

Safe Journeys is implemented as part of the unified Emergency domain service (`backend/src/services/emergency.service.js`). There is **no** separate journey service; `safety.service.js` is a legacy stub layer (`trackJourney` throws `Not implemented`) and `safety.controller.js` merely delegates `/safety/*` to the same emergency service.

Surface:

- `SafeJourney` collection (`models/SafeJourney.js`) with `journeyId` (uuid), `userId`, `locationMode`, `source` / `destinationLocation` GeoPoints, `destination` (free text), `vehicleType` enum, `transportMode`, `status`, `startedAt`/`completedAt`, `expectedArrivalAt`, `estimatedDurationMin`, `delayThresholdMinutes`/`delayedAt`/`delayMinutes`, `checkInIntervalMinutes`/`nextCheckInAt`/`lastCheckInAt`/`checkIns[]`, `emergencyEventId`, `abortedReason`.
- Routes (`routes/safeJourneys.routes.js`, mounted at `/api/v1/safe-journeys`): `POST /` (start), `GET /` (list), `POST /:id/check-in`, `POST /:id/unsafe`, `POST /:id/complete`, `POST /:id/abort`.
- Validators: `journeyStartSchema`, `journeyParamSchema`, `journeyCheckInSchema`, `journeyAbortSchema`, `journeyUnsafeSchema`.
- RBAC: `PERMISSIONS.JOURNEY_TRACK` (`safety.journey_track`) granted **only** to `WOMEN_USER`; the frontend route `/safety/journeys` is gated with the same permission.
- Frontend: `pages/safety/SafeJourneysPage.jsx` (rewritten this part), shell-preserving; the Sidebar, Safety Dashboard card, and Women User dashboard "Manage" links point to `/safety/journeys`.

## 2. Current status model

Backend-enforced enum `SAFE_JOURNEY_STATUSES` (constants): `ACTIVE` (created at start), `ON_TRACK` (after a check-in / "I'm safe"), `DELAYED` (ETA + threshold passed), `USER_FEELS_UNSAFE` (unsafe report), `CHECKED_IN` (legacy, not referenced by transitions), `COMPLETED`, `ABORTED`, `MISSED_CHECK_IN` (missed-check-in evaluation), `EXPIRED` (legacy, unused).

Journey creation **is** the start: there is no separate PLANNED stage. Transitions are explicit and server-authorized:

- check-in → `ON_TRACK` (clears delay/unsafe markers)
- delayed (lazy evaluation during `listJourneys`/`evaluateTimers`) → `DELAYED`
- unsafe report → `USER_FEELS_UNSAFE` (+ linked emergency event)
- complete → `COMPLETED` (now guarded: concluded journeys reject repeat transitions)
- abort → `ABORTED` (now guarded identically)
- missed check-in evaluation → `MISSED_CHECK_IN` (+ linked emergency event)

Concluded guard set for check-in / complete / abort / unsafe: `COMPLETED, ABORTED, MISSED_CHECK_IN, EXPIRED`. Ownership is always verified (`String(journey.userId) !== String(user.id)` → 403).

## 3. LIVE_LOCATION behavior

- User selects `LIVE_LOCATION`, grants browser geolocation, and a **real** GPS position is captured with `navigator.geolocation.getCurrentPosition` (`enableHighAccuracy`, 8s timeout).
- Coordinates are sent once at journey creation and again at each explicit check-in; each is recorded with a server timestamp in `checkIns[]` (an `AUTOMATIC`/`MANUAL` method flag).
- The UI states the capability honestly: “Live location — GPS coordinates captured at start and at each check-in (**not continuous background tracking**).”
- The badge reads **“Live location enabled” only when actual GPS coordinates are present** (start or a check-in); otherwise it reads **“Live location unavailable”**. The UI never says “Live tracking.”

## 4. MANUAL_LOCATION behavior

- No GPS is consulted. Start details are typed (lat/lng/address) and check-ins are user-supplied.
- The journey is always labelled **“Manual location”** — never “Live”, “Tracking”, or “GPS active”.
- Manual journeys can be created, checked in, and completed without browser geolocation (backend has no geolocation dependency).

## 5. Location permission handling

- Granted → live position captured and sent.
- Denied / timeout / unsupported / error during LIVE creation → the form blocks submission unless the user provides an address or coordinates, and shows: “**Location permission is required for live journey updates.**” The user may grant permission, type a start address/coordinates, or switch to `MANUAL_LOCATION`.
- There is **no silent fallback** from live to manual; the active mode is always visible.

## 6. Route / distance behavior

- **No routing provider and no geocoding exist** anywhere in the project.
- The system never calculates or displays road distance, ETA-from-routing, or fake map results.
- The journey card shows the honest note “Route estimate unavailable — no routing provider is configured.” for manual journeys and never fabricates distances for any journey.
- `expectedArrivalAt` is the only time estimate; `estimatedDurationMin` is either user-supplied or derived from `expectedArrivalAt - startedAt` (clamped 1–1440).

## 7. Expected arrival

- ISO-8601 validated (`isISO8601`) at the route, then parsed by the service.
- Stored/displayed consistently via `toLocaleString`.
- ETA + `delayThresholdMinutes` drive `DELAYED` evaluation (`expectedArrivalAt + threshold`), matching the existing business rule.

## 8. Delay behavior

- Lazy evaluation (no background process) during `listJourneys` and `evaluateTimers` marks a journey `DELAYED`, records `delayMinutes`, and audits `JOURNEY_DELAYED`.
- **A late journey is attention, not danger**: delay never auto-creates an SOS, never auto-creates an investigation case, and never contacts police (verified by test).
- A check-in / “I’m safe” clears the delay markers and returns the journey to `ON_TRACK`.

## 9. Safety actions

- **I’m Safe / On Track** → `check-in` with `automatic:true` (server records a check-in and sets `ON_TRACK`).
- **Add location** → manual check-in modal, real values only; “Use my current location” captures a fresh GPS position (LIVE journeys).
- **I feel unsafe** → `reportUnsafe` creates a single `THREAT_REPORT` emergency event (HIGH, TRIGGERED, source `SAFE_JOURNEY`), links it via `relatedJourneys` + `journey.emergencyEventId`, and sets `USER_FEELS_UNSAFE`. Repeated clicks reuse the same event (no duplicates) and never auto-create a case.
- **Raise SOS** → reuses the Part 3 SOS flow (see section 10).
- **Complete** → server-validated completion (`COMPLETED`, `completedAt`, check-ins stopped).
- **Abort** → accessible confirmation with optional reason (`ABORTED`).

## 10. SOS integration

- During an active journey the user can **Raise SOS**. The action first checks the account for an already-open SOS (same guard as the SOS page): if one exists it refuses rather than stacking duplicates, and it defers to `triggerEvent` (Part 3) with `relatedJourneys: [journeyId]`.
- The backend `triggerEvent` now accepts `relatedJourneys` but links **only journeys owned by the authenticated user** (a `SafeJourney.find({ userId, journeyId: { $in } })` check) — foreign journey ids are dropped.
- The SOS reuses the existing emergency event lifecycle/timer/advisory/audit; a journey is never duplicated as a second emergency object, and no new emergency subsystem exists.

## 11. Responder access

- Responders have **no direct journey endpoint** (`listJourneys` is `WOMEN_USER`-only/owner-scoped), which is the correct behavior of the existing permission model.
- Journey safety states reach responders as `EmergencyEvent`s: `THREAT_REPORT` (unsafe report) and `MISSED_CHECK_IN` (missed check-in), both `source: 'SAFE_JOURNEY'`, with `relatedJourneys` ids in the serialized event. Location shown to responders is governed by the existing `_maySeeLocation` rules (owner/assigned responder/manage user).

## 12. Location privacy

- There is no “live streaming” server infrastructure and no batch polling; location is stored only as explicit check-in entries with server timestamps.
- Coordinates are validated and sanitized at the service boundary: `NaN`, `Infinity`, non-finite, and out-of-range lat/lng (lat outside −90…90, lng outside −180…180) **never reach storage** (a shared `_validLat`/`_validLng`/`_cleanGeo` guard is now also used by `triggerEvent`).
- No route exposes another user's check-in history; `checkIns` are only readable through the owner-scoped list response.

## 13. IDOR/security tests

Service (Part 5 describe):

- `startJourney` binds server identity (spoofed `userId` ignored).
- Invalid coords (999 / NaN) sanitized out of `source`.
- `MANUAL_LOCATION` honored; unknown vehicle falls back to `OTHER`.
- Role without `JOURNEY_TRACK` → 403.
- Check-in stores server-timestamped entries; drops `NaN`/`Infinity` coords; sets `ON_TRACK` + next check-in.
- Check-in on a concluded journey → 400.
- Complete records `COMPLETED`/`completedAt`, audits `JOURNEY_COMPLETED`, and blocks later check-ins/completes.
- Abort records reason, audits `JOURNEY_ABORTED`, blocks reuse.
- IDOR: check-in/complete/abort on another user's journey → 403.
- Delay → `DELAYED` + `JOURNEY_DELAYED`, and **no** EmergencyEvent/Case/workflow created.
- Unsafe report creates **one** `THREAT_REPORT` event per journey (second call reuses it), audits `JOURNEY_FEELS_UNSAFE`, no auto case.
- `triggerEvent` links only owned journeys via `relatedJourneys`.

Route contract (Part 5 describe): bad `expectedArrivalAt` → 400 before service; out-of-range check-in coords → 400 before service; no-permission role start → 403 passthrough; unsafe-report contract (journeyId + reason forwarded, event echoed); completing another user's journey → 403 passthrough.

## 14. Audit behavior

Added to existing `SECURITY_EVENTS` conventions (no new infrastructure, no per-render events):

- `JOURNEY_STARTED`, `JOURNEY_CHECKED_IN` (one per check-in), `JOURNEY_DELAYED`, `JOURNEY_FEELS_UNSAFE`, `MISSED_CHECK_IN` (existing).
- `JOURNEY_COMPLETED`, `JOURNEY_ABORTED` (new this part — constants, category, and severity entries added).

Location updates deliberately do **not** create one audit row per coordinate; each check-in is a single `JOURNEY_CHECKED_IN` entry with `checkInCount`, matching the existing “events, not tracking-stream” strategy.

## 15. Files changed

- `backend/src/utils/constants.js` — `JOURNEY_COMPLETED` / `JOURNEY_ABORTED` audit events (+ category + severity maps).
- `backend/src/services/emergency.service.js` — `_validLat`/`_validLng`/`_cleanGeo`; `startJourney` and `checkInJourney` sanitize coordinates; `completeJourney`/`abortJourney` audit + concluded-state guards; `triggerEvent` accepts owner-scoped `relatedJourneys`.
- `backend/__tests__/emergency.service.test.js` — Part 5 describe (11 tests).
- `backend/__tests__/emergency.route.contract.test.js` — `reportUnsafe` mock + Part 5 describe (5 tests).
- `frontend/src/pages/safety/SafeJourneysPage.jsx` — rewritten (active-journey card, honest mode/GPS labels, SOS action, permission UX, accessible dialogs, empty states, double-submit guards).
- `docs/women-safety-part-5-safe-journeys.md` — this document.

## 16. Backend tests

- Full suite: **21 suites, 841 tests passing** (825 at end of Part 4; +16 in Part 5).
- Journey + emergency service/route suites exercised in isolation, then the whole `npm test`.

## 17. Frontend build

- `CI=true npm run build` clean.
- `CI=true npm test -- --watchAll=false` → 16 tests passing.
- `npx eslint src/pages/safety/SafeJourneysPage.jsx` clean.
- Browser click-through testing unavailable in this environment (no browser automation); the UI was verified via build, unit tests, and static a11y review.

## 18. Known limitations

- No continuous background GPS tracking (by design): “live” means real GPS at creation and at each check-in, each server-timestamped.
- No routing/geocoding/distance providers exist; route estimates are never shown.
- No official police/emergency dispatch integration; safety reports surface to the emergency feed/response board only.
- `CHECKED_IN` and `EXPIRED` legacy status strings exist in the enum but are not produced by transitions.
- `safety.service.js` stub remains for `/safety/*` legacy compatibility (delegates via `safety.controller.js` to the emergency service).
- Responders cannot browse journeys directly (permission model); they interact with journey-originated emergency events.

## 19. Features deferred to Part 6+

- Continuous real-time location streaming (WebSocket/SSE/watchPosition) if a business requirement ever demands it — a deliberate, larger infrastructure decision.
- Geolocation of a destination / geocoding + verified route distances.
- Cap/pagination of `checkIns` history for live journeys.
- Responder journey-view permission if the product team approves a new permission.
- Mobile-app-style background location permission handling.