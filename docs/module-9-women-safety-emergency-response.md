# Module 9 — Women Safety & Emergency Response System

Status: implemented, tested (backend jest 355/355, live smoke 69/69, frontend build green)

## 1. Goal

Give a survivor a first-class, privacy-first emergency channel and give the safety
chain a full response pipeline — while **reusing** the platform's existing case,
document, evidence, workflow, audit and AI services rather than building a parallel
stack. The server always remains the authority: the client can never pick a status,
a priority or a reporter, and identity is compartmentalized by design.

## 2. What was added / changed

### 2.1 Emergency event lifecycle (backend-enforced)
- New permissions under `PERMISSIONS`: `safety.emergency_trigger`,
  `safety.emergency_contacts`, `safety.journey_track`, `safety.emergency_view`,
  `safety.emergency_respond`, `safety.emergency_manage`, `safety.emergency_analyze`
  (alongside the existing `safety.view` / `safety.respond`).
- `EmergencyEvent` model with `eventId` (`EMG-...`), `type`, `status`, `priority`,
  `description`, `source` (`APP`/`CALL`/`SMS_URL`/`VOICE`/`SYSTEM`/`OTHER`),
  `reportedBy`, `location` (`{lat,lng,accuracy,address,capturedAt}`),
  `locationShared` / `locationSharedAt` / `locationStoppedAt`, a safety `timer`
  (`windowMinutes` 5–120, clamp, default 30; `startedAt`, `expiresAt`,
  `lastCheckInAt`, `expectedCheckInAt`), `responder`, `aiAdvisory`, and recorded
  `statusHistory` / `overrideHistory`.
- Event types: `SOS`, `SILENT_SOS`, `VOICE_SOS`, `TIMER_EXPIRED`,
  `MISSED_CHECK_IN`, `THREAT_REPORT`, `HARASSMENT_REPORT`, `OTHER`.
- `EMERGENCY_STATUS_TRANSITIONS` is the single curated transition map
  (`TRIGGERED → CONFIRMED/ACKNOWLEDGED/RESPONDING/SAFE/ESCALATED/CANCELLED`, …,
  `SAFE → RESOLVED/…`, `ESCALATED → SAFE/RESPONDING/CANCELLED`). Notably
  **`RESOLVED` is only reachable from `SAFE`** — a response can only be closed after
  the survivor has confirmed they are safe. The old Workflow page bug (a submit
  throwing a generic 500 instead of returning the instance with the computed next
  step) is fixed and regression-tested (see docs from Module 7).

### 2.2 Server-side authority
- `priority` is derived and derived only. `triggerEvent` ignores any client-supplied
  priority; events start at `MEDIUM`. The AI advisory produces a
  `recommendedPriority` narrative (`_generateAdvisoryText` — threat-word signals,
  message-length, history, daily frequency) but a recommendation is **never** applied
  automatically; only a manage user's explicit override changes the priority, is
  capped by the rank ordering `LOW < MEDIUM < HIGH < CRITICAL`, and is audited as
  `SAFETY_OVERRIDE`, carrying `aiSuggested: <prior recommendedPriority>`.
- `reportedBy` is always `req.user.id`. Assignment validates the candidate exists and
  is active and has one of `[SAFETY_RESPONDER, SENIOR_OFFICER, SUPER_OFFICER,
  SUPER_ADMIN]`; otherwise a `400` with the candidate (`r-good`) and a reason.
- Timer / check-in windows are clamped server-side (`5–120` minutes).

### 2.3 Automatic case + workflow (reusing Modules 3/7)
- On `SOS`, `SILENT_SOS`, `VOICE_SOS` (and `OTHER`), a case is automatically created,
  immediately put `OPEN` (via `caseService.updateCase`, system actor
  `000000000000000000000001`, `role: SUPER_ADMIN`), and a workflow instance is started
  and submitted: `startWorkflow({ entityType:'CASE', entityId })` then
  `performAction(instance._id,'SUBMIT',{ notes }, systemActor(), req)`.
- `THREAT_REPORT` / `HARASSMENT_REPORT` intentionally never auto-create a case; they
  stay as a survivorship record in the emergency feed.
- Everything is audited: `EMERGENCY_CREATED`, `SOS_TRIGGERED`,
  `SILENT_SOS_TRIGGERED`, `VOICE_SOS_TRIGGERED`, `EMERGENCY_CASE_CREATED` (details use
  `emergencyEventId`), plus `AI_EMERGENCY_ANALYSIS` (model
  `EMERGENCY_ADVISORY-RULE-V1`).

### 2.4 Survivor privacy model
- **Owner scoping**: a `WOMEN_USER` can only ever see/act on their own events
  (`listEvents` filters `reportedBy: user.id`; any other event returns 403
  "You can only view your own emergency reports.").
- **Anonymization**: for non-owners, an anonymous `SILENT_SOS` serializes as
  `reportedBy: { anonymized: true }` and `location: null`. The reporting survivor
  always sees their own identity. Investigators/court actors see the event manifest
  and status but never the location; the responder chain sees location only once
  `locationShared` is true, and that read is audited `LOCATION_ACCESSED`.
- `shareLocation` / `stopLocationShare` (`/emergency/:eventId/location` and
  `/stop-location`) record `LOCATION_SHARED` / `LOCATION_STOPPED`;
  `locationShared` is serialized rather than raw coordinates for non-owners until
  shared.
- `patterns` (manage) returns **aggregates only** — counts and proportions per type,
  per status, per hour-of-day, and trend deltas — computed from owner-scoped,
  manage-scoped (`SAFETY_RESPONDER` + seniors) and oversight-scoped views, with the
  note "Identities are never exposed."

### 2.5 Response actions
- `acknowledgeEvent` (`EMERGENCY_ACKNOWLEDGED`), `assignResponder` (role-restricted,
  above, `EMERGENCY_ASSIGNED`), `escalate` (requires a reason,
  `EMERGENCY_ESCALATED`), and `resolve` (`EMERGENCY_RESOLVED`) are gated on
  `safety.emergency_respond` / `safety.emergency_manage`. `SAFETY_RESPONDER` holds
  manage rights in the emergency domain (it is a manage user) and can resolve.
- `markSafe` / survivor "I am safe" (`areYouSafe`) transitions to `SAFE` (audited,
  deliberately **not** `EMERGENCY_RESOLVED`); `NEED_HELP` re-escalates.
- `generateAdvisory` (`safety.emergency_analyze`) regenerates the advisory only.

### 2.6 Automated safety evaluations
- `GET /emergency/evaluate` (manage) walks expired safety timers and missed journey
  check-ins, raising `TIMER_EXPIRED` / `MISSED_CHECK_IN` events, auto-escalating the
  linked event and auditing each move. This is triggered lazily on every
  `listEvents` too, so the feed is always current.

### 2.7 Emergency contacts & safe journeys
- `EmergencyContact` (survivor-scoped): unique primary, single-primary enforced by a
  transaction when a new primary is set, `consentToShareInEmergency`, IDOR-safe
  (a senior cannot read a survivor's contact roster), `EMERGENCY_CONTACT_ADDED /
  UPDATED / REMOVED` audits.
- `SafeJourney` (survivor-scoped): start with `checkInIntervalMinutes`, check-in,
  complete, abort; a missed check-in enters `MISSED_CHECK_IN`, creates a
  `MISSED_CHECK_IN` event and auto-escalates the owner's active emergency — `+90`-day
  journeys are refused. Responders get read-only access to *their assigned* survivor's
  journeys; other responders get 403. Audited `JOURNEY_STARTED`, `JOURNEY_CHECKED_IN`.

### 2.8 Evidence reuse
- `POST /emergency/:eventId/evidence` requires a real file (`400 "A file is required
  to register evidence."`), auto-links to the emergency's case when one exists, and
  goes through the existing `evidenceService.registerEvidence` (MIME/extension/type
  allow-list; identical bytes content-deduped → `409` duplicate). List evidence is
  gated on `safety.emergency_view`.

### 2.9 Router / controller wiring
- `emergency.routes.js`, `emergencyContacts.routes.js`, `safeJourneys.routes.js`
  mounted under `/emergency`, `/emergency-contacts`, `/safe-journeys` in `routes/index`
  with the `rbac` permission guards and `requestId`/rate-limit/JSON middleware.
  Correct verb contract (regression-covered): `GET /emergency/evaluate`,
  `POST /emergency/:eventId/stop-location`, `PUT /emergency-contacts/:contactId`.
- `safety.controller.js` keeps the legacy `/safety/*` endpoints delegating to the
  same services, so nothing that consumed `safety.service.js` breaks.

### 2.10 Frontend
- `frontend/src/services/emergency.service.js` — typed client for all three route
  groups including multipart evidence.
- Pages under `frontend/src/pages/safety/`: `SOSPage` (trigger form with type,
  anonymous `SILENT_SOS`, optional description/location/share, timer window),
  `EmergencyFeedPage` (list, filters, pagination, "Run evaluation"), 
  `EmergencyDetailPage` (role-aware actions + AI advisory + status history +
  evidence upload), `EmergencyContactsPage`, `SafeJourneysPage`.
- Routes wired in `AppRoutes.jsx` (`/safety`, `/safety/sos`,
  `/safety/emergency/:eventId`, `/safety/contacts`, `/safety/journeys`) and the
  sidebar Safety section, each guarded by the matching `safety.*` permission
  (403 → existing `/forbidden` flow).

## 3. Files touched
- Backend: `src/utils/constants.js` (perms, roles, emergency constants +
  transitions), `src/models/{EmergencyEvent,EmergencyContact,SafeJourney}.js`,
  `src/models/index.js`, `src/utils/validators.js`, `src/services/emergency.service.js`,
  `src/controllers/emergency.controller.js`, `src/controllers/safety.controller.js`,
  `src/routes/{emergency,emergencyContacts,safeJourneys,safety,index}.js`.
- Reused as-is: `case.service`, `workflow.service`, `evidence.service`, `auth.service`
  (ORM registration whitelist), `audit.service` (tamper-evident chain), `rbac`, AI.
- Backend smoke: `backend/smoke.security-women.js` (port 5301).
- Frontend: `src/services/emergency.service.js` (new),
  `src/pages/safety/{SOSPage,EmergencyFeedPage,EmergencyDetailPage,
  EmergencyContactsPage,SafeJourneysPage}.jsx` (new), `src/routes/AppRoutes.jsx`,
  `src/components/common/Sidebar.jsx`.

## 4. Verification
- Backend jest: **355 passed / 355** (13 suites). New: `emergency.route.contract.test.js`
  + `emergency.service.test.js` (**34 cases**) covering the transition map, server-side
  priority, case/workflow auto-creation, advisory cautionary board, owner scoping/
  IDOR, anonymization (`{anonymized:true}` + `location:null`), responder location
  access, evidence file-required, contact single-primary, journey lifecycle.
- Frontend `npm run build` (`CI=true`): green.
- Live smoke `node smoke.security-women.js` against real MongoDB on :5301:
  **69/69**, run twice — trigger → auto case+workflow+advisory, ignored client
  priority, court-403 on trigger/assign, anonymous `SILENT_SOS` privacy, owner
  scoping, acknowledge/assign/escalate/`are-you-safe` SAFE + NEED_HELP, resolve-only-
  from-SAFE (survivor 403; senior resolves), location share/access/stop, contacts
  (single-primary move, senior 403, update/remove), journeys (check-in/complete,
  responder IDOR 403), missed check-in auto-escalation, manage evaluate, owner-vs-
  managed patterns, evidence no-file 400 + upload + list, and audit-chain
  integrity **valid** at the end. Like `smoke.security.js`, it resets the audit
  chain at start so it always runs against a known-valid chain; everything else is
  scoped to throwaway records.

## 5. Known limitations
- Always-on voice capture for `VOICE_SOS` is **out of scope by design**; the backend
  trigger exists so a future always-on client can call it.
- The AI advisory is heuristic (static threat lexicon + message statistics), not an LLM;
  a human manage override is always required before it changes priority.
- Break-glass (Module 8) does not grant emergency powers; the survivor-privacy model
  is deliberately stronger for `WOMEN_USER` than for any escalation path.