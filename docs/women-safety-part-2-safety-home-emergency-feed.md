# Women Safety — Part 2: Safety Home + Emergency Feed (Real Data)

Continuation of `docs/women-safety-part-1-layout-routing-audit.md`. Part 2 turns the
two primary Women Safety screens into real, backend-driven views with no fabricated
records, no real-time claims, and the server as the only authority over scope.

Scope guard: this part touches ONLY the Safety Home and the Emergency Feed. The
Emergency Contacts feature, the Safe Journeys feature (start/check-in/unsafe) and the
SOS trigger flow are NOT re-implemented here; they remain navigation targets.

---

## 1. Safety Home (`/safety`, `/safety/hub`)

File: `frontend/src/pages/safety/SafetyDashboard.jsx`

The page now loads four real, role-scoped API calls (all through
`src/services/emergency.service.js`):

| API                 | Purpose                                   |
| ------------------- | ----------------------------------------- |
| `GET /emergency`    | primary feed — events + live pagination   |
| `GET /emergency/patterns` | aggregate stats for the header scope |
| `GET /safe-journeys` | active Safe Journey summary (owner-scoped)|
| `GET /emergency-contacts` | contact summary (owner-scoped)     |

Loading model: `listEvents` is the primary fetch. Secondary calls run through
`Promise.allSettled` so a role-appropriate 403/empty (e.g. a responder has no
`journey_track`, a responder's contact list is their own) never breaks the page. A
request-sequence ref discards stale responses so a slow refresh can never overwrite a
newer one.

Sections rendered from derived real state:

- **Safety Status banner** (text + icon + color, never color-only). Priority order,
  all derived from actual events/journeys and matching the backend lifecycle:
  1. `SOS ACTIVE` — open SOS-type event (`SOS` / `SILENT_SOS` / `VOICE_SOS`)
  2. `ATTENTION REQUIRED` — open non-SOS event (`TRIGGERED`/`CONFIRMED`/`ESCALATED`)
     or a journey in `USER_FEELS_UNSAFE`/`MISSED_CHECK_IN`
  3. `RESPONSE IN PROGRESS` — `ACKNOWLEDGED`/`RESPONDING`
  4. `ACTIVE SAFE JOURNEY` — a journey in `ACTIVE`/`ON_TRACK`/`DELAYED`/`CHECKED_IN`
  5. `YOU ARE SAFE` — nothing pending
- **Active Emergency card** — most recent open event with type, status, priority and
  the response state derived from real fields only (`assignedResponder`,
  `acknowledgedBy/At`, `escalatedAt/Level`) → "Awaiting response" otherwise. Location
  is only ever rendered from what the API returned (`location.address` /
  `locationSummary`); the API already redacts unauthorized locations server-side.
  Honest empty state → "Raise SOS" button (permission-gated).
- **Active Safe Journey card** — owner data only (WOMEN_USER; the API pins
  `userId`). `locationMode` is labelled truthfully: `LIVE_LOCATION` →
  "Live location tracking active" vs `MANUAL_LOCATION` → "Manual destination — no
  live tracking". Never mislabelled.
- **Recent Safety Events** — up to 5 latest events, each linking to the existing
  in-layout detail route. Shows real backend total.
- **Emergency Contacts summary** — configured count + primary contact (name/phone/
  relationship), links to `/safety/contacts`. Empty state is honest.
- **Quick Safety Actions** — the original 4 tiles, permission-filtered, unchanged
  targets (`/safety/emergency`, `/safety/sos`, `/safety/contacts`, `/safety/journeys`).

Refresh: header "Refresh" button (no full page reload; disabled while in flight,
aria-labelled, spinner while refreshing), plus a "Last refreshed" timestamp. On any
primary-fetch failure the page shows the shared `SafetyPanelState` error panel with a
working Retry — never a blank screen.

No real-time infrastructure exists in this codebase, so the page does not claim
"live". Freshness comes from explicit refresh only.

## 2. Emergency Feed (`/safety/emergency`)

File: `frontend/src/pages/safety/EmergencyFeedPage.jsx`

- **Backend-driven filters.** The old client-side `Active/Resolved/Cancelled` chips
  are removed. Filters are now sent to the server (`GET /emergency?status=&type=`)
  which already supports both params and owner-scopes the query for survivors. Two
  selects: status (the full lifecycle: `TRIGGERED`, `CONFIRMED`, `ACKNOWLEDGED`,
  `RESPONDING`, `SAFE`, `RESOLVED`, `CANCELLED`, `ESCALATED`) and type (`SOS`,
  `SILENT_SOS`, `VOICE_SOS`, `TIMER_EXPIRED`, `MISSED_CHECK_IN`, `THREAT_REPORT`,
  `HARASSMENT_REPORT`, `OTHER`), both defaulting to "All". "Clear filters" resets.
- **Real counts from the server** (`pagination.total`), not the length of the
  client-filtered array.
- **Duplicate-request guard.** A request-sequence ref (`seqRef`) plus `hasLoaded`
  tracking means a refresh/filter/pagination change supersedes any in-flight request;
  stale responses are ignored. Refresh cannot double-fire.
- **Honest states.** Distinct: initial load spinner; filter-empty message (`No
  emergency events match the selected filters.`) vs true-empty (`No emergency events
  yet...`); full-page error panel on first failure and an inline retry banner if a
  later refresh/filter fails while data is on screen.
- **Refresh button** (aria-labelled, spinner, disabled while loading) + "Updated Xs
  ago". `Evaluate timers` action is preserved for
  `safety.emergency_manage`/`safety.emergency_respond` roles only (lazy, best-effort).
- **Card fields are only real stored fields**: type, status, priority, description,
  anonymous flag, `locationShared`, and location text only when present in the API
  payload. Response state derived from real responder fields (same rules as Safety
  Home). Pagination preserved.
- **Authorization never happens on the client.** Every event a role-can-see decision
  is made by the backend; the UI just renders what it is authorized to receive (the
  axios helper still auto-redirects 401→/login, 403→/forbidden).

## 3. Tests added (server is the only authority)

`backend/__tests__/emergency.service.test.js` — new describe block
`Part 2: Safety Home + Emergency Feed data contracts`:

- WOMEN_USER feed list pinned to own id AND forwards `status`/`type` filters
- honest empty feed (`events: []`, `total: 0`)
- getEvent IDOR: WOMEN_USER cannot open another user's event → 403
- SAFETY_RESPONDER board list is not pinned to caller
- patterns scope: `own` for survivors, `managed` for response managers
- WOMEN_USER journey summary pinned to own `userId`
- `evaluateTimers` idempotency: journeys already linked to an emergency are excluded
  (`emergencyEventId: null` guard) — refresh/re-evaluation cannot duplicate records

`backend/__tests__/emergency.route.contract.test.js` — new describe block
`Part 2: Safety Home + Emergency Feed HTTP contract`:

- `status`/`type`/`page`/`limit` query params forwarded to the service
- empty feed returns a real 200 success with an empty array
- SAFETY_RESPONDER authorized response-board feed
- WOMEN_USER opening another user's event → 403 passed through from the server

## 4. Verification

- Backend: `npm test` → 21 suites / 800 tests pass (incl. the 12 new Part 2 tests).
- Frontend: `npm run build` (CI=true) → compiled successfully (ESLint clean).
- Frontend unit tests: `CI=true npx react-scripts test --watchAll=false` → pass.
- Layout: both pages keep the shared `WomenSafetyPageShell` inside the dashboard
  `Layout`, so the sidebar, header, and mobile navigation are untouched (Part 1
  intent preserved).

## 5. Explicitly out of scope (Part 3+)

- Emergency Contacts feature (contacts CRUD UI)
- Safe Journeys feature (start/check-in/unsafe/complete)
- SOS trigger backend flow
- Real-time push / WebSockets / polling / Firebase
- Fake data of any kind (responder roster, police integration, heartbeat timers)