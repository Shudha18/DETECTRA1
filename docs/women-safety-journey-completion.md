# Women Safety — Part 5: Safe Journey Completion

Part 3 covers what a woman can do while a journey runs, Part 4
(`docs/women-safety-expected-arrival-alert.md`) covers what happens when the
clock runs out. This document covers the last step: arriving, and what the
system does and does not conclude because of it.

The rule this feature rests on:

> **She arrived. That is a fact about a journey — not a fact about a threat.**

Almost every decision below follows from that one sentence.

## The action

The active journey screen shows a calm, secondary action, deliberately below
the three alert actions because reaching a destination is not an alert:

> **I reached safely**
> **[ COMPLETE JOURNEY ]**

It opens a confirmation, because a journey should not be closed on a single tap.
The dialog says three things before she presses the button:

- **Monitoring stops.** No further check-ins are expected for this trip.
- **Her position at arrival is recorded**, or plainly not, if she declined
  location — a refusal never blocks completing a journey.
- **Any safety alert on the journey stays open**, because arriving somewhere is
  not proof that a threat has passed.

`POST /api/v1/safe-journeys/:journeyId/complete` takes an optional position
(`lat`, `lng`, `accuracy`, `capturedAt`) validated under exactly the same rules
as any other check-in.

## What the server does

Everything below is computed server-side. Her device clock is never trusted for
any of it.

| Step | Detail |
| --- | --- |
| Actual arrival | `completedAt` = the server's clock. Returned to her as `actualArrivalAt`. |
| Status | `COMPLETED`, using the existing `SAFE_JOURNEY_STATUSES`. No new status invented. |
| Duration | `actualDurationMin` = `completedAt − startedAt`. |
| Versus expectation | `minutesVsExpected`, `arrivedEarly`, `arrivedLate` — a plain fact about a clock. |
| Final position | A check-in with `method: 'COMPLETED'`, carrying accuracy and capture time. Optional. |
| Monitoring | `nextCheckInAt = null`. |
| Audit | `JOURNEY_COMPLETED` with all of the above. |

The journey is **never deleted**. It stays in her history under the existing
retention and privacy rules, and the lateness facts (`overdueAt`, `delayedAt`)
stay with it, because "she was 20 minutes late and arrived safely" is the truth
about that trip.

## Automatic closure

Once she confirms, the journey stops being active in every place that matters:

- **Location updates stop.** The completion request carries one final position
  and nothing watches for another. On the client, the position captured for the
  completion is released and the journey page asks the device for nothing
  further once there is no active journey. There is no background polling
  anywhere in this feature, before or after — `useDeviceLocation` takes a
  one-shot fix on demand, so there was no watcher to leak.
- **Monitoring stops.** `nextCheckInAt = null` means the missed-check-in sweep
  can never raise a `MISSED_CHECK_IN` emergency for a trip she has finished.
- **Overdue evaluation stops.** A concluded journey is skipped by
  `_evaluateJourneyDelay`, and `_journeyAttention` reports it `ON_TIME`, so no
  `JOURNEY_OVERDUE` audit line is ever written for a finished trip.
- **It leaves the responder's attention queue**, which selects active statuses
  only, and it can no longer be acknowledged or escalated — both refuse a
  concluded journey.

## What the woman sees

```
✅ JOURNEY COMPLETED
   You reached safely.

   From              19.05, 72.87
   To                Andheri station
   Vehicle           PRIVATE_CAR · MH12 AB1234
   Started           Mar 4, 7:20 PM
   Expected arrival  Mar 4, 7:40 PM
   Actual arrival    Mar 4, 7:50 PM
   Duration          30 min

   [ Back to Safety Home ]
```

Every line is a stored fact or arithmetic on stored timestamps. Nothing on this
screen is inferred client-side. If she arrived late it says so in one line,
because hiding it would be its own small dishonesty.

The completion record is held in state and shown as this summary rather than
letting the list silently re-render, so that arriving and seeing the trip
disappear into a list does not feel like the record was lost rather than kept.

## Safety responder

The journey leaves the active queues, and its history remains visible only under
the existing authorization rules — that is, through an event the responder is
already cleared to view, never from a direct journey browse. A completed journey
is not shown as an active emergency, because it is not one.

## Edge cases

| Case | Behaviour |
| --- | --- |
| Completes **before** the expected arrival | Completed normally. `arrivedEarly: true`, `minutesVsExpected` negative. Not an error. |
| Completes **after** the expected arrival | Completed normally, lateness history preserved. Not an error, no extra alert. |
| No expected arrival on record | Completed. `minutesVsExpected: null` — nothing to compare, so nothing is claimed. |
| Previously pressed **I'M SAFE** | Completed. The earlier check-in and `lastCheckInAt` remain in the record. |
| Previously pressed **I FEEL UNSAFE** | The **journey** completes. The `THREAT_REPORT` event is untouched, and the summary tells her the alert is still open. |
| **Active SOS** exists | The journey completes; the SOS is **not** resolved, cancelled or marked safe. |
| **Duplicate completion** | Idempotent. Returns the journey with `alreadyCompleted: true`. |
| **Network failure** | The dialog keeps the reason and the retry button alive. |
| **Retry** | Safe. A completion that succeeded with a lost response resolves on the second attempt. |
| No position / refused permission | Completes anyway; `finalLocationRecorded: false` in the audit. |
| Half a position (lat only) | Discarded, not stored. Completion proceeds. |
| Another woman completes it | `403`, nothing changed, nothing audited. |
| A responder completes it for her | `403`. Only she can say she arrived. |

### Why completion is idempotent

A completion that succeeds server-side but whose response is lost leaves a woman
standing outside her destination being shown an error for a journey that is
already closed. Retrying then has to be safe, so a second completion returns the
journey exactly as it is: the first actual arrival stands, the final position is
not appended, and no second `JOURNEY_COMPLETED` audit line is written. A
journey that concluded some *other* way — `ABORTED`, `MISSED_CHECK_IN`,
`EXPIRED` — is still refused with a `400`, because completing it now would
rewrite a history that something else already decided.

### Why an active SOS is never overridden

`completeJourney` never calls `resolveEvent`, `cancelEvent` or `markSafe`, and
the audit records `emergencyLifecycleUntouched: true` alongside the event id. An
SOS is a live emergency with its own responder-driven lifecycle; a trip reaching
its destination says nothing about whether she still needs help. The emergency
closes when a responder closes it, through the existing lifecycle, or not at
all.

## A real bug this work found

The Module 9 service tests mock the Mongoose model, which means they prove a
code path *runs* but not that what it writes can be *persisted*. `stillTravelling`
(part 4) pushed a check-in with `method: 'STILL_TRAVELLING'` into a schema whose
enum allowed only `MANUAL` and `AUTOMATIC` — every unit test green, every real
save a `ValidationError`. The enum is fixed, and
`backend/__tests__/safejourney.schema.test.js` now validates the real schema
against every value the services write, so this class of gap is closed rather
than merely fixed once.

## Known limitations

- no push, SMS or email confirmation, so "you reached safely" is recorded in the
  app and not announced anywhere;
- no reverse-geocoding, so the completed summary shows the origin as coordinates
  and the destination as the text she typed;
- location capture is a one-shot fix at the moment of completion, not a
  continuous trace of the route;
- there is no separate journey-detail history page; completed journeys appear in
  the recent-journeys list and in the full journey list.

## Verification

- `backend/__tests__/safejourney.schema.test.js` — real Mongoose validation of
  every check-in method, lifecycle status, and the completion field set.
- `backend/__tests__/emergency.service.test.js` — the Part 5 block covers the
  whole lifecycle (start → active → check-in → overdue → completed → history),
  the server-recorded arrival and duration, early and late completion, a journey
  with no expected arrival, monitoring stop and `nextCheckInAt: null`, the final
  position recorded and discarded, duplicate completion idempotency, refusal to
  complete an already-concluded journey, prior `I'M SAFE` and `I FEEL UNSAFE`,
  an active SOS left open, a completed journey no longer being overdue or
  visible in the responder queue, refusal of responder acknowledge/escalate, and
  IDOR including a responder attempting to complete a journey.
- `backend/__tests__/emergency.route.contract.test.js` — the Part 9 block
  covers completion with and without a body, coordinate validation, that a
  client-supplied arrival/status/owner is not a validated field, and that a
  duplicate completion answers `200` with the journey.
- Full backend suite: 24 suites, 1055 tests passing.
- `frontend` production build compiles with no warnings.

Live HTTP smoke testing of this flow was not possible in this environment:
MongoDB was not reachable on `127.0.0.1:27017`.
