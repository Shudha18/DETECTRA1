# DETECTRA — Women Safety Part 8
## Final Women Safety UI/UX and Mobile Experience

**Scope of this document.** This is the closing UI/UX pass on the Women Safety
feature: mobile-first layout, the journey wizard, the overdue presentation, the
responder board on a phone, one icon vocabulary, and accessibility. It adds no
new safety capability. Every button on these screens either calls an endpoint
that already existed or an endpoint added in Part 7, and no screen contains
sample, seeded or invented data.

**A note on numbering.** `docs/` already contains two documents numbered 7 and 8
from earlier passes (`women-safety-part-7-responsive-emergency-ux.md` and
`women-safety-part-8-security-rbac-idor-audit.md`). This brief's "Part 8" is a
third, unrelated Part 8. Nothing in either earlier document was edited, and the
audit numbers in the older Part 8 are unaffected by the changes here.

---

## 1. What changed in this pass

| Screen | Change | Why |
|---|---|---|
| Women's home | Tagline "You're in control of your journey." | The screen's actual promise, stated once, up top |
| Women's home | The three help controls moved **above** the Start Journey CTA | On a phone, the two seconds that matter are the two seconds after deciding she needs help. Those controls were below a 60px button. |
| Women's home | SOS button relabelled from "Emergency / SOS" to "SOS" | Matches the label used on the journey screen and in the brief; one name for one action |
| Status card | New **ACTIVE JOURNEY** block: From → To, expected arrival, vehicle, live-location status | The brief asks for these; the card previously showed only a headline and the raw journey state |
| Status card | Vehicle label resolved server-side | So the home screen cannot say "Auto / Rickshaw" while the start form says `AUTO_RICKSHAW` |
| Start journey wizard | 4 steps → **6 steps** (Now / To / Vehicle / Time / Review / Start) | The old "Travel details" screen stacked vehicle, duration, check-in interval and route notes into one scroll, and put the Start button on the same screen as the information being started |
| Start journey wizard | Start moved to its own final screen, 64px tall | Starting a journey is not reversible with one tap; it should not sit next to a checkbox |
| Overdue banner | Headline "Your journey is overdue" → **"Attention required"**; stat "Overdue by…" → "Past by…" | "Overdue" as a headline reads as a failure she committed. It is a clock she and Detectra disagree about by a few minutes. |
| Responder board | Five count cards became **tappable priority cards** in responder order (SOS → feel unsafe → overdue → active journeys → escalations), larger on mobile, real `aria-label`s | A number a responder cannot act on is decoration |
| Responder board | The overdue card jumps to the overdue panel in-page and moves keyboard focus there | A scroll-only jump is useless to a keyboard user |
| All Women Safety screens | One shared icon vocabulary (`components/safety/safetyIcons.js`) | Fourteen screens were each choosing symbols independently; the on-boarding progress bar was the only place importing a **solid** glyph, so it visibly differed from the outline bars beside it |
| All Women Safety screens | 9px and 10px text raised to 11px+; step labels to 12/14px | 9px is not readable at arm's length, which is the posture this feature is used in |
| Dialogs | "SOS instead" escape and the retry button given 48–52px targets and visible focus rings | The two controls you press under stress should be the biggest on the screen |

### One deliberate functional change

`GET /api/v1/safety-profile/safety-status` now also returns, inside the existing
`source.activeJourney` object: `source`, `destinationLocation`, `vehicleType`,
`vehicleLabel`, `vehicleNumber`, `lastCheckInAt`. These are additional fields on
an endpoint that already returned her active journey — no new endpoint, no new
collection, no new state, and still owner-only (`_assertOwner` runs first, so a
responder or admin reading her profile through this surface is still refused).
Two read-only fields were added to the `SafeJourney` `.select(...)`.

This was necessary rather than cosmetic: the brief requires the home screen to
show From → To, expected arrival, vehicle and live-location status, and the
endpoint did not carry the data to render them.

---

## 2. Screen-by-screen result

### Women — main screen (`/women-safety/home`)

Order on a phone, top to bottom:

1. **"Hi, Asha"** + **"You're in control of your journey."**
2. **Safety status card** — headline, message, and, when a journey is running, the
   ACTIVE JOURNEY block: `From → To`, expected arrival (clock time), vehicle
   (label + number), live-location status (last check-in / next due, or
   "No check-in yet").
3. **If you need help** — three full-width buttons at 72px:
   - 🟢 **I'M SAFE**
   - 🟠 **I FEEL UNSAFE** (always confirms first — it can raise a real HIGH-priority event)
   - 🔴 **SOS**
4. **Start a Safe Journey** — 60px primary CTA
5. How-it-works + privacy notice

Status is not computed in the browser. It comes from the server's derivation
over real `SafeJourney.status` / `EmergencyEvent.status` and refreshes every 60s
while the screen is open.

### Women — journey wizard (`/women-safety/journey`)

Six screens, one decision each, with a progress indicator that announces
"Step 3 of 6: current — Vehicle" to a screen reader:

1. **Where are you right now?** — live device location, re-takeable
2. **Where are you going?** — "Use this place" / "Type a place"
3. **How are you travelling?** — vehicle type, optional vehicle number (offered only where a number is meaningful)
4. **When do you expect to arrive?** — duration (filtered by vehicle), check-in interval, optional route notes
5. **Check the details** — read-back of everything entered
6. **Start your journey** — the three key facts restated large, plus the single 64px **Start Safe Journey** button

Steps 3 and 4 are ordered because the vehicle decides which durations are
plausible, so asking time first would mean re-asking it.

### Women — active journey

Already satisfied the brief; confirmed rather than rebuilt. From, To, expected
arrival, time remaining, next check-in, vehicle + number, live location with a
manual refresh, then the actions: **I'M STILL TRAVELLING** (only when late),
**I'M SAFE**, **I FEEL UNSAFE**, **SOS — EMERGENCY HELP**, and a separated
**COMPLETE JOURNEY** that asks before acting.

### Women — overdue

> **ATTENTION REQUIRED** (orange, not red)
> Your expected arrival time has passed by about 12 minutes. This is only a
> timing reminder — it is not an emergency, and nobody has been alerted. Let us
> know below if you are still on your way.

Buttons: **I'M STILL TRAVELLING**, **I'M SAFE**, **I FEEL UNSAFE**, **SOS**.
Red is reserved for actual emergencies throughout; the overdue state never
borrows it, and never appears in the responder's emergency queue.

### Safety responder — desktop vs mobile

One implementation, two densities — the same five cards cannot disagree.

- **Mobile:** single column, 104px minimum, tappable. Ranked SOS → feel unsafe →
  overdue → active journeys → escalations. SOS/feel-unsafe go to the emergency
  feed, active journeys to the journeys board, escalations to the escalation
  queue; the overdue card scrolls to and focuses the overdue panel in place.
- **Desktop:** the same five cards at 3- and 5-column density above the
  operational queue, unchanged in content.

A count that could not be fetched renders as `—` with "count not available" and
is **not** a link. An unavailable count must not read as zero, and must not send
someone to a queue they cannot see.

---

## 3. Icons

One family, `@heroicons/react/24/outline`, resolved through
`frontend/src/components/safety/safetyIcons.js`. No solid variants, no second
library, no third-party icon package anywhere in the Women Safety surface
(verified: 0 matches for `24/solid`, `20/solid`, `20/outline`,
`react-icons`, `lucide`, `@fortawesome`).

The requested vocabulary is honoured wherever the installed library has the
glyph. **Heroicons 2.2.0 does not ship four of the requested names**, so each is
mapped to the closest real glyph in the same family:

| Requested | Used | Why |
|---|---|---|
| Shield | `ShieldCheckIcon` | v2 has no bare `ShieldIcon`; this is the service's own mark |
| Car | `TruckIcon` | v2.2.0 has no `CarIcon`; `TruckIcon` is its only road-vehicle glyph |
| Bike | **no glyph — deliberately** | v2 has no bicycle icon, and drawing a bicycle as a truck would be a small lie on a screen whose promise is that it misrepresents nothing |
| Siren | `BellAlertIcon` | v2 removed `SirenIcon` |
| AlertTriangle | `ExclamationTriangleIcon` | v2 renamed it |
| Building2 | `BuildingOffice2Icon` | v2 renamed it |
| Navigation | `PaperAirplaneIcon` | v2 ships no `NavigationIcon` |

`vehicleFor(vehicleType)` therefore returns `TruckIcon` for motor vehicles,
`UserGroupIcon` for bus/train, `UserIcon` for walking and cycling, and **null**
for `OTHER` — in which case no vehicle glyph is drawn at all. The written vehicle
label always accompanies the icon, so meaning never rests on the symbol.

Icons requested and used as-is: ShieldCheck, MapPin, Clock, Phone, User, Users,
ExclamationTriangle, CheckCircle, Scale.

---

## 4. Accessibility

| Requirement | What was done | Verified how |
|---|---|---|
| Sufficient contrast | Body text on the woman's screens is `slate-300`/`slate-400` on `slate-900`–`slate-950`; status colours are used with a 300-level foreground, never 400-level text on a tinted background | **Code review only — see limitation 1** |
| Keyboard access | Every control is a real `button`, `a`, `input`, `select` or `textarea`; no click-handlers on `div`s; the in-page jump moves focus as well as scroll; dialogs trap nothing implicitly but every dialog control is reachable and dismissible | Code review + `npm run build` |
| Large touch targets | Primary actions 60–72px; wizard navigation 56px; Start Journey 64px; dialog buttons ≥48px | Programmatically checked every `button`/`a` in the woman's screens for a `min-h-*`; four found, all fixed (retry, SOS-escape, inline location retry, dialog close) — 0 remain |
| Readable text | No text below 11px anywhere in `pages/women/**` or `components/safety/**` (was 9–10px in four files) | Grep, 0 matches for `text-[9px]`/`text-[10px]` |
| Clear labels | Every input has a `<label for>`; buttons name their action; the number in each responder count card is read as "<n> items need attention" | Code review |
| Screen-reader labels | Wizard announces "Step n of 6: state — name"; status card is `aria-live="polite"`; responder cards carry full `aria-label`s; `sr-only` text carries the arrow direction and the dashboard's escalation-access flag | Code review |
| No colour-only meaning | State is always spelled out in text. A travel delay is never signalled by colour alone; live-location status is a sentence, not a green dot; responder count cards state the number and what it refers to | Grepped for bare coloured dots/bars with no adjacent text; the one hit is a numbered step badge that also has `sr-only` state text |

Deliberately preserved: red is used **only** for genuine emergency states
anywhere in the feature.

---

## 5. Verification actually run

Commands and results, run on this branch:

```
backend   $ npx jest --testPathPattern="women"    →  2 suites,  95 tests passed
backend   $ npx jest --testPathPattern="rbac"     →  2 suites,  63 tests passed
backend   $ npx jest --testPathPattern="audit"    →  2 suites,  66 tests passed
backend   $ npx jest --testPathPattern="emergency|journey"  →  3 suites, 242 tests passed
backend   $ npx jest                             →  25 suites, 1109 tests passed, 0 failed
frontend  $ npx eslint (women + safety)          →  0 errors, 0 warnings
frontend  $ npm run build                        →  Compiled successfully
```

New tests added in this pass (3, in `women-safety-profile.test.js`) cover the
fields the home screen now reads: that a monitored journey returns a real
source/destination/vehicle/label/check-in time, that a journey with no check-in
reports `null` rather than implying live tracking, and that an unrecognised
vehicle type degrades to a neutral label rather than a blank.

**Not run, and therefore not claimed:**

1. **No automated accessibility audit.** The repo has no `jest-axe`,
   `@testing-library`, Playwright or Cypress, and the frontend has no component
   test runner configured. Every accessibility statement above is a code-level
   review, not a machine-verified result. A real WCAG 2.1 AA contrast ratio has
   not been computed for any colour pair.
2. **No browser or device testing.** Nothing was rendered in a browser. Layout
   was reasoned about from the Tailwind classes; the 6-step wizard, the
   reordered home screen and the tappable responder cards have not been seen on a
   real phone or with a real screen reader.
3. **No live end-to-end HTTP run.** MongoDB is not reachable in this
   environment, so no journey was started, no SOS raised and no overdue state
   produced against a running server. Behaviour is covered by service and route
   tests with the database mocked.

---

## 6. Status by area

| Area | Status | Note |
|---|---|---|
| Women's main screen, mobile-first | **PASS** | Order, tagline, three large actions, large journey CTA, real status data |
| Active-journey detail | **PASS** | From/To/vehicle/expected arrival/live location + all five actions; already met the brief, confirmed |
| Overdue presentation | **PASS** | "Attention required", no red, no alarming language, all four buttons present |
| Journey wizard, 6 steps | **PASS** | Six screens, one decision each, no 20-field screen |
| Responder desktop | **PASS** | Operational board unchanged in content |
| Responder mobile priority cards | **PASS** | Ranked, tappable, larger, keyboard-reachable, unavailable counts not linked |
| Icon consistency | **PARTIAL** | Women Safety surface is one outline family with documented substitutions. The wider application was **not** audited and still contains other icon usage. |
| Accessibility | **PARTIAL** | Structural work done and reviewed. Contrast ratios and screen-reader behaviour are **not** machine-verified — no tooling exists in the repo. |
| Map / live location view | **REQUIRES CONFIGURATION** | The brief allows "Map/location section **if real provider exists**". No map or geocoding provider is configured in this environment, so the UI shows a text location with a manual "Show my location" refresh. Adding a map would be new functionality and is out of scope. |
| Address search in the wizard | **REQUIRES CONFIGURATION** | Already handled honestly: the wizard detects an unconfigured provider and asks her to type the place, saying the system stores exactly what she types |
| SMS / phone verification | **REQUIRES CONFIGURATION** | Provider-backed; the panel shows "requires configuration" and never renders a fake code field, fake countdown or non-functional resend |
| No fake data | **PASS** | Grepped the woman's screens for lorem/dummy/mock/sample/placeholder data: none. No bundled sample journeys, events or contacts. |

### NOT IMPLEMENTED (deliberately)

- **No new functionality**, per the brief. No new endpoint, no new state, no new
  collection. The only backend change is additional read-only fields on an
  existing endpoint plus two `.select()` fields.
- **No automated a11y tooling installed.** Adding `jest-axe` or Playwright would
  mean adding a test framework to the frontend, which is a project-level change
  rather than a UI fix, so it is reported rather than done.
- **No map component**, because no provider is configured.

### BLOCKER

None for the requested work. The one environmental constraint is that MongoDB is
unreachable here, so no live smoke test was possible — the same constraint that
limited Parts 1–7. It does not block any of the changes in this document.

---

## 7. File index

**Backend**
- `backend/src/services/safetyProfile.service.js` — status payload now carries
  source, destination location, vehicle type/label/number and last check-in;
  module-level `vehicleLabelFor()` resolving the label from
  `SAFE_JOURNEY_VEHICLE_OPTIONS`
- `backend/__tests__/women-safety-profile.test.js` — 3 new tests

**Frontend**
- `frontend/src/components/safety/safetyIcons.js` — **new.** The single icon
  vocabulary, the vehicle-icon honesty rule, and the full substitution table
- `frontend/src/components/safety/SafetyStatusCard.jsx` — ACTIVE JOURNEY block
- `frontend/src/components/safety/JourneyStartWizard.jsx` — 4 → 6 steps
- `frontend/src/components/safety/JourneyActivePanel.jsx` — overdue copy
- `frontend/src/components/safety/JourneySafetyActions.jsx` — touch target,
  focus ring
- `frontend/src/components/safety/SafetyProgressSteps.jsx` — solid → outline,
  text size
- `frontend/src/components/safety/WomenSafetyPageShell.jsx` — retry target,
  focus ring
- `frontend/src/components/safety/SafetyHowItWorks.jsx` — text size
- `frontend/src/pages/women/WomenSafetyHomePage.jsx` — tagline, reordered
  actions, shared icons
- `frontend/src/pages/dashboards/SafetyResponderDashboard.jsx` — tappable
  priority cards, `Panel` id for the in-page jump
