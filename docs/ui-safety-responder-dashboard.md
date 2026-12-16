# Safety Responder Dashboard (`SAFETY_RESPONDER`)

Route: `/safety/dashboard`

Built for Section 17 of the DETECTRA build. This page is the emergency monitoring
and response command surface for the `SAFETY_RESPONDER` role.

## Facts and honesty rules

* The dashboard reads **exclusively from the real safety backend** (`/api/v1`).
  No counts, event rows, locations, or statuses are fabricated.
* **Locations** are surfaced only when the backend returns `locationShared === true`
  for a report — the reporter controls sharing. Otherwise the UI shows
  “No shared location”.
* **SOS delivery** is stated as tracked to the Detectra response centre. The UI
  explicitly does **not** claim external dispatch (police / responder arrival),
  because the backend does not model it.
* **Threat and harassment reports** are shown as safety records. The dashboard
  does not auto-convert them to cases — the backend never creates a linked case
  for those event types.
* **AI Emergency Advisory** comes from the emergency module's rule-based
  `POST /emergency/:eventId/advisory` endpoint (`EMERGENCY_ADVISORY-RULE-V1`),
  labelled as guidance that does not replace human judgement. It works while the
  external AI service is offline.
* **Access denied is rendered honestly** (it is never hidden, and never faked
  into an allowed view). Panels that belong to reporter-only or
  journey-tracking-only features explain the 403 instead of calling the endpoint.

## Backend surface actually used

Authorized endpoints the page calls (all verified live as `SAFETY_RESPONDER`):

| Endpoint | Purpose | Result |
| --- | --- | --- |
| `GET /emergency?limit=100` | event feed (managed scope — all reports) | 200 |
| `GET /emergency/patterns` | aggregate scope/count (display only) | 200 |
| `GET /emergency-contacts` | self-scoped contact list (responder has 0) | 200 |
| `GET /cases?limit=50` | linked safety cases (see below) | 200 |
| `POST /emergency/:id/assign` | assign the logged-in responder | 200 |
| `POST /emergency/:id/priority` | priority override (reason+audit) | 200/400-unchanged |
| `POST /emergency/:id/advisory` | regenerate rule-based advisory | 200 |
| `POST /emergency/:id/acknowledge` | acknowledge (TRIGGERED/CONFIRMED) | backend-enforced |
| `POST /emergency/:id/mark-safe` | mark safe (ACKNOWLEDGED/RESPONDING) | backend-enforced |
| `POST /emergency/:id/resolve` | resolve (SAFE/ACKNOWLEDGED/RESPONDING) | backend-enforced |
| `POST /emergency/:id/escalate` | escalate with reason | backend-enforced |
| `GET → /safety/emergency/:id` | existing detail page (allows responder) | 200 |

Deliberately **never called** by the page (would 403 and bounce to `/forbidden`
via the API 403 interceptor): `/safe-journeys`, `/audit`, `/security/*`,
`/admin/*`, `/users`, `/workflow/instances`, reporter-only
`are-you-safe` / `share-location` / `stop-location` / `trigger`.

## Case access (backend fix applied in Section 17)

`SAFETY_RESPONDER` holds `cases.view`, but the case access builder
(`buildCaseAccessQuery`, mirrored in both `backend/src/utils/caseAccess.js` and
`backend/src/services/case.service.js`) only exposed identity-linked records
(`createdBy`/assigned)/investigator). A responder could never be on a case, so the
emergency module's auto-linked safety cases were invisible (`GET /cases` → 0 rows,
linked case → 403).

Smallest-root-cause fix: responders may view cases whose `tags` contain
`emergency:<eventId>` (i.e. safety cases auto-created by the Emergency module),
still clamped to their `NORMAL` clearance.

* Verified: respondent sees **9** emergency-sourced NORMAL cases.
* The one **HIGHLY_CLASSIFIED** emergency-linked case stays **403** (clearance clamp).
* Investigation cases (`CASE-2026-*`) remain invisible — no privileged leak.

## Screen sections

1. **Hero** — title, subtitle, role/clearance/scope chips, and live mini-stats
   (feed size, patterns scope, visible cases, “Live data · Connected”).
2. **Metrics** — Active, Needs attention (escalated/unconfirmed), Awaiting,
   Resolved, High priority, My contacts — all derived from the fetched feed.
3. **Emergency Response Queue** — the latest reports (type, status, priority,
   shared-location chip, case-ref, age) linking to the existing detail page, with
   client-side filter chips (All / Active / Attention / Resolved).
4. **Response Actions** — target-event selector + real backend actions
   (assign me, generate advisory, acknowledge, mark safe, resolve, escalate,
   priority override). Buttons are disabled when the backend transition is
   invalid; errors from the backend are shown verbatim via `describeApiError`.
5. **Requires Immediate Attention** — escalated / unconfirmed events.
6. **Recent Response Activity** — derived from each event's real `statusHistory`.
7. **SOS Monitor** — live per-type counts (SOS, SILENT_SOS, TIMER_EXPIRED,
   MISSED_CHECK_IN, THREAT_REPORT, HARASSMENT_REPORT…) + honest delivery notice.
8. **Search Safety Records** — `POST /ai/search`, ACL-clamped; shows results or
   an honest “no visible records / restricted by access control” state.
9. **Linked Safety Cases** — emergency-sourced cases visible to the role.
10. **AI Emergency Advisory** — rule-based advisories for reports that have one.
11. **Emergency Contacts** — honest self-scoped state (responder account: 0).
12. **Safe Journey Tracking** — honest 403 explanation; missed check-ins are
    surfaced as events in the feed instead.
13. **Status & Priority Hierarchy** — the backend-enforced response workflow
    (`TRIGGERED → CONFIRMED → ACKNOWLEDGED → RESPONDING → SAFE → RESOLVED`, with
    `ESCALATED` / `CANCELLED` lateral) and the priority rank
    (`CRITICAL > HIGH > MEDIUM > LOW`), rendered as status/priority pills.
14. **Sensitivity & Privacy** — clearance facts (NORMAL, emergency-sourced only,
    reporter-controlled location sharing, HIGHLY_CLASSIFIED always withheld).

## Design

DETECTRA glass aesthetic: deep-midnight gradient background, `detectra-grid-bg`,
`detectra-glass-card` panels, indigo accent, status/priority/sensitivity pills,
skeleton loading, section-level error + Retry, responsive grid (1 → 2 → 3 cols),
overflow-safety at 390px, `prefers-reduced-motion` respected (global CSS + no
essential animation).

## Runtime environment (reported for the section)

| Component | Version / state |
| --- | --- |
| Node.js | v24.20.0 |
| Express | 4.22.2 |
| Mongoose | 7.8.12 |
| MongoDB | Atlas server 8.0.32 |
| Backend API | `:5005` running (PID 20900) |
| Frontend dev | `:3000` running |
| AI service | `:5001` down — advisory stays rule-based; stated honestly in the UI |

## Verification

* Backend authorization probe: **47/47** (permissions matrix, owner-only 403s,
  IDOR, contacts/journeys honesty, aggressive NEG checks, audit trail
  `EMERGENCY_ASSIGNED` / `EMERGENCY_RESOLVED` / `AI_EMERGENCY_ANALYSIS` /
  `SAFETY_OVERRIDE` for the responder role).
* Backend suite: **501/501 tests, 14 suites**.
* Frontend: `CI=true react-scripts build` clean (no warnings).
* Browser smoke (CDP): **66/66** — all sections render from real data, real
  actions complete in-page, honest states present, denied routes → `/forbidden`,
  **7-role dashboard regression green**, no console errors, 390px no horizontal
  overflow, `prefers-reduced-motion` renders, cross-role login check.