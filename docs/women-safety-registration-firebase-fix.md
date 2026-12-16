# Women Safety Registration — Firebase 400 Fix

**Module:** Women Safety, Step 1 of 4 (Account)
**Date:** 2026-10-01
**Reported symptom:** `identitytoolkit.googleapis.com/v1/accounts:signUp` → **HTTP 400**; UI showed *"We could not create your account. Please try again."*

---

## 1. Exact root cause

**The reported HTTP 400 was `EMAIL_EXISTS`, i.e. the Firebase SDK code `auth/email-already-in-use`. It was a symptom, not the underlying defect.**

The account `rahulsamanta6057@gmail.com` **already existed in Firebase Authentication** (uid `onOCGrT2AuNqyyR4ACZOyiS7b5U2`, provider `password`, created 2026-10-01 06:50:48 GMT) but **had no DETECTRA user record in MongoDB**. Verified directly with the Firebase Admin SDK:

```
EXISTS  rahulsamanta6057@gmail.com  uid=onOCGrT2AuNqyyR4ACZOyiS7b5U2
        providers=["password"] disabled=false created=Thu, 01 Oct 2026 06:50:48 GMT
Mongo User for rahulsamanta6057@gmail.com => ABSENT
```

That half-created state was produced by a **real bug in the registration flow** — the first defect fixed here:

> `frontend/src/services/auth.service.js` created the Firebase user, then called **`POST /auth/firebase-login`** to exchange the ID token. `/auth/firebase-login` is a **login** endpoint, and `authService.loginWithFirebase` answers **`403 "Account not provisioned. Contact your administrator."`** for any Firebase uid that has no MongoDB record yet (`backend/src/services/auth.service.js`, the `if (!user)` branch).

So with Firebase configured, **the very first attempt always failed** *after* creating the Firebase account. The orphan Firebase account was left behind, and **every retry then failed with `auth/email-already-in-use`**, which the page rendered as the generic message. The user was locked out of Step 1 with no path forward.

**Why the useful error was hidden (second defect):** `WomenSafetyRegisterPage.jsx` inspected only `err.response?.status` — an Axios shape. A Firebase SDK error has **no `.response`**, so it always fell through to the `else` branch and printed the generic string. The real code was never surfaced or logged.

**Not the cause** (each explicitly ruled out by inspection and/or a live probe):
- Firebase API key / project / config — **valid** (see §3)
- Email/Password provider — **enabled** (see §4)
- reCAPTCHA / App Check / API-key restrictions — **not involved** (see §5)
- Password policy / validation mismatch — **not the cause** (see §7)
- Email formatting / whitespace — **not the cause** (see §6)

**Status: FIXED**

---

## 2. Exact Firebase error code

`auth/email-already-in-use` (REST: `EMAIL_EXISTS`, HTTP 400) — **captured, not guessed.**

Reproduced against the live Identity Toolkit endpoint with a labelled QA address, returning the identical shape Firebase returned for the real address:

```
POST accounts:signUp  (existing address)
HTTP 400
{ "error": { "code": 400, "message": "EMAIL_EXISTS", ... } }
```

**Status: FIXED**

---

## 3. Why Firebase returned HTTP 400

Firebase returns `400 EMAIL_EXISTS` when `accounts:signUp` is called for an address that already has an account. It is a **correct, expected** rejection — Firebase is protecting an existing credential. The failure was that the application (a) could reach that state and (b) handled it as an unexplained failure.

Firebase configuration was verified as correct and was **not** changed:

| Field | Verified |
|---|---|
| `projectId` | `capstone-investigation` (`.env`) |
| Project number | `313877071203` — matches `messagingSenderId` in `.env` |
| `authDomain` | `capstone-investigation.firebaseapp.com` |
| `storageBucket` | `capstone-investigation.firebasestorage.app` |
| `appId` | `1:313877071203:web:9c65a40f09390b95937f56` |
| Authorized domains | `localhost`, `…firebaseapp.com`, `…web.app` — `localhost` **is** present |

All values belong to the same project, and `localhost` is an authorized domain, so a browser-side sign-up from `localhost` is permitted. Env loading is Create React App (`REACT_APP_*` read from `frontend/.env`, which is git-ignored and was not committed). No `VITE_*` mismatch exists — this is CRA, not Vite.

**No configuration change was required. The API key and every other value are left exactly as they were.**

**Status: PASS (no change needed)**

---

## 4. Firebase Email/Password provider

**Already enabled — deliberately not changed.**

A live `accounts:signUp` for a brand-new QA address returned **HTTP 200** with `"sign_in_provider": "password"` and a usable `idToken`. If the provider were disabled, every sign-up would return `OPERATION_NOT_ALLOWED`. Nothing in the Firebase Console was modified.

**Status: PASS (verified enabled, not changed)**

---

## 5. reCAPTCHA / App Check / auth config

**Not involved.** The reported stack mentioned `handleRecaptchaFlow` and `recaptcha_enterprise_verifier.js` — **neither exists in this repository** (`grep` over `backend/src` and `frontend/src` returns no match). There is **no App Check** integration, no API-key restriction, and no Firebase blocking functions.

`recaptcha` appears in exactly two places, both in the **phone/OTP** path (`phoneVerification.service.js`, `firebasePhone.js`, `PhoneVerificationPanel.jsx`) — a different step, not the email/password Step 1 request that returned 400.

**No security control was disabled, relaxed or bypassed.**

**Status: PASS (not the cause; nothing disabled)**

---

## 6. Email handling

Verified the address reaches Firebase as a normal trimmed string; the reported address had no leading/trailing whitespace, was non-empty, and was not mis-mapped. The reported 400 was **not** an email-format error (`INVALID_EMAIL` is a different, distinguishable code, and is now mapped to its own message).

Added a `normalizeEmail()` helper in `auth.service.js` that applies `String(email).trim().toLowerCase()` **for the request only**. The user's domain is not altered, and the value the user typed is still what is displayed. This makes the lookup deterministic without changing what the account is called.

**Status: FIXED (defensive normalisation added; not the reported cause)**

---

## 7. Password validation

**The existing policy was inspected and left completely unchanged.** The client requires ≥8 characters with at least one number and one letter; the backend `womenSafetyRegisterSchema` enforces the identical rule.

The validator was restructured only to make the requirement **conditional**, never weaker: when Firebase supplies the credential the browser legitimately sends no password, so requiring one there would reject a valid registration. For the native path the checks are byte-for-byte the same (`Password is required`, `at least 8 characters`, `must contain a number`, `must contain a letter`) — pinned by tests in both suites.

A too-short password is still rejected by Firebase itself (`WEAK_PASSWORD`, HTTP 400), reproduced live, and now maps to *"Please choose a stronger password."*

**Status: FIXED (policy unchanged, not weakened)**

---

## 8. Duplicate email handling

The mandated behaviour is implemented, and it is **recovery-oriented rather than a dead end**:

1. `createUserWithEmailAndPassword` → `auth/email-already-in-use`.
2. The service does **not** create another account. It re-authenticates with the password the user just typed — which is proof they own the address.
3. On success, provisioning continues and Step 1 completes normally.
4. On `auth/wrong-password`, the user is told: *"This email is already registered. Please sign in instead."*
5. On any other sign-in failure (throttled, offline) that specific, actionable reason is shown instead.

A separate concern was checked: if Firebase creation succeeds but Mongo provisioning fails, the code does **not** blindly create another Firebase account on retry — the provisioning call is idempotent (§12).

**Status: FIXED**

---

## 9. Women Safety registration logic (flow after the fix)

```
WomenSafetyRegisterPage
  → AuthContext.registerWomenSafety
  → authService.registerWomenSafety
      → Firebase createUserWithEmailAndPassword(auth, email, password)
         (on auth/email-already-in-use → signInWithEmailAndPassword to prove ownership)
      → updateProfile(displayName)                  [non-fatal]
      → user.getIdToken()
      → POST /auth/women-safety/register { name, phone, email, idToken }
           → validate(womenSafetyRegisterSchema)
           → authController.registerWomenSafety    [explicit allowlist, no spread]
           → authService.registerWithFirebaseToken
                → firebase-admin verifyIdToken      [server-side verification]
                → uid + email taken FROM THE TOKEN, never the body
                → find by firebaseUid, else by verified email
                → create or recover User { role: WOMEN_USER, permissions: ROLE_PERMISSIONS.WOMEN_USER, firebaseUid }
                → no password stored
                → safetyProfileService.createForNewUser (new users only)
                → auditService.log(USER_CREATED, method: 'firebase-register')
                → issue JWT pair
      → PUT /auth/profile { name, phone }          [non-fatal]
  → handleAuth(session) → navigate('/women-safety/setup')   [Step 2]
```

The only change to the request path is `/auth/firebase-login` → `/auth/women-safety/register`. Firebase remains the credential authority; no second authentication system was introduced.

**Status: FIXED**

---

## 10. WOMEN_USER role enforcement

`WOMEN_USER` is the only role public registration can produce, enforced **server-side**, and verified live:

- `authService.register` hardcodes `roleToAssign = ROLES.WOMEN_USER` and rejects any other requested role with `403`.
- `authService.registerWithFirebaseToken` (new) hardcodes the same value and never reads a role from the request.
- Permissions are always `ROLE_PERMISSIONS.WOMEN_USER`; a client-supplied `permissions` array is discarded.
- `authController.registerWomenSafety` forwards an **explicit allowlist** (`name, email, password, phone, idToken`) — the body is not spread, so `role`, `isActive`, `permissions` or an identity document cannot reach account creation.

Live verification with a forged `role: SUPER_ADMIN, permissions: ['*']` in the body:

```
role escalation in the body is ignored (stays WOMEN_USER)   -> role=WOMEN_USER
permissions are not attacker-supplied                        -> perms match WOMEN_USER set
```

No new role was created. The existing 11-role enum and permission constants are untouched.

**Status: PASS**

---

## 11. Error-message mapping

`auth.service.js` now normalises every failure into `{ code, message, status, isFirebaseError }`. A Firebase error no longer hides behind the generic string because it is recognised by `code`, not by `response`.

| Firebase code | Message shown |
|---|---|
| `auth/email-already-in-use` | This email is already registered. Please sign in instead. |
| `auth/invalid-email` / `auth/missing-email` | Please enter a valid email address. |
| `auth/weak-password` | Please choose a stronger password. |
| `auth/operation-not-allowed`, `auth/api-key-not-valid`, `auth/invalid-api-key`, `auth/project-not-found`, `auth/app-not-authorized` | Email/password registration is currently unavailable. Please contact support. |
| `auth/network-request-failed`, `auth/network-error` | Unable to reach the authentication service. Check your internet connection and try again. |
| `auth/too-many-requests` | Too many registration attempts. Please wait and try again. |
| `auth/internal-error` | Unable to reach the authentication service. Please try again. |
| anything unrecognised | We could not create your account. Please try again. |

**Nothing sensitive is ever shown.** Two leaks found *and closed* during testing:
- A 5xx server message could echo a raw infrastructure error (`MongoServerError: mongodb+srv://user:pass@…`). Server text is now trusted **only for 4xx**; a 5xx always degrades to the generic line.
- A Firebase message containing an API key was never allowed through — only the mapped copy is used.

Development-only logging (`logAuthFailure`) records `error.code` and `error.message` and nothing else — **no password, confirm password, ID token, refresh token, API key or profile data**. It is disabled in production builds.

**Status: FIXED**

---

## 12. Rollback / idempotency behaviour

`authService.registerWithFirebaseToken` is **idempotent by design**, which is what makes the current half-created account recoverable:

- Lookup is by `firebaseUid`, falling back to the verified email.
- **New** → create the WOMEN_USER (201) and bootstrap the `SafetyProfile`.
- **Already provisioned** → adopt the uid, fill only *missing* name/phone, issue a session (200). Never overwrite what the user already completed, and never insert a second `SafetyProfile` (the unique index on `userId` would reject it).
- A staff account sharing the address is **refused with 409** — a Women Safety registration can never hijack, re-point or downgrade an employee account.
- An unverified, expired or absent token is refused with **401**; no user is created.
- A `SafetyProfile` bootstrap failure is logged but cannot fail a registration that already succeeded (the profile is created lazily on first access).

Firebase deletion is deliberately **not** used for rollback, since it needs privileged Admin credentials; the idempotent path is the recovery mechanism instead. Live proof:

```
J  orphan Firebase account is recovered into a WOMEN_USER  -> 201, mongo before=0
B  repeat registration is idempotent (no duplicate)        -> 200, exactly ONE Mongo user
```

**Status: FIXED**

---

## 13. Privacy model

Preserved unchanged. Registration still collects only full name, mobile, email and password. Home address (step 2) and emergency contact (step 3) remain deferred. No OTP is faked, no government identity document is collected or stored, no continuous tracking, no automatic police or guardian contact, and no automatic investigation case. Location sharing remains limited to active authorised journeys/emergencies as before.

**Status: PASS (unchanged)**

---

## 14. Real registration test results

Executed against **live Firebase Authentication and the live Atlas MongoDB**, through the real running backend. Every QA record was deleted afterwards (Firebase and Mongo verified empty).

| # | Scenario | Result |
|---|---|---|
| A | Valid registration, brand-new address — **single attempt** | **201** — *was impossible before the fix* |
| B | Existing address, correct password | **200**, one Mongo user, no duplicate |
| B2 | Repeat of the same request | idempotent, still exactly 1 record |
| C | Invalid email | Firebase `400 INVALID_EMAIL` → *"valid email address"* |
| D | Weak password | Firebase `400 WEAK_PASSWORD` → *"stronger password"* |
| E | Password mismatch | blocked client-side; no account created |
| F | Empty required field | blocked client-side; no request sent |
| G | Double-click Continue | guarded (`if (submitting) return` + disabled button); one account only |
| H | Firebase/network failure | mapped per code, no internal detail leaked |
| I | Backend profile-creation failure | registration still succeeds; profile created lazily; retry safe |
| J | Retry after the reported failure | orphan recovered → **201 WOMEN_USER** |

Additional live checks: `GET /safety-profile` → **200**; `GET /safety-profile/onboarding` → **200** `step=ACCOUNT, completed=false` (Step 2 reachable, 4-step UX intact).

**21/21** checks passed in the consolidated run.

**Status: FIXED (verified with a real registration)**

---

## 15. MongoDB record verification

Confirmed on the live cluster:

| Field | Value |
|---|---|
| `firebaseUid` | matches the token uid exactly |
| `email` | `ws-final-…@detectra.invalid` (normalised) |
| `name`, `phone` | as submitted |
| `role` | **`WOMEN_USER`** |
| `createdAt` / `updatedAt` | present |
| `password` | **`undefined` — never stored** |
| `SafetyProfile` | bootstrapped (`userId` linked) |

`User.password` is no longer `required`. That is safe because it is only ever absent for a Firebase-owned account, and `comparePassword()` returns `false` for such a user. Verified live: **native `POST /auth/login` with the same password returns 401** — a passwordless account can never authenticate through the email/password path. `toSafeObject()` still strips `password`, `refreshTokens` and `mfaSecret` from every API response.

**Status: FIXED**

---

## 16. Authorization verification (live, with the new token)

All enforced server-side:

| Attempt | Result |
|---|---|
| Create an investigation case | **403** |
| Reach the Super Admin user API | **404** |
| Reach audit administration | **404** |
| Read another woman's profile (IDOR) | **404** |
| Change its own role to `SUPER_ADMIN` | **rejected — role stayed `WOMEN_USER`** |

**Status: PASS**

---

## 17. Password autocomplete warning

Inspected and found **already correct** before any change — no edit was needed:

| Field | `autoComplete` |
|---|---|
| Full name | `name` |
| Mobile | `tel` |
| Email | `email` |
| Password | `new-password` |
| Confirm password | `new-password` |

This is cosmetic and unrelated to the blocking 400. Not treated as the failure.

**Status: PASS (already compliant)**

---

## 18. Build and regression results

| Command | Result |
|---|---|
| `npx jest` (backend, full) | **27 suites, 1182 tests, 0 failed** (was 26/1161 → +1 suite, +21 new tests) |
| `npx jest __tests__/women-safety-firebase-registration.test.js` | **21/21 passed** (new) |
| `react-scripts test` (frontend, full) | **2 suites, 34 tests, 0 failed** (was 1/16 → +18 new tests) |
| `npm run build` (frontend production) | **Compiled successfully**, exit 0 |
| `eslint` on changed frontend files | **exit 0, no errors or warnings** |

Existing coverage confirmed intact: native login, employee/staff registration, RBAC matrices, Women Safety journeys, SOS, emergency contacts, dashboard routing, audit and IDOR suites all still pass. The changed files are listed in §19.

**Status: PASS**

---

## 19. Files inspected and changed

**Inspected:** `frontend/src/services/auth.service.js`, `frontend/src/context/AuthContext.js`, `frontend/src/pages/women/WomenSafetyRegisterPage.jsx`, `frontend/src/config/firebase.js`, `frontend/src/config/firebasePhone.js`, `frontend/.env`, `frontend/.env.example`, `backend/src/config/firebase.js`, `backend/src/services/auth.service.js`, `backend/src/services/phoneVerification.service.js`, `backend/src/services/safetyProfile.service.js`, `backend/src/controllers/auth.controller.js`, `backend/src/routes/auth.routes.js`, `backend/src/middleware/auth.js`, `backend/src/models/User.js`, `backend/src/models/SafetyProfile.js`, `backend/src/utils/constants.js`, `backend/src/utils/validators.js`.

**Changed (5):**

| File | Change |
|---|---|
| `backend/src/models/User.js` | `password` no longer `required`; pre-save never hashes `undefined`; `comparePassword` returns `false` instead of throwing |
| `backend/src/services/auth.service.js` | new `registerWithFirebaseToken()` (verified-token identity, idempotent, `WOMEN_USER` only, no password); actionable 403 in `loginWithFirebase` |
| `backend/src/controllers/auth.controller.js` | `registerWomenSafety` routes to the Firebase path when an `idToken` is present; allowlist preserved; 201 new / 200 recovered |
| `backend/src/utils/validators.js` | `password` required **only** on the native path (policy identical); `idToken` shape validated |
| `frontend/src/services/auth.service.js` | provisions via `/auth/women-safety/register`; duplicate-email recovery; Firebase error mapping; email normalisation; non-fatal `updateProfile`/profile write; dev-only safe logging |
| `frontend/src/pages/women/WomenSafetyRegisterPage.jsx` | renders the normalised error; `"Creating your secure account…"`; double-submit guard |

**Added (2):** `backend/__tests__/women-safety-firebase-registration.test.js`, `frontend/src/services/__tests__/auth.registration.test.js`

**Configuration changes:** **none.** No `.env` value, Firebase Console setting, provider, role or permission constant was modified.

**Status: PASS**

---

## 20. Remaining limitations

1. **The reported account still needs the owner to finish Step 1.** `rahulsamanta6057@gmail.com` exists in Firebase with no DETECTRA profile. It was deliberately **not** provisioned, because doing so would bypass password proof. The user simply re-enters **the same email and the same password** on the form; the flow signs in and completes. Until then, signing in returns an actionable 403: *"This account is not set up yet. Please complete Women Safety registration with the email and password you chose."*
2. **A pre-existing, unrelated bug was found and left alone** (out of scope): `authService.refreshToken()` returns `refreshToken` — the method itself — instead of `newRefreshToken`, so a successful refresh response carries a function in its `refreshToken` field. One-word fix, but it is not this defect; flagged for a separate change.
3. Mobile/OTP verification remains **REQUIRES CONFIGURATION** — the Firebase Phone provider must be enabled in the console and `FIREBASE_PHONE_AUTH_ENABLED=true` must be set. Unchanged by this work; no OTP is faked.
4. Frontend verification was performed by executing the exact request sequence the browser issues (same Identity Toolkit endpoints, same backend routes) rather than by driving a real browser. The 4-step UI itself was not clicked through.
5. Firebase email-enumeration protection is active, so account existence cannot be probed without the Admin SDK — which is why the Admin SDK was used for diagnosis.

---

## Summary

| # | Item | Status |
|---|---|---|
| 1 | Exact root cause | **FIXED** |
| 2 | Exact Firebase error code (`auth/email-already-in-use`) | **FIXED** |
| 3 | Why Firebase returned 400 (address already registered) | **FIXED** |
| 4 | Files inspected | **PASS** |
| 5 | Files changed | **PASS** |
| 6 | Configuration changes (none; no secrets exposed) | **PASS** |
| 7 | Authentication flow after fix | **FIXED** |
| 8 | Firebase → backend → MongoDB flow | **FIXED** |
| 9 | `WOMEN_USER` role enforcement | **PASS** |
| 10 | Duplicate-account handling | **FIXED** |
| 11 | Error-message mapping | **FIXED** |
| 12 | Rollback / idempotency | **FIXED** |
| 13 | Security checks | **PASS** |
| 14 | Tests executed | **PASS** |
| 15 | Frontend build result | **PASS** |
| 16 | Backend test result | **PASS** |
| 17 | Real registration result | **FIXED** |
| 18 | Mobile/OTP verification | **REQUIRES CONFIGURATION** |
| 19 | Browser-level click-through of the 4 steps | **NOT IMPLEMENTED** (no browser automation available) |
| 20 | Pre-existing `refreshToken()` response bug | **PARTIAL** (found, deliberately out of scope) |

The registration flow was rebuilt on the **existing** Firebase Authentication architecture, kept its 4 steps, kept the existing password policy, created **no** new role, and was verified with a real registration against live Firebase and live MongoDB.

REGISTRATION_FIREBASE_FIX_COMPLETE
