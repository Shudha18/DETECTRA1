# Women Safety — Part 6: Safety Officer Real-Time Operational Dashboard

A responder opening this screen has one question. Everything on it exists to
answer it:

> **Which women safety situations currently require my attention?**

The role is the existing `SAFETY_RESPONDER`. No new role was created, no
permission was widened to make the dashboard convenient, and the same
`EmergencyEvent` / `SafeJourney` / `SafetyEscalation` records from parts 1–5 are
what the screen reports on.

## The five cards are counts, and they come from the server

```
🔴 ACTIVE SOS            FEEL UNSAFE            OVERDUE JOURNEYS
🟠 FEEL UNSAFE           🟠 OVERDUE JOURNEYS    🟢 ACTIVE JOURNEYS
   (orange)                 (orange)               (green)
📋 OPEN ESCALATIONS      🟢 ACTIVE JOURNEYS
```

`GET /api/v1/emergency/responder/dashboard` returns exactly this:

```json
{
  "counts": {
    "activeSos": 3,
    "feelUnsafe": 2,
    "overdueJourneys": 5,
    "activeJourneys": 41,
    "openEscalations": 4
  },
  "requiresAttention": 14,
  "escalationAccess": true,
  "asOf": "2026-09-30T16:04:11.482Z"
}
```

**Why not count the events the page already loaded.** The previous board derived
its cards from the 100 newest events in the feed. That number is wrong the
moment the queue outgrows the page: with 412 live journeys and 3 simultaneous
SOS, a capped client count reports fewer emergencies than are actually open. An
under-reported emergency board is worse than no board, because it looks calm.
Every count here is a real `countDocuments` / eligible-id count against the whole
collection.

**The overdue count cannot disagree with the overdue list.** Both call the same
`_overdueAttentionFilter` / `_eligibleOverdueJourneyIds` pair that part 4
introduced, so a journey attached to a still-open emergency is excluded from both,
and a journey whose emergency has been RESOLVED or CANCELLED returns to the count
because the trip is late again and the emergency is over.

**A failed count is not a zero.** If the request fails, the cards render `—` with
"count not available" and a visible error, never `0`. A board that quietly shows
zero emergencies because the network dropped is the single most dangerous screen
in the product.

**Real time** means a 30-second poll, gated on `document.visibilityState ===
'visible'`, torn down on unmount, plus the existing manual refresh. A responder
works this screen while something is happening; the alternative is a board that is
only as current as the moment somebody thought to reload it.

### What the counts endpoint deliberately does not return

No names, no coordinates, no event ids, no journey ids, no timestamps beyond
`asOf`. An aggregate is not a browse endpoint: this surface reveals *that* three
emergencies exist, never to whom or where. That is also why part 3's rule still
stands — **there is still no direct responder journey listing.** A test asserts
the serialised payload contains no 24-character hex string and no coordinate, so
this cannot erode quietly.

## The three sections

### 🔴 Active SOS

Each row: type, name, **current or last location**, linked journey, vehicle,
time, reason, status — and the four actions, all server-checked:

| Action | Backend effect |
| --- | --- |
| Acknowledge | `TRIGGERED/CONFIRMED → ACKNOWLEDGED`, self-assigns if unassigned |
| Respond | `→ RESPONDING`, assigns the responder |
| Escalate | `→ ESCALATED`, reason required |
| Resolve | `SAFE/ACKNOWLEDGED/RESPONDING → RESOLVED` |

Red is reserved for this and for `USER_FEELS_UNSAFE`. Delivery is tracked to the
Detectra response centre only; the panel says so, because a board that implies
dispatch capability it does not have is how somebody stops calling.

### 🟠 Feel Unsafe

Its own panel and its own list, because "I feel unsafe" is a report *type*, not
something you find by scanning journey badges inside a general queue. Each row
shows name, location, linked journey, **reason** (the `FEEL_UNSAFE_REASONS`
category: followed, threats, personal space, driver behaviour, dangerous
environment, health, other), her description, and time. The same four responder
actions are on the detail page; the list itself never mutates an event.

### 🟠 Overdue Journeys — attention, not alarm

Each row: name, **from → to**, expected arrival, **current time**, vehicle, last
known location, status, and an explicit `🟠 ATTENTION REQUIRED` badge. The panel
leads with:

> **Being late is not an emergency, not a crime, and does not contact the police.**

The wording in this feature is part 4's rule held over: no "she is in danger",
no "missing", no red. The actions are Acknowledge, Escalate attention, Abort
(removes the expectation), and a visibly **disabled** `Contact User — unavailable`,
because no push, SMS or call exists in this deployment and a button that silently
does nothing is worse than an absent one.

**From is shown; last known location is not.** The origin is text the woman
typed ("Home"), which is not a position — a responder needs to read a late trip as
"Home → Andheri station" to judge it. Her position is withheld, because an overdue
journey has **no emergency event behind it**: location sharing is the emergency
path, and opening it here would turn a lateness queue into a tracking tool. The
row says `Last known location · not shared` rather than pretending the field does
not exist.

## Escalation

`Forward to Police` / `Forward to Legal Officer` / `Forward to Both`, plus
Reason, Priority and Summary, creates a real `SafetyEscalation` document with a
`PENDING` status, `escalatedBy` from the session, a status-history entry, and
`POLICE_ESCALATION_CREATED` / `LEGAL_ESCALATION_CREATED` audit lines.

**It does not contact anybody.** The dialog says: *"This records an internal
escalation for follow-up. The source event status is not changed, and no external
agency is automatically notified."* The word "Forward to" describes where the
record is addressed; no HTTP call to any police system exists in this codebase,
and none is simulated.

Identity is never client-supplied: `womanRef` and `womanSnapshot` come from the
source event, an anonymous report is never de-anonymized, and location is copied
only when the creator could already see it.

## Security — the role matrix

Server-enforced, pinned by tests, for all nine roles named in the brief plus
`SUPER_ADMIN`:

| Role | Dashboard | List events | Acknowledge | Overdue queue | Create escalation | List escalations |
| --- | --- | --- | --- | --- | --- | --- |
| `SAFETY_RESPONDER` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `SUPER_ADMIN` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `SENIOR_OFFICER` | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `SUPER_OFFICER` | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `INVESTIGATION_OFFICER` | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `AUDITOR` | ❌ | ✅ (no location) | ❌ | ❌ | ❌ | ❌ |
| `WOMEN_USER` | ❌ | own only | ❌ | ❌ | ❌ | ❌ |
| `FORENSIC_OFFICER` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `LEGAL_OFFICER` | ❌ | ❌ | ❌ | ❌ | ❌ | legal/both only |
| `COURT_USER` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `READ_ONLY_OFFICER` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

Two deliberate asymmetries:

- **The dashboard is narrower than the queue it summarises.** A senior or super
  officer can read the overdue queue and run an emergency, but is not on the
  responder board. A live "who needs help right now" count for an investigator or
  an auditor is a different product decision from a responder working a queue, and
  it is the responder's screen.
- **Escalation is its own authority.** A senior officer can work an emergency and
  still cannot forward a woman to the police.

`escalationAccess` is returned with the counts so a client can never render a
forbidden queue as a confident `0`.

The matrix lives in the test file as a **table**, and one test asserts the table
still matches `ROLE_PERMISSIONS`. A permission added anywhere for convenience
fails the suite instead of quietly widening the emergency board.

## UI

Command-centre layout: a live-counts strip, the five cards, a "requires
immediate attention" panel before the full queue, and the per-type panels.
Red = a real emergency. Orange = attention. Green = normal. Nothing is red for
merely being late.

Icons per the brief: `ShieldCheck` / `ShieldExclamation`, `MapPin`, `Clock`,
`ExclamationTriangle`, `User`, `Truck`, `Map`, `Scale`, `BuildingOffice2`,
`BellAlert`.

Two substitutions, because `@heroicons/react@2.2.0` ships neither a `SirenIcon`
nor a `NavigationIcon`: `BellAlertIcon` stands in for the siren on the Active SOS
card, and `MapIcon`/`TruckIcon` stand in for navigation. Everything else is the
named icon. Inventing non-existent imports would have broken the build.

## A bug the tests found

`overdueJourneys` was first wired straight to `_eligibleOverdueJourneyIds`, so the
"count" was an **array of journey ids**. It would have rendered a card showing two
ObjectIds — leaking identities through an endpoint whose entire purpose is to
expose none, and printing them as a comma-joined string. The assertion that the
payload contains no hex string caught it. It is now `.then(ids => ids.length)`.

## Known limitations

- counts are polled every 30s, not pushed; a WebSocket/SSE feed is not implemented
- no direct responder journey browse, by design — journeys are reachable only
  through an authorized event
- no position for an overdue journey, by design (no emergency event exists)
- `Contact User` is unavailable: no push, SMS, email or call channel exists
- escalations are internal records; no police or legal system is contacted
- a woman's `source`/`destination` are her own words, so they are unnormalised
  free text and not geocoded

## Verification

- `backend/__tests__/emergency.service.test.js` — Part 6 block: the full 11-role
  matrix against dashboard / listEvents / acknowledge / overdue queue; the matrix
  itself checked against `ROLE_PERMISSIONS`; a denied board read audited as
  `UNAUTHORIZED_EMERGENCY_ATTEMPT`; counts proven to come from
  `countDocuments` rather than a capped page; a journey attached to an open
  emergency excluded from the overdue count and returned when that emergency
  closes; the payload proven to carry no identity, location, hex id or extra
  field; the overdue row proven to expose `source` while still withholding
  position and registration.
- `backend/__tests__/emergency.route.contract.test.js` — Part 6 block: the
  literal path is not swallowed by `/:eventId`, every role is authenticated, the
  five counts arrive with no invented fields, and a service denial surfaces as 403
  rather than an empty dashboard.
- `backend/__tests__/women-registration-and-escalations.test.js` — the escalation
  half of the matrix over all 11 roles: create and list, with legal scoped to
  legal/both targets.
- Full backend suite: **24 suites, 1069 tests passing**.
- `frontend` production build compiles clean.

Live HTTP smoke testing was not possible: MongoDB is unreachable on
`127.0.0.1:27017`.
