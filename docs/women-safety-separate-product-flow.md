# Women Safety — Separate Product Flow

Verification and hardening report for the Women Safety flow as an independent
product: its own entry points, its own screens, its own data boundary, and its
own honest failure behaviour.

Scope of this document: what was built, what was proven, what is deliberately
limited, and what still needs configuration or a real device.

---

## 1. Product shape

DETECTRA has two products that share one backend and one authentication
architecture, but never share a screen.

| | Women Safety | DETECTRA internal |
|---|---|---|
| Entry point | `/login` → "Women Safety", or `/women-safety/login` directly | `/internal-login` |
| Sign-in | Mobile number **or** email | Email + role selection |
| Role chosen by user | Never | Yes |
| Navigation | 7 personal destinations only | Cases, evidence, workflow, audit… |
| Internal modules | Unreachable | Primary |

The eleven roles are unchanged. `WOMEN_USER` is the only role a Women Safety
account can have, and it is assigned by the **server**, never requested by the
client.

### The seven personal destinations

`/women-safety/home`, `/journey`, `/movement`, `/emergency-contacts`, `/sos`,
`/history`, `/profile`.

---

## 2. Entry points and routing

| Route | Purpose |
|---|---|
| `/login` | Product chooser. Not a login form. |
| `/women-safety/login` | Dedicated sign-in. No role vocabulary anywhere. |
| `/women-safety/register` | Dedicated registration. No role vocabulary. |
| `/internal-login` | Staff sign-in with role selection. |

Boundary rules enforced in the router:

- An unauthenticated visitor to any `/women-safety/*` personal page is
  redirected to the safety sign-in — not to the staff form.
- An internal role is never admitted to a personal page.
- `WOMEN_USER` is never admitted to `/dashboard` or any internal module.
- A woman following a bookmark or refresh lands on the page she asked for
  within her own product.

---

## 3. Authentication

### 3.1 Native (password) sign-in

`POST /api/v1/auth/women-safety/login`

Accepts `identifier` as a mobile number **or** an email address, plus a
password. The server:

1. Resolves the account and requires role `WOMEN_USER`.
2. Rejects ambiguous phone matches rather than guessing.
3. Compares a bcrypt hash.
4. Issues a JWT whose audience is `capstone-ws-web`.
5. Rotates and stores a refresh token.

Failure responses are deliberately uniform. Unknown account, wrong password and
wrong role all return the same status and the same generic message, so the
endpoint cannot be used to discover who holds an account or what they do for a
living. Every attempt is audited.

Phone handling accepts the shapes people actually type (`9876543210`,
`+91 98765 43210`, spaced and dashed variants) and normalises them for both
lookup and rate limiting.

### 3.2 Rate limiting

The auth limiter keys on the submitted identifier. This previously fell back to
an empty string for Women Safety requests, which meant **every** such request
shared one global bucket — one person's typo could lock out everyone. The key is
now derived from the identifier, normalised for phone numbers.

### 3.3 Firebase sign-in

`POST /api/v1/auth/women-safety/firebase-login`

Used only when both the client and the server are ready (see 3.4). The verified
idToken is the sole source of identity; `role` is never read from the request
body. A `WOMEN_USER` must already exist, so this path can never mint a
privileged account. Mobile-number sign-in stays on the native endpoint: turning
a number into an idToken would require the browser to learn which email it maps
to, which is account enumeration.

### 3.4 The server states its own capabilities — `GET /api/v1/auth/config`

**The bug this fixes.** The frontend used to choose its transport by testing
`REACT_APP_FIREBASE_API_KEY`. That value is Firebase's *public web key*: it is
shipped inside the bundle for anyone to read, and it proves only that a Firebase
project exists — not that this server can verify a token.

Those two facts came apart in a real deployment. The bundle had the key; the
backend had no `FIREBASE_SERVICE_ACCOUNT`. Registration and sign-in therefore
took a path that could only end in a 500, and the woman was shown a generic
"We could not create your account. Please try again." — implying her input was
at fault for a server configuration fault.

The server is the only side that knows whether its Admin SDK is initialised, so
it now answers:

```json
{ "success": true, "data": { "password": true, "mobile": true, "firebase": false } }
```

Firebase is used only when **both** hold: the server can verify a token, *and*
this bundle holds a public key to obtain one. The endpoint is public, requires no
authentication, is rate-limited away from credential guessing by revealing
nothing, and returns capabilities only — never a key, service-account material
or configuration value. The answer is fetched once at app start and cached, so
choosing a transport costs nothing at sign-in time.

---

## 4. Data ownership

Every read and write is scoped server-side to the authenticated woman. The
client never supplies a `userId`, `womanId` or profile identifier.

Verified by real HTTP tests, not only unit tests:

- One woman cannot read another's profile, movement, history or SOS event.
- Cross-woman mutation attempts are refused.
- `/emergency/mine` returns only the caller's own events.
- Responder queue and responder routes refuse `WOMEN_USER` outright.

---

## 5. Location tracking honesty

Live tracking watches position only while a journey is active and stops when it
does. Verified behaviours:

- Before the first successful send the state is `requesting`/`Connecting`, never
  "Live".
- "Live" appears only alongside a count of updates actually sent.
- `capturedAt` is the device's own timestamp, not the server's.
- Updates are marked `automatic`, so a background send is never mistaken for a
  deliberate check-in.
- A refused or failing fix leaves her on the wizard with the reason shown; a
  journey cannot be submitted with a null origin.
- Coarse fixes are labelled as coarse rather than presented as trustworthy.

---

## 6. Maps

Google Maps is implemented for real — SDK loading, markers, bounds fitting and a
Directions polyline — but it requires configuration.

With no key the app renders an explicit notice ("Map services are not
configured") stating that it cannot draw a map, calculate a route or search for
places, and that everything else on the screen still works. It draws **no**
canvas, no tiles and no stand-in "map". No distance or ETA is invented.

Reverse geocoding and place search degrade independently, so a deployment
without the Places API loses autocomplete while mapping continues to work.

**Classification: REQUIRES CONFIGURATION.** A real key plus the Maps JavaScript,
Places, Directions and Geocoding APIs must be supplied and billing enabled.

---

## 7. What is deliberately not faked

Nothing below is simulated, and each is marked honestly in the UI:

- Phone OTP verification — no code is generated or implied.
- SMS, voice calls, push notifications, police or dispatch integration.
- A responder directory or responder-side delivery.
- Background tracking on a locked device (requires real HTTPS and a physical
  device).
- Distance, ETA, route and geocoded place names without the Maps APIs.

---

## 8. Bugs found and fixed during verification

1. **A 401 during sign-in logged the woman out and redirected her to the staff
   product chooser.** The global API interceptor treated every 401 as an expired
   session. But "wrong password" is *answered* with 401 on purpose, and the
   sign-in screen has to render that message to the person who typed it. The
   result was that a mistyped password silently ejected her from the safety
   product, with her actual error never shown. Auth entry endpoints are now
   exempt, and an expired `WOMEN_USER` session returns to the safety sign-in
   rather than to staff sign-in.
2. **Firebase was chosen from the client's public key alone** (section 3.4),
   producing unservable requests and a configuration failure reported as a user
   error. Replaced by a server-authoritative capability check.
3. **The journey review screen's primary button was mislabelled.** The footer
   tested `step < STEPS.length - 1` before `step === 4`. The review step is
   index 4 and the last step is index 5, so the first test was already true at
   review and the intended "Looks right, continue" branch was **unreachable**.
   A journey could therefore be started from a full screen of information with a
   button reading only "Continue". Reordered, and pinned with tests.
4. **Partial history failures were reported as total failure.** One unavailable
   source now degrades to a warning naming that source, with the data that did
   load still shown.
5. **Profile verification states were conflated**, so a provider that could not
   answer looked identical to an unknown request. The two are now distinct.
6. **Mobile-number lookup required an exact stored format**, so an account saved
   as `+91 98765 43210` could not sign in with `9876543210`.
7. **All Women Safety sign-in attempts shared one rate-limit bucket** (3.2).
8. **"Save and continue" on the Safety Profile step appeared to do nothing.**
   The save genuinely worked, but `GET /safety-profile/onboarding` was reporting
   `currentStep` as the *furthest step her data reached* rather than *the step
   she still owes*. So completing the address form answered with
   `currentStep: SAFETY_PROFILE`, the wizard re-rendered the very same address
   form, and the button looked broken. Two separate facts were being squeezed
   into one field:

   - `furthestReachedStep` — how far her real data goes, and what the
     skip-ahead guard is checked against, so a step can never be jumped.
   - `currentStep` — the first step still outstanding, i.e. the screen she
     should be looking at right now.

   `currentStep` is now the first incomplete step, and the statuses follow from
   per-step completion rather than from a single "how far did she get" number.
   Both are locked down by regression tests, and the browser check was proven to
   catch the bug by temporarily reinstating the old behaviour.

---

## 9. Verification performed

### Automated

| Suite | Result |
|---|---|
| Frontend | **13 suites / 217 tests passed** |
| Backend | **32 suites / 1332 tests passed**, three consecutive runs |
| Frontend production build | Compiled successfully |
| Frontend lint | 0 errors; 1 pre-existing unrelated warning (`utils/__tests__/caseFlow.test.js:80`) |

The backend has no lint configuration or script; `npx eslint` cannot be run
against it as shipped.

### Real browser — public surface (20/20 passed)

Anonymous visits to every Women Safety page, the chooser, both login forms,
registration, and the internal console. Confirmed redirects, absence of role
vocabulary, zero uncaught page exceptions, and zero unexpected failed network
requests.

### Real browser — Safety Profile save-and-continue (13/13 passed)

Registering, typing a real address, and pressing **Save and continue**:

| Check | Result |
|---|---|
| Lands on the setup flow after registering | **PASS** |
| The profile step offers a "Save and continue" button | **PASS** |
| It is disabled while the form is empty, not falsely clickable | **PASS** |
| It enables once an address is typed | **PASS** |
| Pressing it swaps the address form for the contact form | **PASS** |
| The address form is gone; the contact fields are on screen | **PASS** |
| The contact step then advances too, routing to Home when setup completes | **PASS** |
| No console errors throughout | **PASS** |

Two of these checks first reported a false pass, and were corrected rather than
trusted:

- Waiting for the words "emergency contact" proves nothing, because the stepper
  lists every step label on every screen. The check now waits for the primary
  contact field itself to exist.
- A URL match written as `/\/women-safety\/home/` inside a JavaScript template
  literal collapses to `//women-safety/home/` — a comment — which made the
  assertion permanently false. It now uses a plain string comparison.

### Real browser — full authenticated journey (48/48 passed)

Run in headless Chrome against a real backend and its own database, using a real
browser geolocation fix (not a stub), with console errors and failed requests
watched throughout:

- Registration collects name, mobile, email and password, asks for no identity
  document, and creates a real session.
- Signing in **with a mobile number** reaches her personal home.
- All seven destinations open; navigation exposes no internal module.
- The journey wizard takes a real fix, refuses to advance without one, records
  her destination, requires a review step, and starts only from the final step.
- With no map key the app says so, draws no canvas, and invents no distance or
  ETA.
- Tracking claims "Live" only alongside a count of updates really sent; the
  origin is labelled as captured on her own device.
- SOS is one click away during a journey and never claims anyone has been
  notified.
- Signing out returns to the safety sign-in.
- An internal account is refused, the refusal does not name the internal role,
  **and no session token is stored**.

---

## 10. Classification summary

| Area | Status |
|---|---|
| Separate entry points, routing and navigation | **PASS** |
| Native sign-in, ownership, rate limiting, uniform failures | **PASS** |
| Profile, movement, journey, SOS, contacts, history pages | **PASS** |
| Location-tracking honesty | **PASS** |
| Session-expiry handling stays inside the product | **PASS** |
| Server-authoritative auth capabilities | **PASS** |
| Real browser verification (public + authenticated) | **PASS** |
| Google Maps rendering, routing and place search | **REQUIRES CONFIGURATION** |
| Firebase sign-in for Firebase-owned accounts | **REQUIRES CONFIGURATION** (client key *and* server Admin SDK) |
| Onboarding profile and emergency-contact capture | **PASS** — save-and-continue advances, verified in a real browser |
| Background tracking on a locked device | **REQUIRES CONFIGURATION** — real HTTPS and a physical device |
| OTP verification, SMS, voice, push, dispatch, responder directory | **BLOCKER** — not implemented, and deliberately not simulated |

---

## 11. Outstanding before production

1. Supply and enable the Google Maps key and APIs.
2. Configure Firebase **on both sides together** — client public key *and*
   `FIREBASE_SERVICE_ACCOUNT`. Configure one without the other and registration
   is unavailable.
3. Exercise background tracking on a real HTTPS origin and a physical device,
   including permission denial.
4. Decide how OTP, SMS, push and responder integration will actually be
   delivered. None of them exist today.

---

WOMEN SAFETY SEPARATE PRODUCT FLOW COMPLETE DETECTRA
