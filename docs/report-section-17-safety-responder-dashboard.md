# Final Report — Section 17: Safety Responder Dashboard

Scope: **`SAFETY_RESPONDER` only**. No `WOMEN_USER`, `READ_ONLY_OFFICER`, or other
dashboards were built in this section, and no final RBAC audit was performed.
Stopping after this section as instructed.

## What was built

`frontend/src/pages/dashboards/SafetyResponderDashboard.jsx` — full replacement of
the placeholder, DETECTRA glass aesthetic (`detectra-glass-card`, grid-bg, pills,
skeleton/empty/error+Retry), responsive (390px safe, 1→2→3 column grid),
`prefers-reduced-motion`-clean:

- Hero “Safety Response Command” + subtitle + role/clearance/scope chips + live
  mini-stats (feed, patterns scope, visible cases, “Live data · Connected”).
- 6 real-data metric tiles (Active, Needs attention, Awaiting, Resolved, High
  priority, My contacts).
- Emergency Response Queue (type/status/priority pills, shared-location chip,
  case-ref, age) linking to the existing `/safety/emergency/:eventId` detail page;
  filter chips All/Active/Attention/Resolved.
- Response Actions (target selector): **assign me, generate advisory, acknowledge,
  mark safe, resolve, escalate, priority override** — backend-enforced; disabled
  when a transition is invalid; errors shown verbatim.
- Requires Immediate Attention, Recent Response Activity (from real
  `statusHistory`), SOS Monitor (live type counts + no-external-dispatch notice),
  Search Safety Records (`/ai/search`, ACL-clamped, honest 0-state),
  Linked Safety Cases (9 emergency-sourced NORMAL cases), AI Emergency Advisory
  (rule-based), Emergency Contacts (self-scoped honesty: 0), Safe Journey
  Tracking (honest 403 explanation), **Status & Priority Hierarchy legend**
  (workflow chain + priority rank), Sensitivity & Privacy panel.

## Summary

The existing `/safety/dashboard` route now renders a full emergency monitoring and
response command console (`SafetyResponseCommand`) fed entirely by the real safety
backend. It reuses the existing Emergency/SOS/contacts/safe-journey APIs, the
existing `EmergencyDetailPage`, RBAC permissions, sensitivity/ACL clamps, and the
DETECTRA glass design language, and surfaces honest states everywhere. One real
backend authorization gap was found and fixed at the smallest root cause.

Backend authz probe **47/47**, backend suite **501/501 (14 suites)**, frontend
build clean, browser smoke **66/66** (incl. 7-role dashboard regression), docs
below.

## Final checklist (19)

### Permissions / RBAC — real, not decorative
1. **Permissions are the role's granted permissions.** Dashboard actions are
   driven by the backend's `safety.emergency_manage/responde/analyze`,
   `safety.view`, `evidence.view/create`, `documents.view`, `cases.view`
   permissions; nothing is hard-coded UI-only. Verified against the live
   permission grant at login.
2. **Restricted endpoints return real 403s and are never called by the UI.**
   `/safe-journeys`, `/audit`, `/security/*`, `/admin/*`, `/users`,
   `/workflow/instances`, `/breakglass` are blocked for the role (verified 403)
   and the dashboard renders honest “requires … permission / returns 403” panels
   where relevant instead of hitting them.
3. **Reporter-only operations are rejected for the responder.**
   `trigger`, `are-you-safe`, `share-location`, `stop-location` → 403 (verified).
4. **`SUPER_ADMIN` powers are not leaked to the responder.** No
   admin/users/security/config/break-glass/audit access (verified 403). Browser
   negatives: `/admin/dashboard`, `/auditor/dashboard` → `/forbidden`.

### Backend surface — reused, not duplicated
5. **No new routes were added.** The dashboard consumes the existing
   `/api/v1/emergency*`, `/api/v1/emergency-contacts`, `/api/v1/cases`,
   `/api/v1/ai/search` endpoints and the existing `/safety/emergency/:eventId`
   detail page.
6. **Rolled into the existing safety system.** Event model, status workflow,
   priority model, audit events, evidence and advisory services — all unchanged
   except the one case-access fix described below.
7. **Real data everywhere.** All tiles, queues, types, statuses, priorities,
   case references, and activity rows are derived from the live feed
   (`GET /emergency` → 11 records; statuses present: SOS / SILENT_SOS /
   THREAT_REPORT / MISSED_CHECK_IN).

### Honesty rules
8. **SOS data honesty.** SOS/silent-SOS/timer/missed-check-in
   delivery is described as tracked to the Detectra response centre; the UI never
   claims external dispatch (police/responder arrival), because the backend does
   not model it.
9. **Location honesty.** A location is shown only when the backend reports
   `locationShared === true` (reporter-controlled); otherwise “No shared
   location”.
10. **No fabricated counts.** Metrics (“Active”, “Needs attention”, “Awaiting”,
    “Resolved”, “High priority”, “My contacts”) are computed from the fetched
    feed; “My contacts” is 0 because the responder account has no self-scoped
    contacts.
11. **No auto case conversion.** Threat and harassment reports stay safety
    records; the dashboard does not convert them, and the backend never creates a
    linked case for those types (verified).
12. **Contacts & journeys honesty.** Contacts panel shows the real self-scoped
    list (0) and explains per-account ownership; safe-journey panel explains the
    403 rather than pretending access.
13. **AI honesty.** Advisory is the rule-based emergency advisory generator
    (`EMERGENCY_ADVISORY-RULE-V1`) labelled as non-replacing human judgement; the
    dashboard works while the external AI service is offline.

### Backend authorization fix (smallest root cause)
14. **Found + fixed: `SAFETY_RESPONDER` case visibility.** The case access
    builders only exposed identity-linked cases, so the emergency module's
    auto-linked safety cases were invisible (0 rows / 403). Fix: responders may
    see emergency-sourced cases (`tags: ^emergency:`) within their NORMAL
    clearance — applied to both `caseAccess.js` and `case.service.js` so list and
    per-record checks stay in sync. Verified: **9** NORMAL emergency cases
    visible; the HIGHLY_CLASSIFIED linked case still **403**; investigation
    cases remain invisible.

### Auditability
15. **All real actions are audited.** Assign, resolve, advisory, priority
    override performed through the page generate
    `EMERGENCY_ASSIGNED` / `EMERGENCY_RESOLVED` / `AI_EMERGENCY_ANALYSIS` /
    `SAFETY_OVERRIDE` rows for `SAFETY_RESPONDER` with actor/role/result/
    requestId/timestamp (verified via `/audit` as SUPER_ADMIN). IDOR probe on an
    unknown eventId → 404.

### Regression & delivery
16. **Backend tests: 501/501 (14 suites).** Note: the spec expected “492” — the
    repo's actual suite count is 501; the real number is reported.
17. **Frontend build clean** (`CI=true react-scripts build`, no warnings).
18. **Browser smoke (CDP): 66/66** — all screen sections render from real data;
    real actions complete in-page without bouncing to `/forbidden`; denied routes
    → `/forbidden`; search returns results or the honest ACL-clamp state; no
    console errors; **390px viewport → no horizontal overflow**;
    `prefers-reduced-motion` renders; cross-role login check (WOMEN_USER lands on
    `/women/dashboard`, not the responder dashboard); **7-role dashboard
    regression green** (SUPER_ADMIN, INVESTIGATION_OFFICER, SENIOR_OFFICER,
    SUPER_OFFICER, FORENSIC_OFFICER, LEGAL_OFFICER, COURT_USER each land on their
    own dashboard).
19. **Documentation delivered.** `docs/ui-safety-responder-dashboard.md`
    (this report's companion), plus this report.

## Runtime environment (reported for the section)

| Component | Version / state |
| --- | --- |
| Node.js | v24.20.0 |
| Express | 4.22.2 |
| Mongoose | 7.8.12 |
| MongoDB (Atlas `DETECTRA` DB) | server 8.0.32; `seed-safety-demo.js` is idempotent (exits if data exists) |
| Backend API | `:5005` running (PID 20900) |
| Frontend dev | `:3000` running |
| AI service | `:5001` down — dashboard explicitly reports rule-based advisory instead |
| Other listeners | `:5000` is macOS ControlCenter (not part of the application) |

## Verification artifacts

* Backend authorization probe: `/tmp/safety-responder-probe.mjs` — **47/47**.
* Browser smoke: `/tmp/cdp-safety-responder.mjs` — **66/66** (incl. 7-role
  regression).
* Backend tests: 14 suites / **501 passed**.
* Build: `CI=true react-scripts build` — clean.

## Repository changes

* `backend/src/utils/caseAccess.js`, `backend/src/services/case.service.js` —
  SAFETY_RESPONDER case-access scope for emergency-sourced NORMAL cases.
* `frontend/src/pages/dashboards/SafetyResponderDashboard.jsx` — full dashboard.
* Backend running at `:5005` (PID 20900).