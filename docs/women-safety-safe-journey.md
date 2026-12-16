# Women Safety — Part 2: Safe Journey Creation & Travel Information

Part 1 (registration, onboarding, safety home) is documented separately in
`docs/women-safety-user-registration.md`. This document covers the Safe
Journey the home screen starts.

## What this part is

A woman deciding to travel presses **Start a Safe Journey** and is asked four
ordinary questions, one screen at a time:

1. **Where are you starting?** — her live device position
2. **Where are you going?** — this place, or a place she types
3. **How are you travelling?** — vehicle, vehicle number, expected time, route notes
4. **Review and start** — nothing is sent until she confirms

Once started, the active screen shows where she is going, what she is
travelling in, when she is due, how long is left, and four actions.

## The one rule that shapes this feature

**No coordinate is ever invented, and no journey is ever classified on her
behalf.**

Concretely, that means:

- A journey cannot start without a real, current device fix. There is no typed
  starting point and no fallback coordinate.
- If permission is refused, the screen says so in plain words and the journey
  does not start. It does not substitute anything.
- A position older than 10 minutes cannot claim to be live, so a replayed or
  cached coordinate is rejected instead of stored.
- Starting a journey does **not** call police, open a case, alert contacts, or
  decide she is unsafe. Nothing is escalated until she presses a button.
- "I feel unsafe" reports only because she pressed it. SOS alerts responders
  only because she pressed it.
- The client is told the truth about what the system can do: when no
  address-search provider is configured, the screen says so and asks for the
  destination in her own words, rather than showing a map that does not work.

## Starting location: live GPS

`frontend/src/hooks/useDeviceLocation.js` is the single place a browser
position is read. It is used by both the start wizard and the active screen.

A position is accepted only when **all** of these hold:

| Check | Rule |
| --- | --- |
| Support | `navigator.geolocation` exists |
| Latitude | finite, −90…90, and not `0` |
| Longitude | finite, −180…180, and not `0` |
| Accuracy | finite and `>= 0` |
| Timestamp | present, not in the future, no older than 10 minutes |

`maximumAge: 0` forces a fresh fix rather than accepting a cached one, and
`enableHighAccuracy: true` is set deliberately — on a journey check-in a
rough fix is worth knowing about but a wrong one is not.

Each failure has its own state and its own message, because "something went
wrong" would leave a frightened woman guessing:

- `LOCATION_DENIED` — *"Location access is required to start a monitored
  journey. Please allow location for this site in your browser settings, then
  try again."*
- `LOCATION_UNAVAILABLE` — location services off, or the request timed out
- `LOCATION_INVALID` — the device reported a position we refuse to trust
- `LOCATION_UNSUPPORTED` — the browser cannot report location at all

Positions are read **on demand only**. There is no background polling, so she
is not tracked before starting or after finishing.

The server re-checks all of it independently. The client cannot talk its way
past the service boundary by sending a hand-built payload.

## Destination: live, or her own words

The screen offers two honest choices:

- **Use this place** — captures the current device position as the
  destination. For leaving right now.
- **Type a place** — free text, stored verbatim with
  `mode: MANUAL_LOCATION`.

### Address search and map selection

**Not configured on this deployment.** There is no map or geocoding provider
wired into this project, and Part 2 does not invent one.

The capability is reported by the server rather than assumed by the client.
`GET /api/v1/safe-journeys/options` returns:

```json
{
  "destinationSearch": {
    "provider": "NONE",
    "configured": false,
    "reason": "Address search and map selection are not available on this deployment. Enter the destination as text."
  }
}
```

When `configured` is `false` the wizard shows a plain amber note telling her to
write the place herself. If a provider is added later, the same field flips to
`true` and the UI gains search without the client guessing which it is.

A manual destination needs no coordinates. The backend accepts a label plus
`mode: MANUAL_LOCATION`, so a typed place is never dressed up as a pin on a map.

## Travel details

| Field | Notes |
| --- | --- |
| Vehicle | Served by the server, mapped to the existing enum (below) |
| Vehicle number | **Optional**, and only offered where it could apply |
| Expected duration | Drives the arrival time (below) |
| Route notes | **Optional** free text, explicitly not a calculated route |
| Check-in interval | Existing 5–120 minute rule |

### Vehicle options

The brief asked for walk / two-wheeler / car / auto / bus / train / other. All
of those already existed in `VEHICLE_TYPES`, so Part 2 added **no new vehicle
type** — only friendly labels, served from the server so the client cannot offer
something the validator would reject:

| Label shown | Stored value | Number offered |
| --- | --- | --- |
| Walking | `WALK` | no |
| Bicycle | `BICYCLE` | no |
| Two-wheeler / Scooter | `TWO_WHEELER` | yes |
| Auto / Rickshaw | `AUTO_RICKSHAW` | yes |
| Private cab | `CAB_PRIVATE` | yes |
| Taxi / app cab | `TAXI_OPERATOR_APP` | yes |
| Own car | `PRIVATE_CAR` | yes |
| Bus | `BUS` | yes |
| Metro / Train | `METRO_RAIL` | no |
| Something else | `OTHER` | no |

### Vehicle number

Offered, never required, and shown for a car, cab, two-wheeler, auto or bus —
not for walking, cycling or a train seat, where a registration number is
meaningless.

If supplied it is upper-cased and must contain both a letter and a digit, with
only letters, digits, single spaces and hyphens. Free text is rejected rather
than quietly stored:

> `Enter the vehicle number like PB-XX-1234 (letters and numbers only).`

For a vehicle where a number cannot apply it is **dropped silently**, so a
walking journey never ends up carrying a plate.

### Route or road details

Optional free text, stored verbatim in `routeDetails`.

**This is not a calculated route.** Nothing in this project computes
turn-by-turn directions, so the field is labelled in the UI as something the
woman wrote, and both the review and active screens mark it *(your notes)*. A
typed note is never presented as map data.

## Duration, arrival and time remaining

**The server is authoritative for time.** The client does not compute the
arrival and the server does not trust the client's clock.

`startJourney` now:

1. takes `startedAt` from the **server clock**, explicitly;
2. stores `estimatedDurationMin` from the duration she chose;
3. computes `expectedArrivalAt = startedAt + duration` on the server.

A client-supplied `expectedArrivalAt` is only honoured when she picked a
specific time and gave no duration. If she gives a duration, the duration wins
— so a phone with a wrong clock cannot shift her monitoring window, and the
journey's own start time and expected arrival can never disagree.

The active screen derives **time remaining** from `expectedArrivalAt`, and
turns it amber once it passes zero (*"Overdue by 12 min"*) rather than showing a
negative or a stale clock.

## Review and start

Step 4 shows every value back, including the From/To provenance
(*Live location*, *Written by you*) and a note that starting shares her
location for monitoring.

**Nothing is sent until she presses `Start Safe Journey`.** Earlier steps
cannot start a journey, so backing out leaves nothing running and nothing
stored.

## The active journey

Shows: From and To (with how each was set), vehicle and number, expected
arrival, **time remaining**, next check-in due, route notes, and a current
location line that reads *"Live Location"* only when a real fix is available —
otherwise *"Not shown"*.

Four actions, each mapped to an endpoint that already existed:

| Action | Endpoint | Effect |
| --- | --- | --- |
| I'm safe — on track | `POST /:id/check-in` | Records a check-in, status → `ON_TRACK` |
| I have reached my destination | `POST /:id/complete` | Closes the journey |
| I feel unsafe | `POST /:id/unsafe` | Reports only because she pressed it |
| SOS — emergency help | `/safety/sos` | Full emergency flow, existing page |

"I feel unsafe" asks for confirmation first, and points at SOS for immediate
danger. Check-in attaches her position only if a real one is available, and
the screen says what it did rather than implying a location was always sent.

## One journey at a time

Starting a second journey while one is running returns **409**:

> `You already have a journey in progress. Finish or check in on it first.`

A second concurrent journey would double the missed-check-in pressure on her
contacts and make "the" current journey ambiguous, so it is refused rather
than silently created. A finished journey does not block a new one. The wizard
treats a 409 as "show me the real state" and reloads instead of showing a
generic failure.

## What was added, and what was not

Reused unchanged: the whole journey lifecycle, the status set
(`ACTIVE`, `ON_TRACK`, `CHECKED_IN`, `DELAYED`, `USER_FEELS_UNSAFE`,
`COMPLETED`, `ABORTED`, `MISSED_CHECK_IN`, `EXPIRED`), the missed-check-in
evaluation, contact alerting, and the SOS flow.

Added, all additive:

- `SafeJourney.vehicleNumber` (optional) and `SafeJourney.routeDetails` (optional)
- `GET /api/v1/safe-journeys/options` — read-only presentation data
- Duplicate-journey `409` guard
- Server-computed `expectedArrivalAt` from duration
- Live-position freshness and clock-skew checks
- `vehicleNumber` / `routeDetails` validation

Not added, deliberately: no new journey status, no automatic police call, no
automatic case, no automatic safety classification, no background tracking, no
fabricated route or coordinate.

## Security

Unchanged and re-verified: every journey action is owner-scoped, so another
account receives `403` for check-in, complete and unsafe on a journey it does
not own. Live coordinates are never exposed to roles without
`safety.journey_track`.

## Testing

Automated (`cd backend && npm test` — 952 tests across 23 suites) covers:

- server-computed arrival from duration, and a wrong client clock being ignored
- stale and future-dated positions rejected as "live"
- duplicate journey → 409, and a finished journey not blocking a new one
- vehicle number stored for a car, dropped for walking, free text rejected
- `journeyOptions` labels and the real destination-search capability
- `/options` requiring authentication
- over-long vehicle number / route notes rejected at the validator
- existing owner-scoped and IDOR coverage

Verified end-to-end against the running stack: `201` on start with a
45-minute duration producing an arrival exactly 45 minutes after the server's
`startedAt`; `409` on a second journey; `400` for a stale position, a skewed
clock, a bad plate and a missing live start; the plate dropped for a walking
journey; `403` from a second account on check-in, complete and unsafe; and
`emergencyEventId` left unset by a plain start.

Build: `cd frontend && CI=true npm run build` — clean.

## Known limitations

- Address search and map selection are not configured; destinations are typed.
- No turn-by-turn routing. `routeDetails` is the traveler's own note.
- The 10-minute live-position window is a fixed constant
  (`LIVE_LOCATION_MAX_AGE_MS`).
- Geolocation requires HTTPS outside `localhost`.
- Phone verification still needs Firebase Phone Auth enabled in the console and
  `FIREBASE_PHONE_AUTH_ENABLED=true` (Part 1).
