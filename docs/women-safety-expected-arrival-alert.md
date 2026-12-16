# Women Safety — Part 4: Expected Arrival, Overdue Attention and the Responder Queue

Part 3 (`docs/women-safety-check-in-and-unsafe-flow.md`) covers what a woman
can do while a journey is running. This document covers what happens when the
clock runs out, and what a Safety Responder is shown when it does.

The single rule the whole feature rests on:

> **Being late is not an emergency, not a crime, and not a police dispatch.**

Everything below follows from that sentence, including what the system
deliberately does *not* do.

## The two tiers, and the grace period in between

A journey is created with an `expectedArrivalAt` (Part 2) and a
`delayThresholdMinutes` grace period, defaulting to 10 minutes and settable per
journey between 1 and 120. Two attention tiers are derived, never stored as a
status of their own:

| Tier | When | Status field | What a responder sees |
| --- | --- | --- | --- |
| **ON_TIME** | before `expectedArrivalAt` | `ON_TRACK` / `CHECKED_IN` | nothing |
| **OVERDUE** | at or after `expectedArrivalAt` | unchanged | orange attention item |
| **DELAYED** | more than `delayThresholdMinutes` past `expectedArrivalAt` | `DELAYED` | orange attention item, marked past the grace period |

The grace period is what separates "she is a couple of minutes behind" from
"something is worth a human's time". Exactly on the boundary the journey is
still `OVERDUE`; `DELAYED` needs strictly more than the grace period, which
keeps a 5-minute grace period from firing on a rounding error.

`overdueAt` records when she first went past her ETA, so the fact that she was
late survives a later check-in. Delay evaluation is skipped for a journey that
is already `DELAYED`, has no `expectedArrivalAt`, or is
`USER_FEELS_UNSAFE` — an unsafe alert is never downgraded to lateness.

## What a woman sees

An overdue journey shows an **orange** banner above the actions:

> **YOUR JOURNEY IS OVERDUE** — Your expected arrival time has passed by about
> N minutes. This is only a timing reminder — it is not an emergency, and
> nobody has been alerted. Let us know below if you are still on your way.

The banner states a fact about a clock. It does not use alarm language, does
not suggest anyone is looking for her, and does not claim help is on the way.

### The four actions

`I'm still travelling` appears **only** while a journey is overdue, above
`I'm safe`, because it is the action that actually fits the situation. It opens
a short dialog and nothing else:

| Action | Colour | What it does | What it does **not** do |
| --- | --- | --- | --- |
| **I'm still travelling** | cyan | Records a check-in and re-bases the expected arrival on the server clock. | Never raises an alert, never contacts anyone. |
| **I'm safe** | green | Confirms she is fine. | Never creates an emergency. |
| **I feel unsafe** | amber | Raises a real `THREAT_REPORT` alert. | Never escalates to SOS, never contacts police. |
| **SOS — emergency help** | red | Reuses the existing SOS flow. | Never decides anything on her behalf. |

`POST /api/v1/safe-journeys/:journeyId/still-travelling` accepts an optional
live position under exactly the same rules as any other check-in, and location
permission being refused never blocks her from updating her arrival time. The
new expected arrival is `now + estimatedDurationMin` — her own estimate from the
start of the journey, not a system guess. With no duration on record, the grace
period is used as a deliberately modest window.

The lateness is resolved rather than erased: `overdueAt`, `delayedAt` and the
responder's attention dispositions are reset for the new cycle, while the
**previous** expected arrival, the new one and the check-in stay in the
`JOURNEY_CONTINUED` audit record.

**An open unsafe alert is not cleared by this action.** A timing update makes no
claim about her safety, so only an explicit "I'm safe" or a responder resolving
the event may conclude that. The journey stays `USER_FEELS_UNSAFE` and the audit
records `unsafeAlertPreserved: true`.

## What a responder sees

`GET /api/v1/emergency/attention/overdue` is an **attention queue**, not an
emergency queue, and it says so in its own payload: `classification:
"ATTENTION_ONLY"` and `notAnEmergency: true`, so a client cannot present it as
an emergency feed by accident. It lives in its own panel on the dashboard, in
orange, separate from the red emergency attention list — that separation is the
interface expression of the rule at the top of this document.

Each item offers four controls:

| Control | Behaviour |
| --- | --- |
| **View Journey** | Expands destination, journey duration, vehicle *type*, her own route notes, check-in count and time, and the grace period. |
| **Contact User** | Present but permanently disabled, labelled unavailable. |
| **Acknowledge** | Records which responder picked it up, once; re-acknowledging does not overwrite the first. |
| **Escalate** | Requires a typed reason. Marks the item as needing more attention. |

`Contact User` is disabled because **no outbound channel to the woman exists in
this project** — no push, no SMS, no call. Firebase Phone Auth verifies a number
the woman already has; the server never sends to it. A button that appears to
work and does nothing is worse than one that says it cannot.

"Escalate" here means *this late journey deserves more attention*, and the audit
records `scope: 'responder_attention_only'`, `emergencyCreated: false`,
`caseCreated: false`, `policeNotified: false`. It creates no event, no case, and
no notification. Client-supplied `target`, `priority` and responder identity in
the body are inert: the responder is whoever the token says, and the only field
read is `reason`.

### Privacy

A journey in this queue has no emergency event behind it, so there is no consent
basis for either of these, and both are withheld:

- **position** — no coordinates, no last known location;
- **vehicle registration number** — vehicle *type* only.

Name, destination, timings, check-in count and her own route notes remain: that
is enough to judge lateness, and nothing more. No phone number, no email.

Journeys that **do** have an emergency event are excluded from this queue. Both
linkages are checked: the journey's own `emergencyEventId`, and the event's
`relatedJourneys` — an SOS links itself through the event and deliberately
leaves the journey record untouched, so checking only the journey field would
list an active SOS here as well. Such a journey belongs in the emergency queue,
where the real actions live, and must never be "escalated" as though it were
merely late. An event that is `RESOLVED` or `CANCELLED` no longer shadows the
journey.

## Audits

Existing identifiers were reused wherever they fitted; four are new, because
none of these acts had one:

| Audit | Meaning |
| --- | --- |
| `JOURNEY_OVERDUE` | First recorded lapse of the expected arrival time. |
| `JOURNEY_CONTINUED` | She said she is still travelling; previous and new expected arrival. |
| `JOURNEY_ATTENTION_ACKNOWLEDGED` | A responder picked the item up. |
| `JOURNEY_ATTENTION_ESCALATED` | A responder raised the level of attention on it. |

## Escalation to police, honestly

There is no `POLICE` role in this project and none was added. The only path to
a police record is the pre-existing `SafetyEscalation` record, which:

- requires a **real** `EmergencyEvent` — an overdue journey has none, so a late
  journey cannot reach it at all;
- is a controlled internal record created by a Safety Responder, **not** a
  dispatch — nothing is sent to any external service;
- targets a `POLICE` destination that requires configuration this project does
  not have.

Anyone reading "escalate" on a late journey should read it as "needs a human
now", which is exactly what the UI says in its own words.

## Known limitations

- no push, SMS, email or telephone contact with the woman, and no dispatch to
  police or emergency services;
- no automatic re-computation on a schedule — the overdue and delayed tiers are
  written when the journey is read (by her or by a responder), so a journey
  nobody opens has no persisted `overdueAt` until then;
- the overdue queue is a flat list, not an investigation tool: no clustering of
  repeated lateness for the same woman, and no history beyond the audit log;
- no configured geocoding or map provider, so a destination is typed and a
  position is shown as coordinates.

## Verification

- `backend/__tests__/emergency.service.test.js` — the Part 4 block covers the
  expected arrival itself, the `OVERDUE` boundary, the grace boundary, the
  configurable grace period, a journey with no expected arrival, concluded and
  unsafe journeys being left alone, `"I'm still travelling"` re-basing and
  preserving an open unsafe alert, the previous arrival in the audit, an SOS not
  being double-listed, a resolved event no longer shadowing its journey, the
  queue's privacy gates, responder acknowledgement, escalation refusing to
  create any police record or case, and client-supplied identity/priority being
  inert.
- `backend/__tests__/emergency.route.contract.test.js` — the Part 7 block
  covers the four new routes: still-travelling coordinate validation, the
  attention queue being responder-only and self-classifying, acknowledge taking
  no client identity, and escalate rejecting a blank reason.
- Full backend suite: 23 suites, 1020 tests passing.
- `frontend` production build compiles with no warnings.

Live HTTP smoke testing of this flow was not possible in this environment:
MongoDB was not reachable on `127.0.0.1:27017`.
