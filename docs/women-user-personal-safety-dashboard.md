# WOMEN_USER Personal Safety Dashboard

Scope of this work: what a `WOMEN_USER` can see and do in DETECTRA, and the
server-side rules that make that true. No new roles were created. `WOMEN_USER`
and `SAFETY_RESPONDER` are the only roles involved, and every other role's
experience is unchanged.

---

## 1. The problem this fixed

A woman signing in to DETECTRA was landing in the middle of the agency's own
investigation tooling. Four independent faults combined:

| Where | Fault |
| --- | --- |
| `backend/src/utils/constants.js` | `ROLE_PERMISSIONS[WOMEN_USER]` included `cases.view`, `documents.*`, `evidence.*`, `safety.view` and `safety.emergency_view`. |
| `frontend/src/hooks/useAuth.js` | `getDashboardPath()` sent her to `/women/dashboard`, which renders `WomenUserDashboard` — role manuals, AI corpus search, workflow chain. |
| `frontend/src/routes/AppRoutes.jsx` | `/demo-guide` was gated on `ALL_ROLES`, so internal process documentation was open to any signed-in account. |
| `backend/src/routes/*.routes.js` | 18 Workflow, 3 Sharing and 8 AI routes had no permission or role check at all. |

Navigation was the visible symptom. The navigation was also the *only* thing
that was wrong with the navigation — hiding menu items would not have closed the
routes behind them.

---

## 2. The rule the product is built on

A `WOMEN_USER` is a person using a personal safety service. She is not an
investigator, employee, police officer, administrator, legal user or responder,
and the product must not imply otherwise.

Three consequences, applied consistently:

1. **She sees no internal module, in navigation or by URL.**
2. **She reads only her own data.** Not "her own data plus other women's
   data", not aggregates about other women.
3. **Nothing on her screens claims a capability the deployment does not have.**

---

## 3. Permissions

`WOMEN_USER` now holds exactly three permissions:

```js
PERMISSIONS.EMERGENCY_TRIGGER
PERMISSIONS.EMERGENCY_CONTACTS_MANAGE
PERMISSIONS.JOURNEY_TRACK
```

That is the entire list. Removed: `cases.*`, `documents.*`, `evidence.*`,
`workflow.*`, `audit.*`, `users.*`, `safety.view` and `safety.emergency_view`.

`safety.emergency_view` deserves a note, because removing it initially looked
like it broke a promise. That permission is the **responder's response board** —
the feed of every woman's emergencies. Removing it does not stop her seeing her
own SOS: she reads her own event by id, and her overall state from
`/safety-profile/safety-status`. She was never entitled to the board.

---

## 4. Server-side boundary

`denyWomenUser(moduleName)` in `backend/src/middleware/rbac.js` is mounted
around every internal module in `backend/src/routes/index.js`:

- `403`
- `message`: `This area is not part of your personal safety service.`
- `errors.code`: `WOMEN_USER_INTERNAL_MODULE`
- `errors.redirectTo`: `/women-safety/home`
- every denial is written to the audit log

Covered: users, cases, documents, workflow, evidence, audit, security,
breakglass, sharing, AI, admin, forensic requests, senior reviews, legal
reviews, super reviews, court reviews, safety escalations.

The responder-only Emergency operations (queue, dashboard, patterns,
acknowledge/respond/assign/escalate/priority/evidence) are refused the same way,
and `/safety/respond` refuses her explicitly.

**This is the security boundary.** The client redirect in §6 is a usability
measure only.

---

## 5. What she may read, and what she may not

### Allowed (all owner-scoped, identity taken from the token only)

| Endpoint | Returns |
| --- | --- |
| `GET /api/v1/safety-profile` | her profile |
| `GET /api/v1/safety-profile/safety-status` | one derived headline for her own records |
| `GET /api/v1/safety-profile/official-contacts` | DETECTRA's published contacts |
| `GET /api/v1/safety-profile/my-movement` | whether sharing is on, plus one position |
| `GET /api/v1/emergency/:eventId` | her own SOS, by id |
| `POST /api/v1/emergency/trigger` | raise SOS |
| `/api/v1/emergency/:eventId/{mark-safe,cancel,share-location,stop-location,are-you-safe,advisory}` | her own event |
| `/api/v1/safe-journeys/*` | her own journeys |
| `/api/v1/emergency-contacts/*` | her own contacts |

### Refused

| Refused | Why |
| --- | --- |
| `GET /api/v1/emergency` (the feed) | a platform-wide list. She has no own-scoped list, not even filtered to her own rows: a feed is a navigation surface, and it would sit one click from the responder's version of the same screen. |
| `GET /api/v1/emergency/patterns` | aggregate analysis over the safety population. Not personal safety information. |
| `GET /api/v1/emergency/responder/dashboard` | would reveal how many other women are in trouble. |
| `GET /api/v1/emergency/attention/*` | the responder's overdue working view. |
| every internal module in §4 | not hers. |

### IDOR / BOLA

`backend/__tests__/women-user-personal-safety-boundary.test.js` creates two real
women and asserts woman A cannot reach woman B's journey, check-in, SOS,
contacts, location sharing or movement.

`getEvent` needed a real fix rather than a test change. Three iterations:

1. The `EMERGENCY_VIEW` pre-check sat in front of the fetch, so removing the
   permission stopped her reading **her own** SOS — a real functional regression.
2. Deleting the pre-check fixed that but was worse: the fetch was then
   unscoped, turning the endpoint into an event-id existence oracle with a
   database round-trip on the denied path.
3. The shipped version branches. A caller **without** `EMERGENCY_VIEW` gets an
   owner-scoped query, `findOne({ eventId, reportedBy: user.id })`, plus a
   re-check of ownership on the loaded document. A caller **with**
   `EMERGENCY_VIEW` keeps the responder path unchanged.

The refusal is `404`, not `403`, so a refused attempt cannot be used to discover
which event ids are real. The attempt is still audited, because a woman
repeatedly reaching for other women's events is exactly what an access log
exists to show. The response is identical to a non-existent id, and that
equivalence is asserted directly.

---

## 6. Client-side navigation

Two changes, because hiding menu items was never going to be enough.

**`PersonalSafetyLayout`** (`frontend/src/components/safety/PersonalSafetyLayout.jsx`)
is a separate layout with four destinations: Home, Journey, Contacts, SOS. It is
not a filtered `Sidebar`. There is no Cases, Workflow, Evidence, Audit, AI,
Admin, responder queue or Demo Workflow Guide in it, and no disclosure that
those exist. It shows no role badge — a role badge invites the reading that she
is a kind of agency employee.

**`InternalRoute`** (`frontend/src/routes/InternalRoute.jsx`) wraps
`ProtectedRoute` on every internal module route. A `WOMEN_USER` is sent to
`/women-safety/home`; an anonymous visitor still goes to `/login`. The order is
auth → `WOMEN_USER` → permissions, so she never sees the internal `/forbidden`
page, which is written in RBAC language and links to a dashboard she does not
have. The home screen explains the bounce in one plain sentence.

`WomenSafetyPageShell` branches on the signed-in role, because it is shared by
both her screens and the internal ones: she gets `PersonalSafetyLayout`, every
other role keeps the existing `Layout` unchanged.

`/women/dashboard` and `/women/profile` are now `SUPER_ADMIN` only. The internal
oversight console is not a survivor's dashboard.

Mobile-first: a fixed bottom bar, 64px minimum targets, SOS permanently
reachable at the same distance on every screen.

---

## 7. Honesty about capabilities

There is no continuous tracking, no SMS provider, no voice dispatch, no push, no
geocoding and no police integration in this deployment. Nothing may imply
otherwise.

### Location

`GET /safety-profile/my-movement` projects **one** check-in, never the trail,
and identity comes only from the token.

- No journey → no position, and an explicit "not sharing".
- Journey in progress → the most recent check-in, labelled with its timestamp
  and age.
- **Journey ended** (completed, aborted, expired, missed check-in) → **no
  coordinates at all**. The trip is still described so she can see it finished,
  but a position next to a completed trip is a location she never asked to keep
  seeing.

The freshness field is named `isFresh`, not `isLive`. A check-in recorded
seconds ago is not a live GPS feed, and the copy never says it is. The panel also
states outright that DETECTRA does not track her continuously and does not keep
a history of where she has been.

### Contacts

`GET /safety-profile/official-contacts` reads server configuration only. The
client has no hard-coded number and no fallback, because a wrong emergency number
is worse than an honest gap.

```
SAFETY_EMERGENCY_NUMBER
SAFETY_EMERGENCY_NUMBER_LABEL
SAFETY_OFFICER_CONTACT
SAFETY_OFFICER_CONTACT_LABEL
SAFETY_OFFICER_CONTACT_HOURS
```

Unset defaults read `"Emergency contact number is not configured."` and
`"Women Safety Officer contact is not configured."` The panel then states which
channels are **not** wired up, including the one that matters most:

> DETECTRA does not contact the police for you. If you are in danger, call your
> local emergency number.

There is no responder directory. A woman is never shown other responders or
other women.

### Overdue is attention, not an emergency

`_journeyAttention()` is the single derivation, shared by the journey list and
`safety-status`. A journey past its expected arrival is `ATTENTION`. It never
creates an emergency, a case, an escalation, a notification or any contact with
anyone.

This fixed a real inconsistency: `safety-status` previously read only the stored
journey status, so a late `ACTIVE` journey showed as normal while the journey
list showed it as overdue. Two screens on one deployment disagreed about whether
she was late.

---

## 8. Tests

| Suite | Covers |
| --- | --- |
| `backend/__tests__/women-user-personal-safety-boundary.test.js` | 66 tests: permissions, internal API denial, own-data access, IDOR/BOLA, movement minimisation, overdue, SOS honesty, contact configuration, data minimisation |
| `frontend/src/routes/__tests__/women-user-navigation-boundary.test.js` | 36 tests: dashboard target, absence of internal navigation, every internal route redirecting her, other roles unaffected, responder layout unchanged |
| `frontend/src/components/safety/__tests__/home-honesty-panels.test.js` | 13 tests: no position after a journey ends, no "live" claim, no number when unconfigured, no police-dispatch claim |

Backend: **28 suites / 1253 tests passing.** Frontend: **4 suites / 83 tests
passing.** Production build passes.

Existing tests that encoded the old behaviour were corrected rather than
deleted, each with a comment recording why the old expectation was wrong. The
`WOMEN_USER` role in the emergency authorization matrix is retained throughout —
what changed is the values, and the service test that had claimed a woman has an
own-scoped event feed now asserts she is refused one.

One fixture bug worth recording: the boundary suite asserted that woman A's
refusal did not contain B's coordinates, while the fixture wrote them to
`lastLocation` — not a schema field, so Mongoose dropped them and the assertion
passed for the wrong reason. Fixed to `location`, which made the assertion real
and caught a genuine `getEvent` regression.

---

## 9. Not done, deliberately

- No new roles. `WOMEN_SAFETY_OFFICER`, `POLICE` and `WOMEN_ADMIN` were
  considered and rejected: a survivor is not staff, and modelling her as staff
  is what produced the original fault.
- No real integrations. No number is displayed until an operator configures one.
- No movement history screen, because no movement history is stored.
- No "reported cases" view. Overdue is attention, and an SOS is not a case; the
  product never implied otherwise and does not now.
