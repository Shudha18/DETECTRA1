# Women Safety — Part 3: Raise SOS + Emergency Lifecycle (Real Data)

Continuation of `docs/women-safety-part-2-safety-home-emergency-feed.md`. Part 3 makes
the "Raise SOS" flow a real, confirmed, backend-driven emergency action:

- the SOS page performs an explicit confirmation step before creating anything,
- identity and escalation are decided only by the server (no `req.body.userId`),
- the emergency lifecycle (status model, transition enforcement, resolution,
  escalation, audit) is exercised against the existing backend,
- everything stays inside the shared Women Safety dashboard shell.

Scope guard: this part touches ONLY the SOS trigger flow, the current user's SOS
experience and the existing responder-side lifecycle that the backend already
supports. Emergency Contacts, Safe Journeys, GPS infrastructure, fake live tracking,
fake police dispatch, fake emergency notifications and new roles are **not** part of
this part.

---

## 1. Root cause / gap analysis (before)

Read (this session) the existing implementation before changing anything:

- `frontend/src/pages/safety/SOSPage.jsx` — a single-step form that submitted
  immediately on button press, no confirmation, no success state, no active-SOS
  awareness, and a free-text `Source` field. Submitted silently and auto-navigated
  away after 1.2 s with no proof of outcome. Used `<LoadingSpinner size="sm">`, but
  the component's signature is `({ message, small })`.
- `backend/src/routes/emergency.routes.js`, `controllers/emergency.controller.js`,
  `services/emergency.service.js`, `models/EmergencyEvent.js`,
  `utils/validators.js` (`emergencyTriggerSchema`), `utils/constants.js` — the
  backend already had a complete, correct SOS trigger + lifecycle:
  - `POST /api/v1/emergency/trigger` → `authenticate` → `validate(emergencyTriggerSchema)` →
    `triggerEvent(data, req.user, req)`; identity comes only from the JWT session.
  - Service derives `type` (default `SOS`), clamps the timer to 5–120, sets
    `reportedBy = user.id`, `status TRIGGERED`, `priority MEDIUM`, and rejects
    non-user types (`MISSED_CHECK_IN`, `TIMER_EXPIRED`) with 400.
  - Location: `setLocationProvided = data.location && typeof lat === 'number' && typeof lng === 'number'`;
    `shareLocation = Boolean(data.shareLocation && locationProvided)` — an SOS is
    perfectly valid with no location.
  - Auto-type exclusion, `_assertTransition`, `_generateAdvisory`, owner scoping
    (`_isOwnerScoped` for WOMEN_USER), `isManageUser`/`isResponseUser` gates, and the
    `EMERGENCY_STATUS_TRANSITIONS` map are all server-side.
- `backend/seed-safety-demo.js` — intentionally seeds multiple concurrent open SOS
  events for one user; the documented product model allows it (see §8).

Gap: the **UI** was not safe, not honest and not lifecycle-aware. The backend needed
no changes for Part 3.

## 2. SOS creation flow (frontend ↔ backend contract)

The rewritten `SOSPage.jsx` sends exactly:

```
POST /api/v1/emergency/trigger
Authorization: Bearer <jwt>
{ type, description?, source: "SOS Button", timerWindowMinutes,
  anonymous, shareLocation, locationRestricted, location? }
```

- `type` ∈ existing enum only (`SOS | SILENT_SOS | VOICE_SOS | HARASSMENT_REPORT |
  THREAT_REPORT | OTHER`) — from `EVENT_TYPES` in the page, matching
  `EMERGENCY_EVENT_TYPES`.
- `timerWindowMinutes` ∈ `[5,10,15,30,60,120]`, clamped again server-side to 5–120.
- `location` is present **only** when a real browser position was captured and
  `shareLocation` is still on; `shareLocation` is set to
  `Boolean(shareLocation && coords)` so the server cannot be tricked into storing
  something the user did not confirm.
- The response (201) is the serialized event (`_serializeEvent`): `eventId`,
  `status`, `createdAt`, `locationShared`, `timer`, `responder`, `statusHistory`…
- The `Source` free-text field is **removed** (hardcoded to `"SOS Button"`): during an
  emergency the user should not have to type anything that is not essential.

The frontend never decides `priority`, `reportedBy` or `status`; identity is derived
by the server from the authenticated session only (§6).

## 3. Confirmation step (no accidental SOS)

The page runs a `phase` state machine: `form → confirm → submitting → success`.

- The first "Raise SOS" click **does not submit anything**. It may capture a location
  once (see §4) and opens an isolated confirmation dialog:
  - `role="dialog"`, `aria-modal="true"`, `aria-labelledby`; second full-screen layer
    over the normal page, backdrop click **or Escape** or **Cancel** restores the form
    (the dialog never permanently covers the app).
  - Shows the actual values that will be sent (type, timer, anonymous, location note,
    message preview) so the user knows what is shared.
- "Confirm SOS" is the only action that calls `triggerEvent`. It is disabled while
  in flight, shows an inline spinner, and carries an `openingRef` + `submitting` guard
  so double-click / double-tap cannot create duplicate requests (§8).
- On success the user never sees a raw error or auto-navigate; see §9.

## 4. Location handling (honest, never fabricated)

- Captured **once** before the confirm dialog when the "Share current location"
  toggle is on, via `navigator.geolocation.getCurrentPosition` (high accuracy,
  ≤8 s timeout, 30 s max age). A ref guard prevents repeat capture.
- The UI always tells the truth about location:
  - captured → `Location captured (accuracy N m)` + timestamp + rounded coords shown
    to the user, `Last known location captured <time>.` after success;
  - capture rejected/unavailable → **honest** `Location is unavailable. You can still
    raise an SOS without a location.` — no coordinates are fabricated and none are
    stored because the server only stores coordinates when
    `lat`/`lng` are real numbers and `shareLocation` is true;
  - toggle off → `Location will not be shared with this event.`
- There are no maps, no fake tracking, and no claim of live positioning here. The
  backend's existing `LIVE_LOCATION`/`MANUAL_LOCATION` distinction is a Safe Journeys
  concept and is not part of SOS.

## 5. Server-side authorization and identity (no client trust)

Verified unchanged server behavior and pinned it with tests:

- `triggerEvent` requires `PERMISSIONS.EMERGENCY_TRIGGER`; a role without it gets 403.
- `reportedBy = user.id` — a spoofed `req.body.userId`/`reportedBy` is ignored
  (tested at both service and route layers).
- `getEvent`/`listEvents` remain owner-scoped for WOMEN_USER; responders/managers see
  only what their existing role grants. No new broad permissions were added.
- `resolveEvent` is `isManageUser`-only; `assignResponder` is `isManageUser`-only;
  `acknowledgeEvent` requires `isResponseUser || isManageUser`; `areYouSafe` is
  owner-only with `SAFE`/`NEED_HELP` transitions.

## 6. Emergency lifecycle (status model, transitions, resolution, escalation)

The backend was already correct; Part 3 exercises it end-to-end (test §12):

- `SOS` is created `TRIGGERED` with a timer window; the lifecycle follows
  `EMERGENCY_STATUS_TRANSITIONS` (e.g. `TRIGGERED → CONFIRMED/ACKNOWLEDGED/RESPONDING/
  SAFE/ESCALATED/CANCELLED`; `SAFE → RESOLVED`; `RESOLVED`/`CANCELLED` are terminal).
- Resolution stores `resolvedBy`/`resolvedAt`, pushes a `statusHistory` entry and
  audits `EMERGENCY_RESOLVED`. Escalation is transition-checked and audits
  `EMERGENCY_ESCALATED`.
- **"I'm Safe" is intentionally separate from official resolution**: the owner can
  `areYouSafe('SAFE')` (→ `SAFE`) or `markSafe`; only a manager can officially
  `RESOLVED`. A woman user was verified NOT able to officially resolve her own SOS.
- Nothing keeps an SOS active forever because the UI cannot update it: every state
  change goes through the transition map and is recorded in `statusHistory`.

## 7. After-creation user experience (within the shell)

On success the page switches to a `success` state rendered inside
`WomenSafetyPageShell` (sidebar + topbar stay, no fullscreen takeover):

- **Status** badge + human label, **Created** time, **Reference** (`eventId`),
  **Location** honesty line, **Response** state derived only from real returned
  fields (`status`/`responder`) → e.g. `Awaiting authorized responder`,
  `Acknowledged — response in progress`, `Escalated for response`… no fake "Police
  on the way".
- Primary actions: **View Emergency** → existing `/safety/emergency/:eventId` detail
  page (in-shell, reusing the Part 2 responder UI) and **Return to Safety Home**.
- Feed/home integration: the new event is a real backend record, so it appears in the
  Emergency Feed and Safety Home on their normal (real-data) fetch — nothing is
  appended client-side. No WebSockets/polling exist in the codebase, so no "live"
  claim is made.

## 8. Duplicate active SOS prevention (designed to the real model)

- A strict "one open SOS per user" DB rule (e.g. a partial unique index) is **not**
  added, because the documented product model — and the seed — allow concurrent open
  SOS-family events for the same user (`SOS` + `SILENT_SOS` open, a second `SOS`
  raised while the first is still `TRIGGERED`). Enforcing uniqueness at the DB would
  break the model.
- Prevention is therefore layered instead:
  1. **Frontend active-SOS notice**: on mount the page calls the real
     `GET /emergency` (owner-scoped) and, if an open `SOS`-family event
     (`SOS/SILENT_SOS/VOICE_SOS` in `TRIGGERED/CONFIRMED/ACKNOWLEDGED/RESPONDING/
     ESCALATED`) exists, shows **"You already have an active SOS."** with
     **View Active SOS** and **Return to Safety Home**, plus an explicit
     plain-language opt-in to raise another anyway. A failed check never blocks a
     genuine emergency (the form still renders).
  2. **Submission lockout**: `submitting` + `openingRef` guards make a double click
     incapable of firing two requests.
  3. **Server rate-limiting / audit** already exist as the remaining backstop; a
     duplicate creation is a valid record under the model, not an error.

## 9. Error handling (no internals leaked)

- All request failures run through `describeApiError` (shared helper) with a humane
  fallback: `Unable to raise SOS. Please try again.` — never a 500 stack trace,
  MongoDB error, JWT internals or Firebase internals.
- Tested via the route contract suite: 401 unauthenticated, 400 malformed location
  /bad type /bad timer (validator rejects **before** the service runs — asserted with
  `not.toHaveBeenCalled()`), 403 role/owner/manager denials.
- An active-SOS check failure silently degrades to "show the form" so a backend hiccup
  cannot block an emergency.

## 10. Responder visibility and actions (existing scopes only)

No responder code was changed. The existing response board and `EmergencyDetailPage`
actions (acknowledge, assign, escalate, resolve, priority override, share-location
authorization) were verified to be server-permissioned, transition-checked and
owner/manager-scoped. Assigned tests confirm: a responder can acknowledge; managers
resolve; a resolved event cannot be escalated; unauthorized roles cannot create or
resolve. No broad access to unrelated cases/users was added.

## 11. Audit logging

The existing `SECURITY_EVENTS` surface is reused — `EMERGENCY_CREATED`,
`SOS_TRIGGERED`/`SILENT_SOS_TRIGGERED`/`VOICE_SOS_TRIGGERED`, `LOCATION_SHARED` (only
when a real location was shared), `EMERGENCY_ACKNOWLEDGED`, `EMERGENCY_ASSIGNED`,
`EMERGENCY_ESCALATED`, `EMERGENCY_RESOLVED`, `EMERGENCY_CANCELLED`. Logs are emitted
once per state change (fire-and-forget `indexEmergency` catches are unrelated). A new
test asserts audit payloads never contain raw coordinates, passwords or tokens.

## 12. Security tests added

`backend/__tests__/emergency.service.test.js` — new describe block
`Part 3: SOS raising + emergency lifecycle`:

- WOMEN_USER creates own SOS; spoofed `userId`/`reportedBy` are ignored (server binds
  to the session user)
- malformed location is never stored and never audited as `LOCATION_SHARED`
- `MISSED_CHECK_IN` is not user-raiseable → 400
- audit payloads contain no coordinates/passwords/tokens
- WOMEN_USER cannot officially resolve her own SOS → 403
- WOMEN_USER cannot assign a responder → 403
- full lifecycle `SOS → ACKNOWLEDGED → SAFE → RESOLVED` records
  `resolvedBy`/`resolvedAt` + `EMERGENCY_RESOLVED` audit
- escalating a resolved emergency → 400 (invalid transition)

`backend/__tests__/emergency.route.contract.test.js` — new describe block
`Part 3: SOS raising + emergency lifecycle HTTP contract`:

- malformed (out-of-range) latitude on trigger → 400 before the service runs
- client-supplied `userId` cannot hijack identity → 201 with server-bound reporter
- WOMEN_USER resolve attempt → 403 passed through
- SAFETY_RESPONDER acknowledges a triggered SOS → 200

## 13. Files changed

| File | Change |
| --- | --- |
| `frontend/src/pages/safety/SOSPage.jsx` | rewritten: confirmation step, active-SOS guard, honest location, success state, `LoadingSpinner small`, `describeApiError`, in-shell layout |
| `backend/__tests__/emergency.service.test.js` | +8 Part 3 lifecycle/security tests |
| `backend/__tests__/emergency.route.contract.test.js` | +4 Part 3 HTTP-contract tests |

No backend source files were modified for Part 3; the server already enforced every
rule the UI now relies on. (`backend/src/utils/validators.js` carries unrelated
pre-existing document-tags/password diffs from earlier parts — untouched here.)

## 14. Verification

- Backend full suite: `npm test` → **21 suites / 812 tests pass** (incl. the 12 new
  Part 3 tests).
- Frontend build: `CI=true npm run build` → compiled successfully (ESLint clean).
- Frontend unit tests: `CI=true npx react-scripts test --watchAll=false` → pass.
- `npx eslint frontend/src/pages/safety/SOSPage.jsx` → no diagnostics.
- Dashboard-shell regression (code-level): the SOS page stays inside
  `WomenSafetyPageShell`; the confirm dialog is a layered overlay that closes on
  Cancel/Escape/backdrop and never replaces the page; browser back leaves the shell
  normally; no second sidebar; no horizontal overflow.
- **Browser click-through testing unavailable in this environment** — no browser
  automation is configured, so actual UI click-through was not performed here.

## 15. Out of scope / deferred

- Emergency Contacts feature, Safe Journeys feature, GPS infrastructure, fake live
  tracking, fake police dispatch, fake emergency notifications, external
  emergency-service integration — none of these exist; nothing was faked to suggest
  they do.
- Escalation **integration** to courts/police is not implemented (the `escalate`
  action is a permission-scoped, status-aware, audited lifecycle transition only).
- Real-time push/WebSockets/polling — not present in the codebase; "freshness" comes
  from explicit refresh, same as Parts 1–2.