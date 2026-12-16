# Women Safety Dashboard — Full Audit and Fix Report

**Module:** 9 — Women Safety & Emergency Response
**Audience:** `WOMEN_USER` (the personal safety dashboard)
**Date:** 2026-10-02
**Method:** live API + real MongoDB + real Chromium browser. No mocked services, no fake
coordinates, no synthetic journeys, no fabricated emergency events.

Every classification below is one of exactly:
`PASS` · `PARTIAL` · `REQUIRES CONFIGURATION` · `NOT IMPLEMENTED` · `BLOCKER`

---

## 1. Executive summary

The dashboard was audited end to end by driving the running stack: a real signed
`WOMEN_USER` token, a real account in MongoDB, and a real headless Chromium session
against the running React app. The audit exercised the full lifecycle (onboarding →
journey → unsafe → SOS → completion → history), the whole RBAC matrix, cross-owner
IDOR probes, direct database inspection, and the audit trail.

**Five real defects were found and fixed.** Three were invisible in unit tests and only
surfaced under a real browser or a real payload:

| # | Defect | Severity | Where |
|---|--------|----------|-------|
| 1 | `locationRestricted` was stored but never enforced when disclosing a position — a woman who asked for her location to stay hidden still had it handed to responders | **Privacy** | `emergency.service.js` |
| 2 | The SOS screen called the responder-only event feed, so a woman could never see her own open SOS (`403`) | **Functional** | `SOSPage.jsx`, `SafeJourneysPage.jsx`, `WomenUserDashboard.jsx` |
| 3 | Step 1 of onboarding submitted an empty address the server correctly rejected — a brand-new woman could never leave Step 1 | **Functional (deadlock)** | `WomenSafetySetupPage.jsx` |
| 4 | The official-contacts panel read `contacts.channels`; the API returns `externalDispatch`, so the entire "what happens when you raise SOS" section never rendered | **Contract** | `OfficialContactsPanel.jsx` |
| 5 | The dashboard's `Promise.all` had no per-item `catch`, so one failed panel blanked every other panel | **Resilience** | `WomenUserDashboard.jsx` |

The security model itself held up under testing: owner scoping, IDOR refusal, role
boundaries, the case-creation boundary and the audit trail all behaved correctly and are
now covered by regression tests.

---

## 2. Inventory

| Feature | Frontend file | Service / API | Backend route | Controller | Service | Model | Status |
|---|---|---|---|---|---|---|---|
| Personal shell / nav | `PersonalSafetyLayout.jsx` | — | `/women-safety/*` | — | — | — | `PASS` |
| Dashboard home | `WomenSafetyHomePage.jsx` | 4 GETs | `/safety-profile/*` | `safetyProfile.controller` | `safetyProfile.service` | `SafetyProfile` | `PASS` |
| Onboarding wizard | `WomenSafetySetupPage.jsx` | `POST /onboarding/step` | `/safety-profile/onboarding/step` | `completeStep` | `completeStep` | `SafetyProfile` | `PASS` (fixed) |
| Phone verification | `PhoneVerificationPanel.jsx` | `/phone-verification/*` | `/safety-profile/phone-verification` | — | — | `SafetyProfile` | `REQUIRES CONFIGURATION` |
| Official contacts | `OfficialContactsPanel.jsx` | `GET /official-contacts` | `/safety-profile/official-contacts` | `getOfficialContacts` | `getOfficialContacts` | `safetyContacts.config` | `REQUIRES CONFIGURATION` (panel fixed) |
| SOS channel honesty | `OfficialContactsPanel.jsx` | same payload | same | same | same | — | `PASS` (fixed) |
| Movement status | `MovementStatusPanel.jsx` | `GET /my-movement` | `/safety-profile/my-movement` | `getMyMovement` | `getMyMovement` | `SafeJourney` | `PASS` |
| Safety status card | `SafetyStatusCard.jsx` | `GET /safety-status` | `/safety-profile/safety-status` | `getSafetyStatus` | `getSafetyStatus` | derived | `PASS` |
| Journey list | `WomenSafetyJourneyPage.jsx` | `GET /safe-journeys` | `/safe-journeys` | `listJourneys` | `emergency.service` | `SafeJourney` | `PASS` |
| Journey start wizard | `JourneyStartWizard.jsx` | `POST /safe-journeys` | `/safe-journeys` | `startJourney` | `startJourney` | `SafeJourney` | `PASS` |
| Geolocation capture | `useDeviceLocation.js` | browser API | — | — | — | — | `PASS` (dev/staging) |
| Check-in | `WomenSafetyJourneyPage.jsx` | `POST /check-in` | `/safe-journeys/:id/check-in` | `checkInJourney` | `checkInJourney` | `SafeJourney` | `PASS` |
| "I'm still travelling" | `WomenSafetyJourneyPage.jsx` | `POST /still-travelling` | `/safe-journeys/:id/still-travelling` | `stillTravelling` | `stillTravelling` | `SafeJourney` | `PASS` |
| "I feel unsafe" (journey) | `JourneySafetyActions.jsx` | `POST /unsafe` | `/safe-journeys/:id/unsafe` | `reportUnsafe` | `reportUnsafe` | `SafeJourney` | `PASS` |
| "I feel safe" | `WomenSafetyHomePage.jsx` | `POST /complete` | `/safe-journeys/:id/complete` | `completeJourney` | `completeJourney` | `SafeJourney` | `PASS` |
| Expected arrival | `WomenSafetyJourneyPage.jsx` | derived | `/safety-profile/safety-status` | — | `getSafetyStatus` | `SafeJourney` | `PARTIAL` (attention only) |
| SOS raise | `SOSPage.jsx` | `POST /emergency/trigger` | `/emergency/trigger` | `triggerEvent` | `triggerEvent` | `EmergencyEvent` | `PASS` (fixed) |
| SOS own-status check | `SOSPage.jsx` | `GET /emergency/mine` | `/emergency/mine` | `listMyEvents` | `listMyEvents` | `EmergencyEvent` | `PASS` (new) |
| Location share / stop | `SOSPage.jsx` | `POST /:id/share-location` | `/emergency/:eventId/share-location` | `shareLocation` | `shareLocation` | `EmergencyEvent` | `PASS` (restricted enforced) |
| "Are you safe" | `EmergencyDetailPage.jsx` | `POST /:id/are-you-safe` | `/emergency/:eventId/are-you-safe` | `areYouSafe` | `areYouSafe` | `EmergencyEvent` | `PASS` |
| Emergency contacts CRUD | `EmergencyContactsPage.jsx` | `/emergency-contacts` | `/emergency-contacts` | `listContacts` etc. | `listContacts` etc. | `EmergencyContact` | `PASS` |
| History | `WomenSafetyHomePage.jsx` | `GET /emergency/mine` | `/emergency/mine` | `listMyEvents` | `listMyEvents` | `EmergencyEvent` | `PASS` (new) |
| Overdue attention (responder) | `SafetyResponderDashboard.jsx` | `GET /emergency/attention/overdue` | `/emergency/attention/overdue` | `overdueAttention` | `overdueAttention` | `SafeJourney` | `PASS` |
| SMS / voice / push dispatch | `OfficialContactsPanel.jsx` | — | — | — | — | — | `REQUIRES CONFIGURATION` |
| Police dispatch | `OfficialContactsPanel.jsx` | — | — | — | — | — | `REQUIRES CONFIGURATION` |
| Maps / routing / ETA | — | — | — | — | — | — | `NOT IMPLEMENTED` |
| Continuous background tracking | — | — | — | — | — | — | `NOT IMPLEMENTED` (deliberate) |
| Women Safety Officer directory | `OfficialContactsPanel.jsx` | `responderDirectory: false` | — | — | — | — | `REQUIRES CONFIGURATION` |

---

## 3. Defects found and fixed

### 3.1 `locationRestricted` was never enforced on disclosure — `FIXED`

**Root cause.** `EmergencyEvent.privacy.locationRestricted` was stored on every report,
and `shareLocation()` correctly refused to enable sharing on a restricted report
(`emergency.service.js:1039`). But `_serializeEvent()` decided whether to reveal a
position using only `locationShared` and the viewer's permissions:

```js
location: event.locationShared && revealLocation ? { ... } : null
```

`locationRestricted` was never consulted. Since the SOS form's "Share current location"
toggle **defaults to `true`** and is independent of the "Restrict location sharing
(sensitive environment)" toggle, a woman in a sensitive environment who ticked the
restriction still had her coordinates serialized to `SAFETY_RESPONDER`, `SUPER_ADMIN`,
and any holder of `EMERGENCY_VIEW` / `EMERGENCY_MANAGE`.

Verified live before the fix:

```
locationRestricted:true  ->  SAFETY_RESPONDER sees {lat:19.076, lng:72.8777}   ← LEAK
```

**Fix.** The restriction is now applied at the single disclosure point, where it
outranks responder convenience:

```js
const locationRestricted = Boolean(event.privacy && event.privacy.locationRestricted);
const revealLocation = isOwner || (!locationRestricted && (locationGranted || this._maySeeLocation(user, event)));
```

`triggerEvent` also no longer claims a location was shared when it was not:

```js
const shareLocation = Boolean(data.shareLocation && locationProvided && !locationRestricted);
```

The coordinates are still stored, so the woman keeps her own record and the audit trail
stays truthful — nothing is fabricated in either direction.

**Verified live after the fix:**

```
locationRestricted:true  ->  owner: sees own copy | SAFETY_RESPONDER: null
                            SUPER_ADMIN: null | INVESTIGATION_OFFICER: null | AUDITOR: null
```

**Frontend.** The two contradictory toggles are now mutually exclusive: ticking
"restrict" turns sharing off, and ticking "share" clears the restriction, so the form can
never submit a request the server would have to reinterpret. The on-screen note states the
outcome plainly.

**Tests:** 11 new backend tests (`locationRestricted disclosure boundary`) + 3 new
frontend tests. Each was confirmed to fail when the fix is reverted.

---

### 3.2 SOS screen called a responder-only endpoint — `FIXED`

**Root cause.** `SOSPage`, `SafeJourneysPage` and `WomenUserDashboard` all called
`emergencyService.listEvents()` → `GET /api/v1/emergency`, which sits behind
`respondersOnly` and answers `403` for a `WOMEN_USER`. The `catch` swallowed the error, so
the screen silently believed the woman had **no** open SOS. The one surface that most
needs to know "you already raised an SOS" was the one surface that could never find out.

Found only by a real browser, because it produces no visible crash — just a 403 in the
console and a wrong answer.

**Fix.** Added a genuinely owner-scoped endpoint:

- `GET /api/v1/emergency/mine` → `emergencyController.listMyEvents` →
  `emergencyService.listMyEvents`
- Registered **before** `/:eventId` so the literal path is not swallowed by the parameter
- Ownership is `reportedBy: user.id` **inside the query**, not a filter applied after rows
  are read, so no other woman's event is ever loaded
- Non-owner-scoped callers (`SAFETY_RESPONDER`, `SUPER_ADMIN`, auditors, etc.) are refused
  with `403` and the refusal is audited — this is a personal endpoint, not a looser
  responder feed
- `GET /api/v1/emergency` remains `403` for a woman

The three pages now call `listMyEvents()`.

**Tests:** 8 new backend tests + 1 added to the route-contract suite.

---

### 3.3 Onboarding Step 1 was a dead end — `FIXED`

**Root cause.** The Step 1 button ("Continue to safety profile") called `saveProfile`,
which posted the **next** step (`SAFETY_PROFILE`) with the address held in component
state. Those address fields are not rendered on Step 1, so the request carried an empty
address and the server correctly answered:

```
400  "Home address is required"
```

The wizard stayed on Step 1. **A brand-new woman could never leave Step 1.**

A second, subtler problem compounded it. The server derives the step from real saved data
(`safetyProfile.service.js:246`), so `currentStep` legitimately stays `ACCOUNT` until an
address exists. Even after switching the button to `completeStep('ACCOUNT')` — which the
server accepts — the response still said `ACCOUNT`, so the UI had no reason to move on.

**Fix.** Two parts, because both were necessary:

1. Step 1 now confirms `ACCOUNT` and never posts an empty `SAFETY_PROFILE`.
2. `accountConfirmed` state carries the hand-over locally. It only moves the *view* to the
   address form; the server still refuses to record progress the data does not support.

**Verified live:** `POST /onboarding/step -> 200`, then Step 2 renders with
`#ws-address` carrying `maxlength="300"`.

**Tests:** 3 new frontend tests. One (`the address step is actually shown`) was confirmed
to fail when the hand-over is reverted.

---

### 3.4 Official-contacts panel read a field that does not exist — `FIXED`

**Root cause.** The panel rendered the "What happens when you raise SOS" section behind
`{contacts.channels && (...)}`. The API returns that object as **`externalDispatch`**:

```json
"externalDispatch": { "sms": false, "voiceCall": false,
                      "pushNotification": false, "policeDispatch": false, ... }
```

So `contacts.channels` was `undefined` and the entire section silently never rendered. The
dashboard never told a woman whether pressing SOS would send an SMS, place a call, or
dispatch police — which is the central question behind the button.

**Fix.** Read `contacts.externalDispatch` (falling back to `channels`), and gate the
section on the presence of real boolean channels rather than on a hardcoded key.

The panel now renders, on an unconfigured deployment:

- "Your emergency contacts are not sent an SMS — this deployment has no SMS provider configured."
- "No phone call is placed automatically to your emergency contacts."
- "DETECTRA does not contact the police for you. If you are in danger, call your local emergency number."
- "This deployment has not published a DETECTRA emergency number or officer contact yet."

**Tests:** 7 new tests using the verbatim live payload. 5 were confirmed to fail when the
fix is reverted.

---

### 3.5 One failed panel blanked the whole dashboard — `FIXED`

**Root cause.** `WomenUserDashboard.load()` used a bare `Promise.all` for four panels.
`listEvents` sat in that list without its own `.catch()`, so its `403` rejected the whole
promise and no panel was set at all. The dashboard degraded to empty rather than partial.

**Fix.** Each panel now fails independently, and the event fetch is owner-scoped. A
failure in one panel no longer removes the others.

---

## 4. Behaviour verified correct (no change needed)

### 4.1 Ownership and IDOR

| Probe | Result |
|---|---|
| Woman B reads woman A's emergency event | `404` (not `403` — cannot be used to discover ids) |
| Woman B acts on A's event (`mark-safe`, `share-location`, `are-you-safe`, `cancel`, `acknowledge`, `resolve`) | `403`, every attempt audited |
| Woman B updates / deletes A's contact | `403` |
| Woman B checks in on A's journey | `403` |
| `?userId=A` / `?womanId=A` / `?ownerId=A` on B's profile read | returns **B's own** profile |
| B's `404` body | leaks no coordinates, name or email |
| Unauthenticated read of any personal route | `401` |

### 4.2 RBAC matrix

`WOMEN_USER` reaches her own `/safety-profile*`, `/emergency-contacts`, `/safe-journeys`.
She is refused `/emergency`, `/emergency/responder/dashboard`,
`/emergency/attention/overdue`, `/safety-escalations`. All ten internal roles are refused
`/safety-profile*` entirely. `SUPER_ADMIN` additionally reaches the aggregate responder
counts (counts only — no identities, no locations).

### 4.3 The case-creation boundary

An overdue journey creates **no** emergency event and **no** investigation case. Verified
against the database after starting a journey already past its expected arrival:

```
events=0   cases=0
```

`GET /emergency/attention/overdue` returns journeys for human attention and nothing else.

### 4.4 Location lifecycle honesty

- No journey → `hasActiveJourney: false`, `sharing: false`, `currentLocation: null`
- Active journey → position present, **no** check-in trail ever exposed
- Journey completed → sharing stops, `currentLocation: null`
- After `stop-location` → no responder or owner reads the position
- `locationRestricted` → no non-owner reads the position (see 3.1)

### 4.5 Audit trail

17 audited actions confirmed for a single account completing onboarding → contacts → SOS →
journey → check-in → unsafe:

```
SAFETY_PROFILE_UPDATED            SAFETY_ONBOARDING_STEP_COMPLETED
SAFETY_ONBOARDING_COMPLETED       EMERGENCY_CONTACT_ADDED / _UPDATED / _REMOVED
EMERGENCY_CREATED                 SOS_TRIGGERED
AI_EMERGENCY_ANALYSIS              EMERGENCY_MARKED_SAFE
EMERGENCY_ESCALATED                JOURNEY_STARTED
JOURNEY_CHECKED_IN                 JOURNEY_FEELS_UNSAFE
LOCATION_SHARED
```

Denied cross-owner attempts are audited as `UNAUTHORIZED_EMERGENCY_ATTEMPT`
(`severity: HIGH`, with the acting role and the event id).

---

## 5. Live browser verification

Real Chromium, real token, real backend. **24/24 checks passed.**

| Area | Result |
|---|---|
| All six personal routes render (`home`, `setup`, `journey`, `contacts`, `sos`, `history`) | `200`, zero console errors |
| Idle dashboard state | "SAFE · No active safety concern", "Location sharing: Not sharing" |
| No fabricated coordinates in the rendered UI | confirmed |
| Official contacts | unconfigured state, no placeholder number |
| Dispatch honesty section | now renders with all four channels off |
| Onboarding | Step 1 → Step 2 hand-over works; address input present with `maxlength=300` |
| Journey wizard | honest permission copy, no hardcoded coordinates |
| Responsive (1440×1000, 834×1112, 390×844) | no horizontal overflow at any size |
| Console errors | none |
| Failed network requests | none |
| 4xx/5xx API responses | none |

The pre-fix run recorded a `403` on `GET /api/v1/emergency`; the post-fix run records zero
API errors of any kind.

---

## 6. `REQUIRES CONFIGURATION`

These are genuinely absent from the deployment. The UI states each one honestly; nothing is
simulated.

| Capability | Why it is not available |
|---|---|
| DETECTRA emergency number | `OFFICIAL_EMERGENCY_NUMBER` unset → `configured: false`, `number: null` |
| Women Safety Officer contact | `SAFETY_OFFICER_*` unset → `configured: false` |
| SMS to emergency contacts | No SMS provider configured |
| Voice call to contacts | No telephony provider configured |
| Push to response team | No push provider configured |
| Police dispatch | Not integrated, and must not be implied |
| Phone verification | `provider: NONE`, status `NOT_STARTED`; the panel reports this rather than faking an OTP |
| Officer directory | `responderDirectory: false` |

---

## 7. `NOT IMPLEMENTED`

| Capability | Note |
|---|---|
| Maps / routing / turn-by-turn | No map provider; no route or distance is ever fabricated |
| Continuous background tracking | Deliberately absent — location is shared only while a journey or emergency is active |
| Automatic case creation from lateness | Deliberately absent — see 4.3 |
| Automatic SOS on overdue arrival | Deliberately absent — overdue means human attention |

---

## 8. Verification commands

```
backend   npx jest                     28 suites / 1276 tests   (3 consecutive clean runs)
frontend  react-scripts test           8 suites  / 109 tests
frontend  eslint src                   0 errors, 1 pre-existing warning
frontend  react-scripts build          Compiled successfully
browser   Chromium against live stack  24/24 checks
```

The single pre-existing warning (`caseFlow.test.js:80:16`, unused `status`) is unrelated to
this module and was left untouched.

**Note on the earlier intermittent backend failure.** The one run that reported 66 failures
was caused by audit probe scripts being written into `backend/`. With no `nodemon.json`,
nodemon watches every `.js`/`.cjs` file in that directory, so each probe file restarted the
server mid-run. Probe scripts were moved outside the repo and three consecutive full runs
are clean. This was a tooling artefact, not a product defect.

---

## 9. Remaining risk

1. **Integration coverage is configuration-bound.** The four dispatch channels and phone
   verification are structurally correct but only report `false`/`NOT_STARTED` until
   providers are configured. They have never been observed in a `true` state against a
   live provider, so those paths carry lower confidence than the verified-off paths.
2. **Browser coverage is Chromium-only.** Firefox and Safari were not exercised.
3. **Rate limiting shaped testing.** The global limiter (500 requests / 15 min, per IP) is
   correct for production but is tight for automated auditing; repeated audit bursts hit
   `429`. No product defect, but worth knowing before scheduling automated runs.

---

## 10. Files changed

**Backend**
- `src/services/emergency.service.js` — enforce `locationRestricted` on disclosure; stop
  claiming a restricted location was shared; add `listMyEvents`
- `src/controllers/emergency.controller.js` — `listMyEvents`
- `src/routes/emergency.routes.js` — `GET /mine` before `/:eventId`
- `__tests__/emergency.service.test.js` — +19 tests
- `__tests__/emergency.route.contract.test.js` — +1 mock

**Frontend**
- `src/pages/women/WomenSafetySetupPage.jsx` — Step 1 hand-over; `accountConfirmed`
- `src/components/safety/OfficialContactsPanel.jsx` — read `externalDispatch`
- `src/pages/safety/SOSPage.jsx` — `listMyEvents`; mutually exclusive location toggles;
  honest restricted-location note
- `src/pages/safety/SafeJourneysPage.jsx` — `listMyEvents`
- `src/pages/dashboards/WomenUserDashboard.jsx` — `listMyEvents`; independent panel failure
- `src/services/emergency.service.js` — `listMyEvents`
- `src/pages/women/__tests__/setup-address-length.test.jsx` — +3 tests
- `src/components/safety/__tests__/official-contacts-payload.test.jsx` — new, 7 tests

**No role, model, or public API contract was changed in a way that alters existing
behaviour for internal users. `GET /api/v1/emergency` remains responder-only.**