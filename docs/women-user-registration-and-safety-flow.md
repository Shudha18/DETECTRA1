# Module 11 — WOMEN USER REGISTRATION, SAFE JOURNEY & SAFETY OFFICER ESCALATION

**Classification legend:** `PASS` · `PARTIAL` · `REQUIRES CONFIGURATION` · `NOT IMPLEMENTED` · `NOT TESTED`

**Scope:** One-time Woman registration, profile self-service, journey start/destination fidelity,
categorized I-FEEL-UNSAFE reporting, and Safety Responder → law-enforcement/legal escalation, all
built with **minimum-necessary changes** on top of the existing Detectra Women Safety module
(Parts 1–10). Exactly 11 roles and the existing RBAC matrix are preserved.

---

## 1. Environment Honesty (inviolate)

- **Identity is always server-derived.** The woman, the reporter, the escalator are never taken
  from the client. `reportedBy`/`womanRef`/`escalatedBy` come from the authenticated context.
- **No fake OTP / SMS / call / push.** Phone verification is surfaced as **REQUIRES
  CONFIGURATION** in the UI; nothing is claimed.
- **No fake GPS.** A journey **must** start from the traveler's live device location; a
  typed/manual starting point is rejected with a 400. The server stamps
  `source.mode = LIVE_LOCATION` so the mode cannot be forged at the boundary. Destination may be
  LIVE or MANUAL and the chosen mode is stored verbatim.
- **I FEEL UNSAFE ≠ SOS.** It raises a categorized `USER_FEELS_UNSAFE` state + one linked
  `THREAT_REPORT` event (enum `FEEL_UNSAFE_REASONS`, e.g. `FOLLOWED`, `RECEIVED_THREATS`). It is
  never dressed up as an SOS.
- **Escalations are internal hand-off records**, wording is *"queued for law-enforcement / legal
  follow-up"* — never *"police have been notified"*.
- **An escalation NEVER creates an investigation case**; it only copies an existing
  `caseCreatedId` for continuity (linkCase remains the single explicit path).
- **No auto-case** from SOS / unsafe / missed check-in. Verified against an unchanged case
  baseline.
- **Notifications** remain an in-app queue for authorized responders; a real provider is
  **NOT IMPLEMENTED** (honestly labelled).
- Real data is used; test records are removed at teardown; audit logs are preserved so the hash
  chain stays valid.

---

## 2. What Was Changed (backend)

### 2.1 `src/utils/constants.js`
- `FEEL_UNSAFE_REASONS` — controlled enum: `UNSPECIFIED` (default), `FOLLOWED`, `RECEIVED_THREATS`,
  `INTRUDED_PERSONAL_SPACE`, `DRIVER_BEHAVIOR`, `DANGEROUS_ENVIRONMENT`, `HEALTH_EMERGENCY`, `OTHER`.
- `SAFETY_ESCALATION_TARGETS` — `POLICE | LEGAL_OFFICER | BOTH`.
- `SAFETY_ESCALATION_STATUSES` — `PENDING | COMPLETED | CANCELLED` with a
  `SAFETY_ESCALATION_STATUS_TRANSITIONS` map (resolve/cancel only from PENDING).
- New security events registered with category + severity:
  `POLICE_ESCALATION_CREATED`, `LEGAL_ESCALATION_CREATED`, `SAFETY_ESCALATION_COMPLETED`,
  `SAFETY_ESCALATION_CANCELLED`, `SAFETY_ESCALATION_VIEWED`.
- `SAFE_JOURNEY_LOCATION_MODES` (LIVE/MANUAL) extended semantics for the destination.

### 2.2 `src/utils/validators.js`
- `journeyUnsafeSchema` accepts `reasonCategory ∈ FEEL_UNSAFE_REASONS` (optional; default
  UNSPECIFIED server-side).
- `journeyStartSchema` validates `locationMode`, `source.*`, `destinationLocation.*` incl. mode.
- `safetyEscalation*` schemas: create (sourceEventId, target ∈ enum, reason 10–2000 chars,
  urgency ∈ `EMERGENCY_PRIORITIES`, summary, includeLocation/includeWomanInfo booleans), param,
  action (note ≤ 1000).
- `registerSchema` already allowed optional role/phone; phone length 7–40 enforced.

### 2.3 `src/models/SafeJourney.js`
- New field `unsafeReasonCategory` (enum `FEEL_UNSAFE_REASONS`, default UNSPECIFIED).
- `destinationLocation.mode` maintained; `source.mode` standardized.

### 2.4 `src/models/SafetyEscalation.js` (new)
- `escalationId` (uuid, unique), `sourceEventId`, `sourceEventObjectId`,
  `sourceJourneyObjectId`, `womanRef`, `target`, `status`, `reason`, `urgency` (default HIGH),
  `summary`, `womanSnapshot {name, phone, email}` (minimal necessary), `location {lat,lng,address,
  accuracy,mode,capturedAt}`, `linkedCaseId` (copy-only), `escalatedBy/resolvedBy/cancelledBy`
  + timestamps + notes, `statusHistory[]`. Indexes on escalationId (unique), status+createdAt,
  target+status.

### 2.5 `src/services/auth.service.js`
- `register`: a public self-registration is **always** `WOMEN_USER`. Requesting any elevated role
  is rejected `403` (provisioned by administrator only). Optional `phone` stored. Audits
  `USER_CREATED` with `{email, role, method:'register'}`.
- `updateProfile`: strips `role/permissions/isActive/password/firebaseUid` before write; audits
  `USER_UPDATED` with a per-field `{before, after}` diff over `name,email,phone,department,
  badgeNumber`; nothing is logged when nothing real changed.

### 2.6 `src/services/emergency.service.js` — journeys & unsafe
- `startJourney`: **live source required** (`400` if missing) — manual start rejected; source
  mode stamped `LIVE_LOCATION`; destination mode preserved verbatim; `JOURNEY_STARTED` audit
  includes `locationMode`/`destinationMode`/`sourceMode`/`accuracy`.
- `reportUnsafe`: category normalized to enum (default UNSPECIFIED), stored on the journey,
  reflected in the event description label; single linked `THREAT_REPORT` (repeat-safe);
  `JOURNEY_FEELS_UNSAFE` audit includes `reasonCategory`.

### 2.7 `src/services/safetyEscalation.service.js` (new)
- Create: `_canCreate` = SAFETY_RESPONDER | SUPER_ADMIN; source event lookup (populated
  `reportedBy`); enum target/urgency; **pending-duplicate guard** (same event+target+PENDING →
  409); anonymous reports are never de-anonymized (`womanSnapshot: null`, `womanRef` unset);
  location copied only when `includeLocation !== false` and only a single most-recent shared/journey
  point (never the full history); `linkedCaseId` copies `caseCreatedId` only.
- List: role-scoped — LEGAL_OFFICER forced to `target ∈ {LEGAL_OFFICER, BOTH}`; SAFETY_* full.
- GetOne: `_canView`; audits `SAFETY_ESCALATION_VIEWED` only after access granted.
- Resolve/Cancel: transition-guarded from PENDING; `_canResolve` lets SAFETY_* resolve any,
  LEGAL only legal/both; cancel is SAFETY_* only. Lifecycle audits emitted with actor role.

### 2.8 Routes (`src/routes/safetyEscalations.routes.js`, mounted at `/safety-escalations`)
- `POST /` SAFETY_RESPONDER,SUPER_ADMIN · `GET /` SAFETY_RESPONDER,LEGAL_OFFICER,SUPER_ADMIN ·
  `GET /:escalationId` same · `POST /:escalationId/resolve`
  SAFETY_RESPONDER,LEGAL_OFFICER,SUPER_ADMIN · `POST /:escalationId/cancel`
  SAFETY_RESPONDER,SUPER_ADMIN.
- **Route-scoped `requireRole` grants** — the RBAC matrix is unchanged; no new roles; every
  non-listed role (WOMEN_USER, COURT_USER, AUDITOR, READ_ONLY_OFFICER, investigation roles)
  receives 403. Mounted in `src/routes/index.js`.

---

## 3. What Was Changed (frontend)

| File | Change |
|---|---|
| `pages/auth/RegisterPage.jsx` | Dedicated Women registration: Full Name, Email, Mobile (optional), Password + Confirm. Sends `{name,email,password,phone}` (never a role). Navigates to `/women/dashboard`. Honest OTP note + privacy note. |
| `pages/safety/WomenProfilePage.jsx` (new) | View/edit name/email/phone via `authService.getProfile/updateProfile`; account status; privacy/audit notes. Gated `/women/profile` (WOMEN_ROLES). |
| `pages/safety/SafeJourneysPage.jsx` | Always-live start (GPS required, capture failure blocks submit); `destinationMode` selector; start/destination chips ("Start: Live", "Destination: Manual/Live"); categorized `I FEEL UNSAFE` dialog (`unsafeCategory` + reason → `{reason, reasonCategory}`). |
| `pages/dashboards/WomenUserDashboard.jsx` | Same live-start + destination-mode + categorized unsafe modal; "Ride in progress" copy shows live start; "My profile" link. |
| `pages/safety/EscalationsPage.jsx` (new) | Status/target filters; resolve (SAFETY_*/LEGAL/SUPER_ADMIN) + cancel (SAFETY_RESPONDER/SUPER_ADMIN); anonymous-safe list; no "notified" claims. Gated `/safety/escalations`. |
| `pages/dashboards/SafetyResponderDashboard.jsx` | "Safety Escalations" panel + create-escalation modal (target/urgency/reason/summary/includeLocation/includeWomanInfo) bound to a selected event. |
| `pages/dashboards/LegalOfficerDashboard.jsx` | Quick Action "Safety Escalations" (scoped legal view); quick-action filter now considers permission gates. |
| `routes/AppRoutes.jsx` | Added `/women/profile` (WOMEN_ROLES) and `/safety/escalations` (SUPER_ADMIN, SAFETY_RESPONDER, LEGAL_OFFICER). |
| `services/escalation.service.js` (new) | create/list/get/resolve/cancel client. |
| `services/emergency.service.js` | `reportUnsafe(journeyId, {reason, reasonCategory})`. |

---

## 4. Audit Events (new)

| Event | Emitted when | Category | Severity |
|---|---|---|---|
| `POLICE_ESCALATION_CREATED` | create with target POLICE or BOTH | EMERGENCY | HIGH |
| `LEGAL_ESCALATION_CREATED` | create with target LEGAL_OFFICER or BOTH | EMERGENCY | HIGH |
| `SAFETY_ESCALATION_COMPLETED` | resolve | EMERGENCY | HIGH |
| `SAFETY_ESCALATION_CANCELLED` | cancel | EMERGENCY | HIGH |
| `SAFETY_ESCALATION_VIEWED` | getOne granted | EMERGENCY | INFO |
| `USER_UPDATED` (existing) | self-profile change, per-field diff | — | — |
| `JOURNEY_STARTED` / `JOURNEY_FEELS_UNSAFE` (existing) | journey start / unsafe with category | — | — |

Denied escalation access is already covered by the existing `UNAUTHORIZED_ACCESS_ATTEMPT` audit
path in the RBAC middleware.

---

## 5. Security & Privacy Properties

- **Identity:** `womanRef`/`womanSnapshot` derive from the source event's `reportedBy`; the
  client can never attach a different woman or escalate as someone else.
- **Anonymity:** anonymous reports stay anonymous in escalations.
- **Least privilege / min-necessary:** `womanSnapshot` carries only name/phone/email; location
  forwards only a single most-recent point (shared location or journey source/check-in).
- **No auto-case:** guarded and verified.
- **RBAC:** exactly 11 roles; escalation access is route-scoped `requireRole`; matrix unchanged.
- **Audit:** every lifecycle + view is hashed into the tamper-evident chain.

---

## 6. Test Evidence

| Suite | Result |
|---|---|
| Backend `jest` — new `women-registration-and-escalations.test.js` | **24/24 PASS** (registration clamp + phone + 403; profile update diff + spoof-strip; escalation create RBAC/anon/duplicate/location/case-copy; list scoping; view audit; resolve/cancel transitions; constants) |
| Backend `jest` — full suite | **22 suites / 894 tests PASS** (870 pre-existing + 24 new; no regressions) |
| Live real-data harness `smoke.part11-women-self-service.js` | **42/42 PASS** against live dev Atlas: register (role clamp/phone/409/403), profile spoof-strip + USER_UPDATED, journey live-start/manual-reject/destination-verbatim/unsafe-category, escalations (create, duplicate 409, legal scoping, view/resolve/cancel RBAC, lifecycle audits, chain integrity `valid=true`), full cleanup verified (0 rows) |
| Frontend `CI=true npm run build` | **PASS** |

No smoke.security harness was run (it wipes audit tables); jest teardown "worker did not exit
gracefully" is a known benign notice.

---

## 7. Verification Checklist

1. Register always → WOMEN_USER; elevated role 403 — **PASS**
2. Optional phone stored; duplicate email 409 — **PASS**
3. updateProfile strips role/permissions/isActive/password; diff audit `USER_UPDATED` — **PASS**
4. Journey start requires live source; manual start 400 — **PASS**
5. source mode stamped LIVE_LOCATION; destination mode verbatim — **PASS**
6. I FEEL UNSAFE category enum stored + audited; single linked event — **PASS**
7. Escalation create by SAFETY_RESPONDER/SUPER_ADMIN only — **PASS**
8. Identity/anonymity server-enforced — **PASS**
9. Pending duplicate 409 — **PASS**
10. Legal scoping (view/resolve legal+both only) — **PASS**
11. Resolve/cancel transitions + audit events — **PASS**
12. Escalation never creates a case — **PASS**
13. Exactly 11 roles, RBAC matrix unchanged — **PASS**
14. Route-scoped escalation grants documented — **PASS**
15. Full jest green + real-data harness green + build green — **PASS**
16. Cleanup removes only run records; audit chain intact — **PASS**

**Classifications:** code/tests/demo = **PASS** · phone/OTP & real notification provider =
**REQUIRES CONFIGURATION** · device-GPS capture & browser UX = **NOT TESTED** (no browser
automation) · **BLOCKERS: none**.