# Women Safety — Part 3: Check-In, "I Feel Unsafe" and SOS

Part 1 (registration, onboarding) and Part 2 (`docs/women-safety-safe-journey.md`,
journey creation) are documented separately. This document covers what a woman
can do **while** a journey is running.

## The three buttons, and why there are exactly three

The active journey screen shows one green, one amber and one red action. They
mean three different things and are never merged into a single "help" button,
because a woman who is fine, a woman who is uneasy and a woman in danger need
three very different responses from the system.

| Action | Colour | What it does | What it does **not** do |
| --- | --- | --- | --- |
| **I'm safe** | green | Confirms she is fine and continuing. Records a check-in. | Never creates an emergency, never contacts anyone. |
| **I feel unsafe** | amber | Asks for a reason, offers an optional free-text account, attaches her position, raises a real alert. | Never escalates to SOS, never contacts police. |
| **SOS — emergency help** | red | Reuses the existing SOS flow. | Never decides anything on her behalf. |

**"I'm safe"** asks *"Are you safe and continuing your journey?"* and offers
`Yes, I'm Safe` and `Cancel`. It is a confirmation, not a claim: nothing is sent
until she presses the button, and `Cancel` leaves the journey untouched.

**"I feel unsafe"** is the one that carries weight, so it asks for a reason
before doing anything. A responder receiving an alert with no reason cannot
prioritise it, and a woman who is scared may not know how to describe what is
happening — hence a category list plus a free-text field that may be left empty.

## What the unsafe alert actually does

`POST /api/v1/safe-journeys/:journeyId/unsafe` creates a **real**
`EmergencyEvent` of type `THREAT_REPORT`, status `TRIGGERED`, priority `HIGH`,
with the journey linked to it. It is not a note, not a flag, and not a silent
entry in a log — a responder sees it in the same queue as an SOS.

The reason and her own words are stored twice, deliberately:

- `SafeJourney.unsafeReasonCategory` / `unsafeReason` / `unsafeDetails` for the
  journey record.
- The event's `description` for the responder queue, so the context travels
  with the alert even if the journey is later concluded.

### The location rule

The alert carries **where she is when she presses the button**, resolved in
this order and nothing else:

1. the live device fix she supplied with the alert;
2. otherwise the most recent check-in that actually has coordinates;
3. otherwise **no location at all**.

The journey's `source` is deliberately never used as a fallback. It is the
starting point, and reporting it as her current position would send a responder
to the wrong place while looking authoritative. With no position, the responder
sees "Location not shared", which is true and actionable — her account of what
is happening is still there.

A fix whose device capture time is hours old, or dated in the future, is
discarded rather than stored as current, and the refusal is recorded in the
audit as `staleFixDiscarded`. A fix with **no** capture time is still accepted,
because the request arriving at the server is itself evidence of recency, and
stripping the position from a real emergency to enforce a nicety would be the
worse failure. That case is recorded as `live_untimed` so the audit never
overstates certainty.

GPS permission being refused does **not** block the alert. The location line
says so, and she can still raise it.

### Pressing it twice

The second press reuses the same event rather than creating a second one. If it
carries a newer real fix, the position is refreshed so a responder is not left
looking at where she used to be. The alert's original time is preserved
(`SafeJourney.unsafeAt`), and the reuse is audited.

## What the woman is told

> Your alert is now available to the authorized Safety Responder.

This is the only claim made, and it is the only one the system can support.
There is **no** push, SMS or email integration, and no police or emergency
service connection, so the interface never says an alert was "sent", "notified"
or "dispatched" to anyone, and never tells her help is on the way. The post-
alert screen says this in plain words and points her at the local emergency
number if she is in immediate danger.

The time shown is the server-recorded time from the event, not the device clock,
so what she sees always matches what a responder sees.

The alert state survives a page reload: it is rebuilt from the server, so a
refreshed tab cannot make a raised alert disappear from her screen.

## SOS

SOS reuses the existing `POST /api/v1/emergency/trigger` flow. Nothing about it
was rebuilt for this part.

- An SOS raised from inside a journey links that journey automatically, so the
  responder sees the destination and vehicle alongside the emergency. The link
  is resolved server-side against the authenticated user, so a crafted request
  cannot attach somebody else's journey.
- A second open SOS is refused with `409` rather than creating a duplicate.
- An SOS **after** an unsafe report is its own separate `SOS` event, still
  linked to the journey. The unsafe alert does not absorb it or downgrade it:
  "I feel unsafe" and "help now" are different facts and both stay on record.
- The success screen states the emergency is recorded and available in the
  Detectra response queue, and says plainly that Detectra does not contact the
  police.

## What a responder sees

Attention items are no longer a type-and-time line. Each one carries what is
needed to decide, without opening anything:

- who the woman is, the event type and status, and how long ago it was raised;
- the alert's own position, with accuracy; failing that, the last known
  position, labelled as such; failing that, a neutral "Location not available",
  because the server withholds positions from viewers who are not cleared for
  them and the card must not guess why;
- her destination and the vehicle she is travelling in, **including the
  registration number** — the plate is treated exactly like the location and is
  disclosed only to a viewer already cleared to see where she is;
- the reason category, her short reason, and her account;
- her expected arrival time, check-in count and last check-in.

The linked-journey card on the event detail page carries the same facts.

## Priority rules

- An open unsafe report outranks a late arrival. The background sweep that
  marks journeys `DELAYED` will not touch a journey she has reported unsafe,
  because doing so would erase the fact that she asked for help from her own
  screen and from the responder queue.
- The missed-check-in sweep already skips journeys with an existing emergency,
  so an unsafe journey is never silently concluded as a missed check-in either.

## Security and audit

- `reportUnsafe` requires `JOURNEY_TRACK`, and every journey action is scoped
  to the authenticated owner. Another woman receives `403` and cannot check in,
  report unsafe, complete or abort a journey she does not own.
- `userId`, `journeyId`, `eventId` and `reportedBy` supplied in a request body
  are ignored. The alert is always recorded against the authenticated user and
  the journey that was actually looked up.
- Out-of-range or non-finite coordinates are dropped, never stored.
- A concluded journey (`COMPLETED`, `ABORTED`, `MISSED_CHECK_IN`) cannot be
  checked in or reported unsafe.
- `vehicleNumber` and the last known position are withheld from viewers without
  location clearance, including auditors. Being allowed to *read* an event is
  not permission to see *where* she is, and the last known position is gated on
  the same decision as the registration number. Check-in count and check-in
  time survive, since neither reveals a position.

Audited with the existing identifiers — no new event names were invented:

| Audit | Meaning |
| --- | --- |
| `JOURNEY_CHECKED_IN` | She confirmed she is safe. |
| `JOURNEY_FEELS_UNSAFE` | She reported feeling unsafe, with reason category, location provenance and whether details were recorded. |
| `LOCATION_SHARED` | A position was disclosed to responders, with provenance and the route it came through. |
| `SOS_TRIGGERED` | She raised an SOS. |

Location disclosure is audited as its own act, separate from the alert, so
"where she was" and "when she asked for help" are separately reconstructable.

## Known limitations

These are stated in the interface as well as here, so she is never misled:

- no push, SMS or email notification, and no police or emergency-service
  dispatch;
- no configured geocoding or map provider, so a destination is typed rather
  than searched, and a position is shown as coordinates;
- location sharing is one-way: a responder sees the last known position, and
  there is no live tracking view of a woman who is still travelling.

## Verification

- `backend/__tests__/emergency.service.test.js` — the Part 3 block covers
  check-in fidelity, location precedence and refusal of stale fixes, duplicate
  alert reuse, description content, responder summary fields, vehicle-number
  authorization, cross-user `403`s, client-controlled identity fields, and that
  an SOS after an unsafe report stays a real SOS.
- Full backend suite: 23 suites, 978 tests passing.
- `frontend` production build compiles with no warnings.
