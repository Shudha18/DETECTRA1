# Women Safety Profile / Onboarding API — deep debug and fix

Scope: the real Women Safety Profile and onboarding API surface, verified against a
running server with a real `WOMEN_USER` token. The personal-safety dashboard was **not**
redesigned in this pass; the dashboard work described in
`women-user-personal-safety-dashboard.md` is unchanged apart from the address-field and
error-message fixes below.

## Verdict per reported symptom

| # | Reported symptom | Classification | Root cause | Status |
|---|---|---|---|---|
| 1 | `GET /api/v1/safety-profile/my-movement` → 404 | **FIXED** | Stale server process (see below) | 200 |
| 2 | `GET /api/v1/safety-profile/official-contacts` → 404 | **FIXED** | Same stale process | 200 |
| 3 | `POST /api/v1/safety-profile/onboarding/step` → 400 "Enter a valid home address." | **FIXED** | Two distinct causes, both real | 200 / precise 400 |
| 4 | Wrong API call shape in frontend | **PASS** (no defect) | Frontend paths already matched the backend | unchanged |
| 5 | Own-data safety, no IDOR | **PASS** | Query params ignored; identity from token only | unchanged |

`REQUIRES CONFIGURATION` items are unchanged and listed under *Deliberate gaps*.

---

## 1. The 404s were a stale process, not a routing bug

The two new GET routes were present and correct on disk
(`backend/src/routes/safetyProfile.routes.js:64` and `:69`), mounted under
`/api/v1/safety-profile` in `backend/src/routes/index.js`.

The decisive evidence:

```
GET /api/v1/safety-profile/safety-status    -> 401   (route exists, needs a token)
GET /api/v1/safety-profile                  -> 401   (route exists, needs a token)
GET /api/v1/safety-profile/my-movement      -> 404   (route absent from the RUNNING process)
GET /api/v1/safety-profile/official-contacts-> 404   (route absent from the RUNNING process)
```

Older routes answered 401 while the new ones answered 404, so the mount prefix was fine and
only the new handlers were missing. The reason: the `nodemon` watcher had died. The child
process had started at **16:22:54** while the route file was last written at **17:04:56**,
and `touch`ing a source file did not restart it. Nodemon was running (it logged
`watching path(s): *.*`) but its file watcher was no longer delivering events, so the process
silently served month-old code.

Confirmed by restarting and re-testing:

```
before restart:  404, 404
after  restart:  200, 200
touch a file -> child PID 2519 -> 2665   (reload now working)
```

**Lesson worth keeping:** a 404 that disagrees with the source tree is a deployment
observation, not a code fact. Check what the *running* process is serving before editing
routes. `nodemon` dying silently is easy to mistake for a broken route.

## 2. The onboarding 400 had two different causes

### 2a. A long paste was reported as an invalid address (the misleading message)

`SafetyProfileService._cleanHomeAddress` rejected `addressLine` longer than 300 characters by
returning `null`, and `updateMyProfile` turned that into:

```
400 "Enter a valid home address."  code=INVALID_ADDRESS
```

A 400-character paste is a perfectly good address that is only too long. That message sent
her away to retype something that was already correct. The input also had no `maxLength`, so
nothing stopped the paste in the browser.

Fixed on both sides, with **one** shared number:

- `HOME_ADDRESS_LINE_MAX = 300` now lives in `backend/src/utils/constants.js`, next to the
  other women-safety constants.
- `backend/src/utils/validators.js`: the hardcoded `max: 300` in `homeAddressFields` now
  reads from that constant, and `onboardingStepSchema` **reuses** `homeAddressFields` instead
  of restating its own weaker `isObject()` check. The two schemas can no longer disagree.
- The service now distinguishes the two failures: `ADDRESS_TOO_LONG` ("Home address must be
  300 characters or fewer.") versus `INVALID_ADDRESS` ("Enter a valid home address.").
- `frontend/src/pages/women/WomenSafetySetupPage.jsx`: `maxLength`, an inline
  `role="alert"` hint naming the limit, `aria-invalid`/`aria-describedby`, and the save
  button disabled while over the limit.

The request validator answers first, so the client gets a field-level error at
`homeAddress.addressLine` rather than a service-level code.

### 2b. A genuinely empty address (correctly refused, but the message was hidden)

An empty `addressLine` is a real 400 — that is the right behaviour. The problem was what the
user saw. The page rendered `err.response.data.message`, which for a validation failure is the
literal string `"Validation failed"`, discarding `errors[0].msg` (`"Home address is
required"`). The useful message existed in the response and was never displayed.

Added `serverMessage()` in the setup page, which prefers the first field-level `msg`, then
the envelope `message`, then a fallback. Applied to all four error paths on that page.

> The string "Enter a valid home address." was never in the frontend source. It came from
> `backend/src/services/safetyProfile.service.js`, which is why searching the frontend for it
> finds nothing.

## 3. Real bug found while testing: onboarding was not retry-safe

`addRegistrationContacts` called `emergencyService.createContact(...)` **unconditionally**.
`createContact` enforces the single-primary rule by demoting the existing primary and
inserting a new row, so every retry of the contact step added another contact:

```
before fix:  replay EMERGENCY_CONTACT -> emergencyContactCount 1 -> 2 (contact created again)
```

This matters beyond the counter: a woman on a flaky connection who taps "Save and continue"
twice ends up with two emergency contacts, and she is never told.

Fixed as an **upsert** that reuses the existing primitives rather than adding a new store:

- Primary: matched on `isPrimary`, then `updateContact` (create only if none exists).
- Guardian: matched on the normalised phone, then `updateContact` (create only if none exists).

`updateContact` resolves by **`contactId`**, not by the Mongo `_id` — getting that wrong
produced a `404 Contact not found`, which is how the bug was caught. Verified live:

```
first submit : contacts 0 -> 1
4 more submits: contacts 1 -> 1, profiles 1 -> 1
primaries: 1
a retried edit actually saved: yes
```

## 4. Security and privacy verification (live, with real tokens)

- Unauthenticated → `401`; malformed token → `401`.
- `SUPER_ADMIN` → `403` on `my-movement`, `official-contacts` and `onboarding/step`. A
  responder cannot read a survivor's profile.
- Another `WOMEN_USER` passing `?userId=`/`?womanId=` of a different woman receives **her own**
  data; the query parameters are ignored entirely and identity comes only from the verified
  token. There is no route that accepts a user id.
- Movement with no active journey: `hasActiveJourney: false`, `sharing: false`,
  `currentLocation: null`. No coordinate is fabricated or retained.
- Official contacts with nothing configured: `emergency.number: null`,
  `configured: false`, `responderDirectory: false`, and `sms/voiceCall/pushNotification/
  policeDispatch` all `false`. No default, guessed or regional fallback number.
- A 400 response includes `stack` **only** when `NODE_ENV === 'development'`
  (`backend/src/middleware/errorHandler.js`). Verified as correctly gated — left as is.

## 5. Tests

Backend `npx jest`: **28 suites / 1258 tests passing** (5 new), stable across 3 consecutive
full runs. One full run failed once with 66 failures in
`women-user-personal-safety-boundary.test.js` immediately after the live probe disconnected
from Mongo; it did not reproduce in the three runs after it and no backend change was made in
between. Treated as an unexplained transient, not a pass.

New backend cases in `__tests__/women-safety-profile.test.js`:

- a retried contact submit **updates** the primary and calls `createContact` zero times;
- a retried guardian submit **updates** that guardian;
- an over-long address is refused as too long, never as "invalid";
- exactly 300 characters is accepted;
- the validator rejects an over-long address before the service runs.

Frontend `CI=true npx react-scripts test --watchAll=false`: **5 suites / 87 tests passing**.
New `src/pages/women/__tests__/setup-address-length.test.jsx` asserts the input carries the
limit, that a normal address is still accepted, that the over-limit hint names the limit, and
that a server field error is rendered instead of `"Validation failed"`.

ESLint: **0 errors**, 1 pre-existing warning
(`src/utils/__tests__/caseFlow.test.js:80:16`, unused `status`, untouched by this work).
Production build: **compiled successfully**.

One test-infrastructure defect was fixed along the way: the `lean()` helper only supported
`.lean()` chaining, so any test stubbing a directly-awaited `findOne` received a truthy
wrapper where the code expected the document or `null`. It now models a real mongoose Query,
which is both awaitable and chainable. Without this, the upsert tests "passed" against a
stub that was lying.

## 6. Deliberate gaps — `REQUIRES CONFIGURATION`

None of these are implemented, and none is faked or stubbed to look available:

- `SAFETY_EMERGENCY_NUMBER` / `SAFETY_OFFICER_CONTACT` and the SMS, voice, push and police
  dispatch integrations are unset. The API reports this honestly and returns `200`.
- Phone verification is off (`FIREBASE_PHONE_AUTH_ENABLED` unset). The endpoint returns `503`
  with the reason. No OTP is accepted in place of a provider-signed token.
- Continuous location tracking, maps, geocoding and routing are not implemented. Movement
  reflects the latest check-in of an active journey only.

## Files changed

Backend
- `src/utils/constants.js` — added `HOME_ADDRESS_LINE_MAX = 300`.
- `src/utils/validators.js` — use the constant; `onboardingStepSchema` reuses
  `homeAddressFields`; unified the over-long message.
- `src/services/safetyProfile.service.js` — `_cleanHomeAddress` throws a specific
  `ADDRESS_TOO_LONG` vs `INVALID_ADDRESS`; `addRegistrationContacts` is now an upsert for the
  primary and the guardian; return exposes `primaryContactId`.
- `__tests__/women-safety-profile.test.js` — 5 new cases, `updateContact` mock, fixed `lean()`
  helper.

Frontend
- `src/pages/women/WomenSafetySetupPage.jsx` — `serverMessage()` used by all four error paths;
  `maxLength`, over-limit hint, `aria-invalid`/`aria-describedby`, save disabled when over.
- `src/pages/women/__tests__/setup-address-length.test.jsx` — new.

---

# Part 2 — "Use my current location" did nothing

Reported separately: the journey wizard sat on "Finding your location…", the button appeared
to do nothing, and the panel never showed a position. Two independent bugs, both in
`frontend/`.

## 6. Root cause: a StrictMode-broken `mounted` ref discarded every fix

`frontend/src/hooks/useDeviceLocation.js` guarded its geolocation callbacks with a ref:

```js
const mounted = useRef(true);
useEffect(() => () => { mounted.current = false; }, []);   // cleanup only
```

React 18 StrictMode (enabled in `src/index.js:9`) deliberately mounts, unmounts and remounts
components in development. The cleanup set `mounted.current = false`, and because the effect
body never set it back to `true`, the ref stayed `false` for the rest of the session. Every
later result was then thrown away by:

```js
if (!mounted.current) return resolve(null);   // in BOTH the success and error callbacks
```

So the request fired, the browser returned a real position, and the hook discarded it —
leaving the state pinned at `requesting` ("Finding your location…") forever, with the button
disabled and **no error message**, because the error callback was discarded too.

Fixed by re-arming the ref on every mount:

```js
useEffect(() => {
  mounted.current = true;
  return () => { mounted.current = false; };
}, []);
```

## 7. Second bug: the wizard advanced past step 1 with no starting point

`JourneyStartWizard.goNext` called `start.request()` and then advanced unconditionally:

```js
if (!start.isLive) await start.request();
setStep(1);            // ran even when the fix failed
```

On failure she was moved to the destination step with `start.position === null`, and the
journey was then submitted with `source: null` — a journey presented as monitored with no
idea where it began. Now the result is checked and she stays on step 1 until a fix is real,
with the reason shown and a "Confirm your location to continue." hint.

## 8. Misleading diagnosis on a phone

On a LAN address over plain `http` there is **no** `navigator.geolocation` at all. The copy
blamed the browser ("This browser cannot report your location"), which sends her off to
change settings that were never the problem. The hook now checks `window.isSecureContext`
and says plainly that the page must be on `https` (or localhost) and that this is a browser
security rule.

Geolocation is *not* broken by this code on `http://localhost:3000` — localhost counts as a
secure context, so desktop testing is unaffected.

## 9. Verified

New `src/hooks/__tests__/useDeviceLocation.test.jsx` (6 cases) renders **inside
`<StrictMode>`** precisely so it fails against the broken version. Confirmed by temporarily
reverting the fix: 4 of the 6 failed, and passed again once restored.

New `src/components/safety/__tests__/journey-start-location.test.jsx` (4 cases) covers the
wizard. Confirmed by temporarily reintroducing the advance-anyway bug: the "no location means
no journey is ever submitted" case failed, and passed once fixed.

No hardcoded or fallback coordinates exist anywhere in the frontend (verified by search), so
nothing was ever fabricating a position. The `Live Location · accurate to about N m` line
still reports the real accuracy, and a nonsensical fix (null island, stale, non-finite) is
still refused rather than trusted.

## 10. A wrong-but-real fix is now flagged

The other half of "it picks the wrong location". On a laptop with no GPS, or on Wi-Fi,
browsers return a network or cell-tower estimate — often the ISP's city centroid, kilometres
away — and `enableHighAccuracy: true` does not prevent it. That is a genuine reading, so it
is not thrown away, but a journey that claims to be monitored from a point kilometres off is
a lie. Above `COARSE_ACCURACY_M = 1000` the panel now says the fix looks network-derived and
to get a clearer signal before starting. Accuracies under that threshold are unaffected, and
a genuinely precise fix is never given the warning.

Frontend after this part: **7 suites / 99 tests passing**, ESLint 0 errors (1 pre-existing
warning), production build compiled successfully. Backend untouched by this part, so it
remains 28 suites / 1258 tests.

Out of scope, noted deliberately: `src/pages/safety/SafeJourneysPage.jsx` has its own older
`capturePosition()` helper that is weaker (30 s `maximumAge`, 8 s timeout, no null-island or
freshness check). It is not on the woman's path — `/safety/journeys` sits behind
`InternalRoute permissions={['safety.journey_track']}`, so a `WOMEN_USER` cannot reach it.
Left alone rather than refactored under a bug fix.

## Files changed in Part 2

Frontend
- `src/hooks/useDeviceLocation.js` — StrictMode-safe `mounted` ref; `isSecureContext`
  detection with new `LOCATION_INSECURE` state and copy; `reset()` reports the same reason.
- `src/components/safety/JourneyStartWizard.jsx` — `goNext` verifies the fix before advancing;
  step-1 "confirm your location" hint.
- `src/hooks/__tests__/useDeviceLocation.test.jsx` — new.
- `src/components/safety/__tests__/journey-start-location.test.jsx` — new.
