# Final Report — Section 18: WOMEN_USER Dashboard — “My Safety Center”

Scope: **`WOMEN_USER` only**. No `READ_ONLY_OFFICER` dashboard, no final RBAC
audit, and no other role dashboards were built in this section. Stopping after
this section as instructed.

## What was built

`frontend/src/pages/dashboards/WomenUserDashboard.jsx` — full replacement of the
placeholder at `/women/dashboard`, DETECTRA glass aesthetic, responsive
(390px safe), `prefers-reduced-motion`-clean, fed entirely by the real safety
backend through already-authorized endpoints:

- Hero “My Safety Center” + subtitle, WOMEN USER badge, `Scope · your records`,
  live clock, real `Your events` counter, `Live data · Connected`.
- **Emergency SOS** card — two-step confirm, disabled while pending
  (duplicate-safe), type SOS/Silent-SOS, share-location + anonymous toggles,
  optional description, real status `TRIGGERED` on success, honest error/retry.
- Current Safety Status (derived from live feed), metrics row, My Safety
  Activity (own records, links into `/safety/emergency/:eventId`), Safe Journeys
  (start / check-in / complete / end), Search My Safety Records (ACL-clamped),
  Safety Attention, Emergency Contacts (add / set primary / remove),
  Safety Assistant (rule-based advisory, display only), Safety Guidance
  (static), Sensitivity & Privacy, Recent Activity, honest footer.

## Summary

WOMEN_USER now has a personal safety center built entirely on top of the
existing emergency/SOS/contacts/safe-journey/search backend. Every figure is the
user's own record; every honest state is backend-faithful (no fake CONFIRMED,
no external-dispatch/police claims, no “connected to emergency services”
messages, no invented phone numbers, no fake maps/GPS). SOS works end-to-end
through the real API; failure and retry paths are verified; cross-user IDOR is
blocked server-side with 403s.

One frontend guard gap found during mapping was tightened at the smallest root
cause (backend untouched): `WOMEN_USER` had been included in `SAFETY_ROLES`, so
the router would let a women's user render the responder command dashboard
before backend 403s bounced them. Removed from `SAFETY_ROLES` in
`frontend/src/routes/AppRoutes.jsx` (the separate `/safety/hub` remains
available via `safety.view`).

Backend authz probe **59/59**, backend suite **501/501 (14 suites)**, frontend
build clean, browser smoke **89/89** (incl. 8-role dashboard regression).

## Final checklist (18)

### Permissions / RBAC — real, not decorative
1. **Dashboard is powered by the role's granted permissions.** Views render
   only what `ROLE_PERMISSIONS[WOMEN_USER]` allows: `emergency.view` (+ owner
   scope), `emergency.trigger`, `emergency.contacts_manage`, `journey.track`,
   `cases.view`, `safety.view`, `evidence.view`, `documents.view/upload`.
   Nothing is hard-coded UI-only.
2. **Restricted endpoints are never called; they return real 403s.**
   `acknowledge`, `assign`, `resolve`, `advisory` (generate), `priority`,
   `/audit`, `/audit/export`, `/admin/dashboard` → **403** (verified). The
   dashboard renders display-only advisory instead of calling the generator.
3. **`SUPER_ADMIN`/officer/responder powers are not exposed.** No
   admin/users/security/config/break-glass/audit/responder-action access. All 11
   client-route negatives → `/forbidden` (verified in browser).
4. **Responder command console is not offered to WOMEN_USER.** Guard tightened
   (see Summary); `/safety/dashboard` now → `/forbidden` for the role.

### Backend surface — reused, not duplicated
5. **No new routes/controllers/tests added.** The dashboard consumes existing
   `/api/v1/emergency*`, `/emergency-contacts`, `/safe-journeys`, `/ai/search`
   and the existing `/safety/emergency/:eventId` detail page.
6. **Rolled into the existing safety system.** Event model, status workflow,
   owner-scoping, audit events, rule-based advisory, search ACL — all unchanged.
7. **Real data everywhere.** Feed/patterns/contacts/journeys/statuses/activity
   all come from the live backend (owner-scoped); the hero counter matches the
   API exactly.

### Honesty rules
8. **SOS data honesty.** The event opens at `TRIGGERED` (verified — not a
   fake `CONFIRMED`); success copy says the Detectra response team was
   *notified*; there is no external-dispatch/police-arrival claim.
9. **Location honesty.** `locationShared=false` when no coordinates are
   provided (verified via API); UI explains location is sent only when the
   device supplies coordinates and sharing is on; “no continuous GPS tracking
   is claimed”.
10. **No fabricated counts/statuses.** Statuses come only from the backend
    enum; metrics are computed from the fetched records.
11. **Search honesty.** `/ai/search` marked “ACL-clamped to your records”;
    empty results render “No visible records match” instead of invented data.
12. **Advisory honesty.** Only the existing rule-based advisory
    (`EMERGENCY_ADVISORY-RULE-V1`) is displayed, labelled “advisory only, never
    replaces responders”; Safety Guidance is explicitly static, not AI.
13. **Survivorship records.** Threat/harassment reports stay safety records and
    are not auto-converted to investigation cases (footer + verified backend).

### Authorization & IDOR (verified with a real cross-user victim)
14. **Owner-scoped reads.** `GET /emergency` returns only the reporter's own
    events (11→19 records, all `reportedBy` self); `patterns.scope === 'own'`.
15. **Cross-user IDOR blocked.** A second WOMEN_USER victim's event, contact,
    and journey cannot be read/updated/deleted by the first (all **403**);
    feed and patterns never leak it; `/ai/search` never surfaces it. Unknown
    event → 404.
16. **All in-scope actions are audited.** Trigger/SOS, contact
    add/remove, journey start/check-in produced `EMERGENCY_CREATED`,
    `SOS_TRIGGERED`, `EMERGENCY_CONTACT_ADDED/REMOVED`, `JOURNEY_STARTED/CHECKED_IN`
    records for the actor (verified in `/audit` as SUPER_ADMIN).

### Regression & delivery
17. **Backend tests 501/501 (14 suites); frontend build clean**
    (`CI=true react-scripts build`, no warnings).
18. **Browser smoke 89/89** — sections render from real data; SOS two-step with
    disable-during-pending (confirm + 5 spam clicks → exactly **one** event);
    success + link to detail; failure (blocked network) honest + retry works;
    owner confirms safe → event `SAFE` (verified); contacts and journey CRUD via
    UI; search honest clamp; 11 denied routes → `/forbidden`; **no console
    errors**; **390px → no horizontal overflow**; `prefers-reduced-motion`
    renders; **8-role dashboard regression green** (incl. responder denied
    `/women/dashboard`).

## Runtime environment (reported for the section)

| Component | Version / state |
| --- | --- |
| Node.js | v24.20.0 |
| Express | 4.22.2 |
| Mongoose | 7.8.12 |
| React | 18.3.1 |
| MongoDB (Atlas `DETECTRA` DB) | server 8.0.32 |
| Backend API | `:5005` running (PID 21051) |
| Frontend dev | `:3000` running (PID 17505) |
| AI service | `:5001` down — dashboard reports rule-based advisory instead |
| Other listeners | `:5000` is macOS ControlCenter (not part of the application) |

## Verification artifacts

* Backend authz/IDOR probe: `/tmp/women-user-probe.mjs` — **59/59**.
* Browser smoke: `/tmp/cdp-women-user.mjs` — **89/89** (incl. 8-role
  regression).
* Backend tests: 14 suites / **501 passed**.
* Build: `CI=true react-scripts build` — clean.

## Repository changes

* `frontend/src/pages/dashboards/WomenUserDashboard.jsx` — new WOMEN_USER
  “My Safety Center” dashboard (full replacement of placeholder).
* `frontend/src/routes/AppRoutes.jsx` — tightened `SAFETY_ROLES` (removed
  `WOMEN_USER`; `/safety/hub` still available via `safety.view`).
* `docs/ui-women-user-dashboard.md` — this report's companion.
* Backend running at `:5005` (PID 21051); no backend source changes this
  section.