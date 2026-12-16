# Women Safety — Part 6: Safety Responder Experience

Real-world hardening of the Safety Responder dashboard and the responder-facing surface: an authorized emergency queue, a dedicated Active SOS view, journey monitoring that flows through authorized events only, an official “start response” backend action, server-side queue filters, honest request-time data labels, and defensive audit logging. Continuation of `women-safety-part-1..5`.

## 1. Responder architecture

The Safety Responder surface is a single page — `frontend/src/pages/dashboards/SafetyResponderDashboard.jsx` at route `/safety/dashboard`, gated by `SAFETY_ROLES` (`SUPER_ADMIN`, `SAFETY_RESPONDER`) in `AppRoutes.jsx`. The page deliberately **keeps the shared `Layout` shell** (sidebar/top bar); it is rebuilt in Part 6 as a focused operations console, not a second dashboard app.

There is **no** realtime infrastructure: every number on the dashboard is fetched from the Detectra safety backend at request time (`GET /emergency` with optional `status`/`type` filters) and refreshed only on demand. The previous misleading “Live data: Connected” label is gone — the hero now reads “Request-time data · refreshed on demand”.

Part 6 makes **no RBAC changes**. The `SAFETY_RESPONDER` role keeps exactly the permissions it already had, and responders still cannot: create/update/close/archive cases, run forensic/legal/court features, browse journeys directly, or read another survivor's contacts. Everything new is a use of the existing permission model, not an expansion of it.

## 2. Safety responder permissions (current, unchanged)

From `ROLE_PERMISSIONS[SAFETY_RESPONDER]` in `backend/src/utils/constants.js`:

`SAFETY_VIEW`, `SAFETY_RESPOND`, `CASES_VIEW`, `DOCUMENTS_VIEW`, `EVIDENCE_VIEW`, `EVIDENCE_CREATE`, `EMERGENCY_VIEW`, `EMERGENCY_RESPOND`, `EMERGENCY_MANAGE`, `EMERGENCY_ANALYZE`.

Deliberately **absent**: `CASES_CREATE`, `CASES_UPDATE`, `CASES_CLOSE`, `CASES_ARCHIVE`, `JOURNEY_TRACK`, any `SUPER_ADMIN` grant, and any unrestricted user/location browsing. The dashboard is scoped to `NORMAL` clearance with `SENSITIVE`/`HIGHLY_CLASSIFIED` withheld.

## 3. Emergency queue

- The queue panel is server-driven: filters `All`, `Active`, `SOS`, `Responding`, `Resolved` are sent as `status`/`type` CSV query params and become real Mongo `$in` predicates in `listEvents` (`backend/src/services/emergency.service.js`).
- New validation helper `_coerceEnumList` accepts comma-separated tokens, maps them to `{ $in: [...] }`, and throws a **400** on any unknown status/type token — a client can never feed a bogus value through silently.
- `Type` filtering excludes synthetic types (`MISSED_CHECK_IN`, `TIMER_EXPIRED`) by design; `SOS`, `SILENT_SOS`, `VOICE_SOS` are filterable.
- The `Unsafe` and `Delayed` queue filters are journey-derived: the event list is fetched from the backend and narrowed to events whose linked journey summaries carry status `USER_FEELS_UNSAFE` / `DELAYED`. There is no `UNSAFE`/`DELAYED` **event** status enum, so this is realized client-side as a selection over already-authorized data — it never fabricates or bypasses the backend.
- Queue rows show type, status, priority, event time, shared-location line, assigned responder, and linked case; sort is newest-first from the backend.
- Row count and an honest filter note are printed under the list.

## 4. SOS handling

- A dedicated **Active SOS** panel lists every event of type `SOS`, `SILENT_SOS`, `VOICE_SOS` currently in an active status (`TRIGGERED` → `ESCALATED`).
- The top metric row shows “Active SOS” as its own figure.
- The panel states honestly that delivery is tracked to the Detectra response centre only and that no external dispatch is claimed.

## 5. Journey monitoring (through authorized events)

Journeys reach a responder **only** through authorized emergency events:

- `_journeySummaries(events)` performs **one batched `SafeJourney.find({ _id: { $in: ids } })`** across the queue or a single event, and attaches a compact `journeys[]` array to each serialized event.
- `_serializeJourney` deliberately exports **only**: `journeyId`, `status`, `destination`, `locationMode`, `expectedArrivalAt`, `startedAt`, `completedAt`, `delayedAt`, `delayMinutes`, `abortedReason`, `lastCheckInAt`, and a single `lastLocation` (`lat/lng/address/capturedAt`) derived from the **most recent** valid check-in.
- It never includes: `userId`, `checkIns[]` history, `emergencyEventId`, or the journey's initial `source` coordinates. A linked journey's whole history is invisible to the responder dashboard by contract (covered by tests).
- The monitoring panel distinguishes, using real statuses:
  - **USER FEELS UNSAFE** journey → red chip + the `USER_FEELS_UNSAFE` status (an active safety signal).
  - **DELAYED** journey → amber “Delayed” chip with the on-screen note that *a delayed journey means a missed timing, not danger, and is never auto-escalated*.
  - `SOS ACTIVE` chip when the event itself is an SOS in an active status.
- There is **no** direct responder journey browse endpoint (`listJourneys`/`startJourney` return 403 for this role): `JOURNEY_TRACK` is owner-only. This is the permission model, unchanged by Part 6.

## 6. Location privacy

- Event locations are surfaced in the queue/detail only when `locationShared` is true **and** the caller is authorized by the backend (`_maySeeLocation`: owner, `SUPER_ADMIN`, response managers, or the assigned responder).
- The journey card prints the single `lastLocation` when present, otherwise literally “Location unavailable.” — coordinates are never synthesized.
- Labels stay honest: the journey `locationMode` is shown verbatim (`LIVE` / `MANUAL`); the UI never claims continuous live tracking.
- No fake map, no radar, no fabricated pin: a clean location panel.

## 7. Responder actions (all server-authorized)

- **Core**: Start response (new), Acknowledge, Mark safe, Resolve, Escalate (reason required by the backend).
- **Advanced**: Generate advisory, Assign me, Priority override (with reason), Link case.
- Every action goes through `emergencyService.*` → the backend service, which re-checks permission + status transition (`_assertTransition` against `EMERGENCY_STATUS_TRANSITIONS`) + ownership scoping, writes real state, and audits it. Buttons are client-*disabled* by valid status, but the backend is the authority — a disabled button never implies hidden backend access.
- After any action the dashboard **refreshes from the backend**; on a rejected action it refreshes too and shows the server's conflict message, so stale UI state cannot persist. A single `acting` flag blocks double-submits while an action runs.
- New backend endpoint `POST /emergency/:eventId/respond` (service `respondEvent`, controller `respondEvent`, route behind `authenticate` + `emergencyEventParamSchema`): permission `EMERGENCY_RESPOND` or manage, transition to `RESPONDING`, self-assign if unassigned, push a `RESPONDING` history entry, audit `EMERGENCY_RESPONSE_STARTED`. Terminal states (`RESOLVED`, `CANCELLED`) reject it at the transition guard.

## 8. Response workflow statuses

Backend-enforced, real enum values only (no new statuses): `TRIGGERED → CONFIRMED → ACKNOWLEDGED → RESPONDING → SAFE → RESOLVED`, plus `ESCALATED` / `CANCELLED`. `respondEvent` is how an event officially becomes `RESPONDING`; `SAFE → RESPONDING` remains a legal re-open transition, while `RESOLVED`/`CANCELLED` are terminal.

## 9. Resolution & escalation status

- `escalateEvent` requires a reason object and one of owner/respond/manage; `EMERGENCY_ESCALATED` is audited (existing).
- `resolveEvent` requires `EMERGENCY_MANAGE`; a survivor owner resolving their own case is a **403** (covered by a test) and is audited as an unauthorized attempt.
- A `DELAYED` journey is never auto-escalated and never becomes an event/case; only a real unsafe report or a missed check-in raises events.

## 10. RBAC / IDOR security testing

New Part 6 tests assert, at the service and route layers:

- Responder board feed is **not** owner-pinned; women-user feed is pinned to own id (existing assertion updated for the new `$in` query shape).
- `WOMEN_USER` on another user's event → 403 + `UNAUTHORIZED_EMERGENCY_ATTEMPT`.
- Role without `EMERGENCY_VIEW` → 403 + attempt audited.
- `respondEvent`: no-permission role → 403 + attempt audited; terminal status → 400.
- `resolveEvent`: survivor owner → 403 + attempt audited.
- Responder has **no** journey endpoints: `startJourney`, `listJourneys`, `checkInJourney` on a foreign journey → 403.
- CSV filter with unknown status/type token → 400 (never silently dropped).
- Route contract: `POST /respond` 200 + 403 passthrough; CSV `status`/`type` forwarded; detail page 200 for responder, 403 for a non-responder role — the server is the only authority.

## 11. Audit behavior

New `SECURITY_EVENTS` (with `CATEGORY_BY_EVENT` + `SEVERITY_BY_EVENT` entries) added to `constants.js`:

- `EMERGENCY_RESPONSE_STARTED` (EMERGENCY/MEDIUM) — once per official response start.
- `EMERGENCY_VIEWED` (EMERGENCY/LOW) — on a non-owner event detail open; **not** emitted by queue/list rendering (no per-render noise — asserted by test).
- `JOURNEY_VIEWED` (EMERGENCY/LOW) — on a non-owner detail open when a linked journey summary is served.
- `UNAUTHORIZED_EMERGENCY_ATTEMPT` (EMERGENCY/HIGH) — written fire-and-forget (`auditService.logNoWait`) by `_logUnauthorized` on denied permission/scope paths, so an audit write can never change the control flow of a denial.

`EMERGENCY_VIEWED`/`JOURNEY_VIEWED`/`LOCATION_ACCESSED` are emitted **once per view** (the owner's own open emits none of them). No per-coordinate, per-render, or duplicate logging.

## 12. Frontend build & UX constraints honoured

- Dashboard keeps the `Layout` shell; no second sidebar, no fullscreen takeover.
- Responsive grids (desktop → tablet → mobile); queue/filter pills wrap on small screens.
- Loading states per panel (`queueLoading` for the queue, `LoadingSpinner` for the page), empty states for every panel, and an error banner with a retry button on the main feed load.
- Honest data framing: “data not live — refreshed on demand”, no fake stats, no radar/animations; professional operations styling.
- The AI free-text search panel was **removed** because `search.service.js` indexes emergencies with sensitivity `SENSITIVE` and responder clearance for those records is not verifiable end-to-end in this environment — the queue + filters replace it.
- `SafetyResponderRoleManual` was removed to reduce clutter; the Role note is preserved in the hero + workflow banner.

## 13. Backend robustness (duplicate actions & stale state)

- `acting` guard blocks double-submits; a second click while an action runs is ignored.
- After every action and every failure the queue is reloaded from the backend.
- Backend keeps the authoritative duplicate protection: transitions are guarded (`_assertTransition`), so a repeated `resolve`/`markSafe` on a terminal event returns a 400 and the UI refreshes to the honest state; conflicting-server messages are shown verbatim.

## 14. Files changed

- `backend/src/utils/constants.js` — `EMERGENCY_RESPONSE_STARTED`, `EMERGENCY_VIEWED`, `JOURNEY_VIEWED`, `UNAUTHORIZED_EMERGENCY_ATTEMPT` (+ category + severity entries).
- `backend/src/services/emergency.service.js` — `_coerceEnumList`, `_serializeJourney`, `_journeySummaries`, `_logUnauthorized`; `listEvents` CSV filters + journey summaries; `getEvent` view audits + journey summaries; `respondEvent`; unauthorized-attempt logging on denied `acknowledge`/`assign`/`escalate`/`resolve`/`cancel`/`_setStatus`/`getEvent`/`listEvents` paths.
- `backend/src/controllers/emergency.controller.js` — `respondEvent` handler.
- `backend/src/routes/emergency.routes.js` — `POST /:eventId/respond`.
- `backend/__tests__/emergency.service.test.js` — Part 6 describe (11 tests) + the Part 2 feed assertion updated to the `$in` contract.
- `backend/__tests__/emergency.route.contract.test.js` — `respondEvent` mock + Part 6 describe (4 tests).
- `frontend/src/services/emergency.service.js` — `respond(eventId)`.
- `frontend/src/pages/dashboards/SafetyResponderDashboard.jsx` — rebuilt Part 6 operations dashboard (metrics, server-side queue, Active SOS, journey monitoring, response actions, honest data note; removed AI search panel + role manual).
- `frontend/src/pages/safety/EmergencyDetailPage.jsx` — Linked Journeys card + Start response action.
- `docs/women-safety-part-6-safety-responder.md` — this document.

## 15. Backend tests

- Full suite: **21 suites, 858 tests passing** (841 at end of Part 5; +17 in Part 6).
- Emergency service + route contract suites run in isolation first, then the whole `npm test`.

## 16. Frontend build

- `CI=true npm run build` clean.
- `CI=true npm test -- --watchAll=false` → 16 tests passing.
- `npx eslint` (CI-as-error build) clean.
- Browser click-through testing remains unavailable in this environment (no browser automation); the UI was verified through build, unit tests, and static review.

## 17. Known limitations

- No realtime stream: dashboard figures are request-time only (stated in the UI).
- `Unsafe`/`Delayed` queue filters are client-side selections over authorized data because no event-status enum exists for those journey states.
- Delayed journeys carry no event or case, and are never auto-escalated (by design).
- Responders cannot browse journeys directly, read other survivors' contacts, or manage cases beyond view/link (unchanged permission model).
- AI advisory is rule-based; the removed AI search panel is the only lost convenience, swapped for the server-filtered queue.
- No external police/emergency dispatch integration exists; delivery is claimed to the Detectra response centre only.

## 18. Recommended Part 7

- Contactless survivor handoff: share a survivor's emergency timeline/evidence with a responding NGO or hospital via the existing secure-sharing module (`SECURE_SHARING`) under explicit consent, fully audited.
- Realtime option (WebSocket/SSE or `watchPosition`) for genuinely live board data, as a deliberate infrastructure decision with fallback to today's request-time refresh.
- Pagination + cursor-based queue evolution when event volume grows, and a dedicated “my assigned response” view for assigned responders.
- Batch/SMS dispatch dry-run UI when an official partner integration is contracted.
- An optional `EMERGENCY_RESPONDER_OVERVIEW` permission if the product team ever approves direct journey monitoring (currently intentionally not permitted).