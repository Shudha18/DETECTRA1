# DETECTRA — Women Safety: First-Time Registration & Private Safety Profile

**Scope:** the Part 1 first-run journey for a woman who has never used DETECTRA —
public entry → registration → 4-step onboarding → safety home → start/monitor a Safe Journey.

**Classification legend:** `IMPLEMENTED` · `REQUIRES CONFIGURATION` · `DEVIATION`

---

## 1. What this feature is

A new woman needs one thing before any safety feature is useful: a private profile and a
trusted contact. This is that path. It is deliberately **additive** — nothing existing was
rebuilt.

| Concern | Decision |
| --- | --- |
| New role | **None.** The existing `WOMEN_USER` is reused. The role count is still 11. |
| New emergency status | **None.** The home status is a *presentation* over existing `SafeJourney.status` / `EmergencyEvent.status`. |
| New contact store | **None.** Primary + guardian go into the existing `EmergencyContact` collection via `emergencyService.createContact`. |
| New journey lifecycle | **None.** Journey start/check-in/unsafe/complete reuse `/safe-journeys` unchanged. |
| New case type | **None.** Unrelated to the investigation/case/evidence side of the platform. |
| Identity documents | **Never collected.** No Aadhaar, no government ID, no document upload. |
| Fake data | **None.** No seeded profiles, no demo emergency events, no simulated SMS. |

---

## 2. Routes

### 2.1 Public (unauthenticated)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/women-safety` | Public entry page explaining the service. |
| `POST` | `/api/v1/auth/women-safety/register` | Rate-limited, validated, creates `WOMEN_USER` only. |

### 2.2 Authenticated, owner-only

All of the following are `authenticate` + `requireRole(WOMEN_USER)`:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/safety-profile` | Read own profile. |
| `PUT` | `/api/v1/safety-profile` | Whitelisted partial update (address, photo reference). |
| `GET` | `/api/v1/safety-profile/onboarding` | Server-derived 4-step progress with labels. |
| `POST` | `/api/v1/safety-profile/onboarding/step` | Complete one step; order is enforced. |
| `GET` | `/api/v1/safety-profile/phone-verification` | Whether real verification is possible right now. |
| `POST` | `/api/v1/safety-profile/phone-verification/start` | Provider handoff. `503` when unconfigured. |
| `POST` | `/api/v1/safety-profile/phone-verification/confirm` | Accepts **only** a provider-signed ID token. |
| `GET` | `/api/v1/safety-profile/safety-status` | The single derived home status. |

There is deliberately **no** route that accepts a user id in the path, query or body.

### 2.3 Frontend

| Path | Access |
| --- | --- |
| `/women-safety` | Public |
| `/women-safety/register` | Public |
| `/women-safety/setup` | `WOMEN_USER` |
| `/women-safety/home` | `WOMEN_USER` |
| `/women-safety/journey` | `WOMEN_USER` |

The route guard uses `WOMEN_USER` alone — **not** the usual `WOMEN_ROLES` that includes
`SUPER_ADMIN` — because the backend refuses `SUPER_ADMIN` on this surface. Guard and API agree.

Entry points: a "Women Safety" section on the landing page, a nav link, and a "My Safety Home"
item in the Women Safety sidebar section.

---

## 3. The 4 steps

Progress is **derived from stored data**, never from a value the client declares. The server
returns each step's label and state, and the frontend renders whatever it is given, so the
indicator cannot drift from the truth.

| Step | Complete when |
| --- | --- |
| `ACCOUNT` | Always — the verified token itself proves the account exists. |
| `SAFETY_PROFILE` | A home address with a non-empty `addressLine` is stored. |
| `EMERGENCY_CONTACT` | A primary emergency contact exists. |
| `READY` | Both of the above. |

Skipping is impossible: `POST { step: 'READY' }` on a fresh account returns
`400 STEP_OUT_OF_ORDER`, and a step that did not actually change anything returns
`400 STEP_INCOMPLETE` rather than a false success.

---

## 4. Security properties

These are enforced and covered by tests, not just intended.

**Owner-only, with no override.** The route gate and the service guard both refuse any role
other than `WOMEN_USER`. This includes `SAFETY_RESPONDER` and `SUPER_ADMIN` — a responder has
every safety permission in the platform, and an admin has no explicit restriction, yet neither
may read a survivor's home address, mobile number or contacts. The service guard also audits the
attempt as `UNAUTHORIZED_SAFETY_PROFILE_ATTEMPT` at `HIGH` severity, in case the surface is ever
reached by another path.

**Identity is never client-controlled.** Every lookup is keyed on `req.user.id`, which comes from
the verified token. A `userId` in the body or query is ignored, and the serialized profile does
not include a `userId` field at all — there is nothing for the browser to echo back.

**Writes are whitelisted.** `updateMyProfile` reads only `homeAddress` and `profilePhotoUrl`.
Sending `onboardingStep`, `onboardingCompletedAt` or `phoneVerification` in the body changes
nothing. The mobile number is deliberately not editable here either: it is a sign-in credential,
so it goes through `/auth/profile`, not the safety surface.

**Registration forwards an allowlist.** The controller passes `{ name, email, password, phone }`
to `authService.register` — it does **not** spread `req.body`. A client-supplied `role`,
`isActive`, `permissions`, `aadhaarNumber` or any invented field cannot reach account creation.

**Mobile verification cannot be faked.** There is no `code`/`otp` parameter anywhere: the only
accepted proof is a Firebase-signed ID token, and the verified `phone_number` claim must match
the number already on her own account. The number used for a verification attempt is read from
the account, not from the request, so one woman cannot start verification for another's number.

**Audited.** Every read, write, step completion and refused attempt is written to the existing
audit log with the new `SAFETY_*` events.

---

## 5. The safety status

`GET /safety-status` returns one of four **presentation** values, most urgent first, plus the
real underlying records under `source` so the UI can never overstate what the data supports.

| Status | Derived from | Tone |
| --- | --- | --- |
| `SOS_ACTIVE` | An `EmergencyEvent` in `TRIGGERED`/`CONFIRMED`/`ACKNOWLEDGED`/`RESPONDING`/`ESCALATED` | red |
| `ATTENTION` | A journey in `DELAYED`/`MISSED_CHECK_IN`/`USER_FEELS_UNSAFE` | amber |
| `JOURNEY_ACTIVE` | A journey in `ACTIVE`/`ON_TRACK`/`CHECKED_IN` | sky |
| `SAFE` | None of the above | green |

A resolved event does not keep claiming `SOS_ACTIVE`, and an active emergency outranks an active
journey. Red is used only for the SOS state; every other tone is deliberately calm.

---

## 6. Mobile verification — `REQUIRES CONFIGURATION`

Firebase Phone Auth is **not** enabled on this deployment, and the feature reports that honestly
rather than pretending.

Firebase Phone Auth is a *client* flow: the browser calls `signInWithPhoneNumber` behind a
reCAPTCHA, Firebase sends the SMS, and the client library returns an ID token. The Admin SDK
cannot send an SMS. So the server's job is to **verify** the token, not to issue a code.

To enable it:

1. Firebase Console → Authentication → Sign-in method → enable **Phone** (add test numbers for
   local development).
2. Backend `.env`: `FIREBASE_PHONE_AUTH_ENABLED=true`.

Until both are done, `start` returns `503` with an actionable reason, the profile records
`REQUIRES_CONFIGURATION`, and the UI says so while still letting her complete every other step.
**No OTP is ever fabricated and no number is ever marked verified on the client's say-so.**

Frontend notes are in `frontend/.env.example`. No new client-side key is needed; the existing
`REACT_APP_FIREBASE_*` values are reused by `src/config/firebasePhone.js`.

---

## 7. DEVIATION: email is required

The design asked for an **optional** email address. In this codebase it is **required**, and
registration reflects that.

Reason: `User.email` is `required` + `unique`, and login is email/password based. Making it
optional means changing the identity model, the login path and a migration for existing users —
well outside Part 1 and risky to do silently. The safer choice for a first release is to require
it and record the deviation. The mobile number is still captured separately and is what the
safety service uses to reach her.

---

## 8. Privacy wording

The notice shown in-product is deliberately careful. It says access is governed by "authorized
safety personnel ... according to your safety settings and the platform's access controls", and
makes no absolute promise. Specifically it does **not** claim police can track anyone, and it
states plainly that:

- location is shared while a journey or emergency is active — **not continuously**;
- emergency contacts are **never** called or messaged automatically.

---

## 9. Tests

`backend/__tests__/women-safety-profile.test.js` — 48 tests, no database writes, models mocked.

| Group | Covers |
| --- | --- |
| Authentication | 401 on every new route without a token, and no data read. |
| Role gate | 7 unrelated roles refused on read, 2 on write, plus the service-level guard and its `HIGH`-severity audit. |
| Identity binding | Body `userId` ignored, query `userId` ignored, no `userId` in the response, 403 when another woman touches a journey. |
| Whitelisted writes | Photo-only update allowed, address without a line rejected, mobile not editable, `onboardingStep`/`phoneVerification` unwritable. |
| Onboarding | Labels come from the server, `READY` cannot be skipped, unknown step rejected, missing contact rejected, contact created through the existing service, guardian optional. |
| Mobile verification | `REQUIRES_CONFIGURATION` when off, `503` on start, no OTP returned, client `phone` ignored, an `otp`/`code` is not accepted, never marked `VERIFIED`. |
| Derived status | `SAFE`/`JOURNEY_ACTIVE`/`ATTENTION`/`SOS_ACTIVE`, emergency outranks journey, resolved event clears, scoped to the token id. |
| Registration | Allowlist forwarding, role stripped, no document field required or forwarded, weak password/email/missing phone rejected. |

Full backend suite: **942 passing across 23 suites**. Frontend production build compiles clean
with `CI=true` (warnings are errors).

Also verified by hand against a running server: register → profile → step 2 → step 3 → `READY` →
status; journey start → `JOURNEY_ACTIVE`; "I feel unsafe" → `SOS_ACTIVE`; check-in →
`ON_TRACK`; complete journey; second woman sees only her own empty profile and gets `403` on
another woman's journey.

---

## 10. Files

**Backend (new)** — `models/SafetyProfile.js`, `services/safetyProfile.service.js`,
`services/phoneVerification.service.js`, `controllers/safetyProfile.controller.js`,
`routes/safetyProfile.routes.js`, `__tests__/women-safety-profile.test.js`.

**Backend (edited)** — `utils/constants.js` (onboarding steps, phone statuses, safety-status
presentation, `SAFETY_*` audit events), `utils/validators.js` (register/profile/onboarding/phone
schemas), `models/index.js`, `routes/index.js`, `routes/auth.routes.js`,
`controllers/auth.controller.js`, `services/auth.service.js` (profile bootstrap), `.env.example`.

**Frontend (new)** — `pages/women/{WomenSafetyEntryPage,WomenSafetyRegisterPage,
WomenSafetySetupPage,WomenSafetyHomePage,WomenSafetyJourneyPage,
WomenSafetyPublicShell}.jsx`, `components/safety/{SafetyProgressSteps,SafetyStatusCard,
SafetyHowItWorks,SafetyPrivacyNotice,SafetyActionButton,PhoneVerificationPanel}.jsx`,
`services/safetyProfile.service.js`, `config/firebasePhone.js`.

**Frontend (edited)** — `services/auth.service.js`, `context/AuthContext.js`, `hooks/useAuth.js`,
`routes/AppRoutes.jsx`, `components/common/Sidebar.jsx`, `pages/HomePage.jsx`, `.env.example`.

---

## 11. Known limitations

- Mobile verification is `REQUIRES CONFIGURATION` until Firebase Phone Auth is enabled (§6).
- Email is required, not optional (§7).
- The onboarding "Ready" step is reached as soon as the address and contact exist, so the
  confirmation screen is brief; a woman who returns later lands on the home screen.
- Profile photo is stored as an optional URL reference only; there is no upload widget, so no
  new file-storage surface was introduced.
- Location permission is required to start a journey. The existing backend refuses a typed
  starting point, so when permission is denied the UI says so instead of substituting
  coordinates.
