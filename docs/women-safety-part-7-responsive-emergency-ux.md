# Women Safety — Part 7: Responsive / Mobile UX + Emergency Attention Experience

Mobile-first review and hardening of the entire Women Safety surface — Safety Home, Raise SOS, Emergency Feed/Detail, Emergency Contacts, Safe Journeys, and the Safety Responder dashboard — so that a WOMEN_USER on a phone can reach, in order: **SAFETY STATUS → ACTIVE SOS → ACTIVE JOURNEY → QUICK ACTIONS → RECENT EVENTS**, stays calm when everything is normal, and becomes visually urgent only when a real emergency record says so. Continuation of `women-safety-part-1..6`.

No new backend endpoints, no RBAC changes, no fake data, no maps/dispatch/notifications. Every attention state comes from real API data served by the backend.

## 1. Scope & rules

- **Reuse, don't rebuild.** Every page keeps the shared `Layout` (overlay sidebar below `lg`, `lg:ml-64` main column) and the existing `WomenSafetyPageShell`. No second dashboard, no full-screen bespoke mobile app.
- **Backend authority unchanged.** Server-side permission/status/scoping/audit logic from Parts 1–6 is untouched. Client-only hiding is never used as a security control.
- **Real enums only.** UI labels reference the actual values from `EMERGENCY_EVENT_STATUSES` (`TRIGGERED/CONFIRMED/ACKNOWLEDGED/RESPONDING/SAFE/RESOLVED/CANCELLED/ESCALATED`) and `SAFE_JOURNEY_STATUSES` (`ACTIVE/ON_TRACK/DELAYED/USER_FEELS_UNSAFE/CHECKED_IN/COMPLETED/ABORTED/MISSED_CHECK_IN/EXPIRED`). Nothing new was invented.
- **`LIVE_LOCATION` / `MANUAL_LOCATION` stay exact.** A manual journey is never labelled live; a live journey without recent GPS prints “Live location unavailable” or a timestamped last known position.
- **No background tracking.** Verified by search: the codebase contains no `navigator.geolocation.watchPosition` call. Every page uses a one-shot `getCurrentPosition` — at journey start and when the user taps “Use my current location” / check-in.
- **No risk of overflow.** The safety module pages already run inside ambient containers with `overflow-hidden` / `overflow-x-hidden`; the sidebar is a slide-over on phones.

## 2. Responsive architecture (shell)

*IMPLEMENTED* — `frontend/src/components/common/Layout.jsx`, `Sidebar.jsx`, `Header.jsx`

Checked and confirmed rather than rewritten:

- `Layout` renders a `fixed inset-0 z-30 lg:hidden` backdrop when the sidebar is open; `Sidebar` is `fixed w-64 -translate-x-full` → `translate-x-0` on open, `lg:translate-x-0` pinned. Main content is `flex-1 min-w-0 lg:ml-64`.
- `Header` is `sticky top-0 z-20 h-16` with a `lg:hidden` hamburger.
- **A11y improvement added:** the hamburger now carries `aria-label` (“Open / Close navigation menu”) and `aria-expanded` reflecting the sidebar state, and `Layout` passes `sidebarOpen` into `Header`.

Nothing larger was rebuilt because the shell already collapses correctly at every breakpoint.

## 3. Women User mobile hierarchy (Safety Home)

*IMPLEMENTED* — `frontend/src/pages/safety/SafetyDashboard.jsx`

Reorder on the home page so single-column (phone) reading follows the target hierarchy:

1. **Safety status banner** (`SAFE` / `ACTIVE SAFE JOURNEY` / `RESPONSE IN PROGRESS` / `ATTENTION REQUIRED` / `SOS ACTIVE`) — fully text-based, never color-only.
2. **Active Emergency / Active SOS** card, then **Active Safe Journey** card.
3. **Quick Safety Actions** — moved *above* recent history so reachability matches priority on a phone.
4. **Recent Safety Events + Emergency Contacts** last.

Calm-when-normal / urgent-only-when-real is preserved by `deriveSafetyStatus`: an open SOS flips the banner to `SOS ACTIVE`; a merely delayed journey keeps the calm `ACTIVE SAFE JOURNEY` state and is *not* presented as danger.

## 4. SOS page & confirmation UX

*IMPLEMENTED* — `frontend/src/pages/safety/SOSPage.jsx`

Audited as already production-shaped; no change required beyond confirming behaviour:

- Two-step `form → confirm` flow with an isolated `fixed inset-0 z-50` confirmation overlay and autoFocus on the confirm control; Escape/backdrop cancel returns to the form.
- Active-SOS protection: a real `listEvents` check finds an open SOS type in an open status and shows **one** clear path (“View Active SOS”) instead of a fresh creation form; the page refuses to fabricate a second event.
- Location honesty: “Location will be captured when you confirm”, “Location is unavailable… SOS raised without coordinates”, and success view distinguishes shared / unavailable / not-shared states.
- Touch targets: confirmation and cancel buttons are `py-3` with a stacked (column-reverse) action row on phone screens.

## 5. Safe Journey mobile form + active journey view

*IMPLEMENTED* — `frontend/src/pages/safety/SafeJourneysPage.jsx`

- Form grids collapse `grid-cols-1 sm:grid-cols-2` and the start-position fieldset to `sm:grid-cols-3`; primary and check-in action buttons now enforce a `min-h-[40px]` touch target.
- Active-journey card keeps the honest mode line (“Live location — GPS coordinates captured at start and at each check-in (not continuous background tracking)” vs “Manual location — coordinates and check-ins are provided by you”), the `LIVE_LOCATION`/`MANUAL_LOCATION` badge, and a “Route estimate unavailable — no routing provider is configured” note for manual journeys.
- **New explicit delayed copy:** when `j.status === 'DELAYED'`, the card prints *“Delayed only means the expected arrival time has passed — it is not treated as danger and no automatic SOS or escalation is triggered.”* Colour never carries the meaning alone.
- `SafeAction` buttons (I'm Safe / Add location / I feel unsafe / Raise SOS / Complete / Abort) remain real backend calls, protected by the single in-flight `act` lock.

## 6. Emergency Feed & Detail mobile cards

*IMPLEMENTED* — `frontend/src/pages/safety/EmergencyFeedPage.jsx`, `EmergencyDetailPage.jsx`

- Feed cards are full-width tap targets (`block detectra-card`) that collapse to a single column with wrap-friendly chip rows; status text (“Responder on the way”, “Acknowledged — response in progress”, “Awaiting response”) is printed, not just colour-coded.
- Filters stack vertically on phones (`flex-col sm:flex-row`); refresh/evaluate controls remain in the page header with an `aria-label`.
- Detail page’s responder-actions, priority override and share-location cards are already full-width blocks with stacked thumb-friendly buttons; linked journey cards print the single last known location with a privacy note, and a terminal `RESOLVED`/`CANCELLED` event cannot be transitioned (backend enforcement unchanged).

## 7. Emergency contacts mobile stacking

*IMPLEMENTED* — `frontend/src/pages/safety/EmergencyContactsPage.jsx`

Already mobile-safe: rows are `flex-col sm:flex-row`, the “Set primary” control sits below the contact on phones, and the destructive remove action is an isolated confirm overlay (Escape/backdrop cancel, autoFocus on Remove). Phone fields use `inputMode="tel"` and `type="tel"`. No change needed beyond the audit record.

## 8. Safety Responder — attention-first mobile ordering

*IMPLEMENTED* — `frontend/src/pages/dashboards/SafetyResponderDashboard.jsx`

- **Requires Immediate Attention panel moved to the top of the main column** so that on a phone (single column) and on desktop the urgent list is the first thing after the metrics — ordering: **ATTENTION REQUIRED → QUEUE → ACTIVE SOS → JOURNEY MONITORING**.
- `attention` now also includes events whose linked journeys are `USER_FEELS_UNSAFE` (previously only escalated / triggered / confirmed non-LOW events), so a survivor’s unsafe-report shows up in the attention list with a explicit **USER FEELS UNFAFE** chip.
- **New all-clear empty state:** when there are no active events and nothing requires attention, the dashboard prints *“No active safety situations require attention right now.”* with a request-time-data note — calm, not a blank board.
- **New attention banner:** when `attention.length > 0`, an amber banner states the count in text and points at the list above the queue.
- `DELAYED` journeys remain explicitly *not* attention items (they are listed under journey monitoring with the “missed timing ≠ danger, never auto-escalated” note), matching the Part 6 contract.
- A11y: the hamburger/`aria-expanded` shell improvement applies to this layout too, since it shares `Layout`.

## 9. Journey status colours (shared badge)

*IMPLEMENTED* — `frontend/src/components/common/StatusBadge.jsx`

The shared badge previously lacked entries for `ON_TRACK`, `DELAYED`, `USER_FEELS_UNSAFE`, and `COMPLETED`. Added real mappings (emerald/amber/red) so journey states read consistently across Safety Home, Safe Journeys and any future consumer. Text labels were always correct; this only adds colour meaning on top.

## 10. Touch-target audit

*IMPLEMENTED* — `SafeJourneysPage.jsx`, `WomenUserDashboard.jsx`

Buttons performing safety actions now enforce a ≥40 px hit area on phones: SafeJourneys `SafeAction` buttons and Create Journey, and the WomenUser dashboard’s Check in / I feel unsafe / Complete / End journey row. SOS primary buttons are already `py-4`/`py-3` and were left untouched.

## 11. Accessibility

- Sidebar toggle: `aria-label` + `aria-expanded` (shell). 
- Site-wide dialogs (`SosConfirmDialog`, `CheckInDialog`, `AbortDialog`, `DeleteConfirmDialog`) already use `role="dialog"`/`aria-modal`/labelled titles, Escape handling, and backdrop cancel; primary destructive/confirm controls take `autoFocus` so Enter never fires accidentally.
- Attention states are always conveyed with text (banner copy, status chips, “USER FEELS UNSAFE”), never colour alone.
- No browser-automation tool is present in this repository, so keyboard/screen-reader passes were verified by code review and unit/build checks only (see Section 15).

## 12. Loading / error / empty states

All safety pages go through `SafetyPanelState` (`LoadingSpinner` while loading, a retryable error panel, and an explicit empty message). Added/validated empty copy:

- Responder board: “No active safety situations require attention right now.”
- Queue, Active SOS, Journey Monitoring panels already print their own “No …” empty lines.
- Safety Home “No active emergency” / “No active journey right now.” / “No safety events yet.” — unchanged.

## 13. Security (no client-side authority)

- Authorization is untouched and still enforced in the backend service/controller for every one of the 858 passing tests. Front-end feature-hiding (`hasPermission` gating links/buttons) is convenience only.
- IDOR regressions re-verified green: a `WOMEN_USER` acting on another user's event/journey/contact → 403 and audited (`UNAUTHORIZED_EMERGENCY_ATTEMPT`); responders still forbidden from `listJourneys`/`startJourney` and from other accounts' contacts.
- No new endpoint, permission, status, or integration was introduced by Part 7; therefore the attack surface is unchanged.

## 14. What was intentionally NOT implemented

`NOT IMPLEMENTED`

- No auto-SOS / auto-case / auto-flag from `DELAYED`: a delayed journey is a timing signal only.
- No fake notifications, no badge counts from mocked data: the header bell and the on-screen counts always reflect real API responses.
- No live map, GPS radar, or dispatch simulation: locations surface as text (`lat, lng · accuracy`, or address) and only while the reporter shares them.
- No continuous background location: confirmed zero `watchPosition` usage.
- No new enums: `LIVE_LOCATION`/`MANUAL_LOCATION` and all status text come from the backend constants.

## 15. Test results & verification

- **Backend:** `21 suites / 858 tests passing` (unchanged from Part 6 — no regression). This includes the Part 6 A→B IDOR route/contract tests and journey-privacy assertions.
- **Frontend build:** `CI=true npm run build` clean.
- **Frontend unit tests:** `CI=true npm test -- --watchAll=false` → `16 passed`.
- **Browser automation:** not available in this repo, so desktop/tablet/mobile browser click-through was **not** executed. Responsive behaviour was verified by code audit + production build; a live mobile pass is listed as a manual follow-up.

## 16. Files changed in Part 7

- `frontend/src/pages/safety/SafetyDashboard.jsx` — home hierarchy reorder + touch-friendly quick actions.
- `frontend/src/pages/safety/SafeJourneysPage.jsx` — delayed≠danger copy, touch targets, `ClockIcon`.
- `frontend/src/pages/dashboards/SafetyResponderDashboard.jsx` — attention-first panel order, unsafe-journey attention, all-clear + attention banners.
- `frontend/src/pages/dashboards/WomenUserDashboard.jsx` — journey action touch targets.
- `frontend/src/components/common/StatusBadge.jsx` — journey status colour mappings.
- `frontend/src/components/common/Header.jsx` / `Layout.jsx` — sidebar toggle a11y.
- `docs/women-safety-part-7-responsive-emergency-ux.md` — this document.

## 17. Known limitations

- `PARTIAL` — No device-emulation/browser test automation; visual verification on real phones is a manual step.
- `REQUIRES EXTERNAL INTEGRATION` — Anything needing SMS/call/email to contacts, push notifications, real navigation/routing estimates, or live streaming (WebSocket/SSE) remains out of scope and honestly marked as “not implemented” in the UI (as in Part 6).

## 18. Summary

Part 7 is a judgement-light pass over an already-responsive module: it reorders the Women User home to the target phone hierarchy, makes the responder board attention-first with a real all-clear state, adds explicit “delayed ≠ danger” copy, fills the missing journey badge colours, bumps touch targets for safety actions, and fixes the sidebar toggle a11y — all without touching backend contracts, RBAC, or inventing integrations.