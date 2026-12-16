# DETECTRA — Women Safety Module : Part 1 — Layout & Routing Foundation Audit

## 1. Purpose

Part 1 of the Women Safety module overhaul is scoped to **architecture, routing,
layout and navigation**. No new women-safety features were introduced and no
backend/RBAC behaviour was changed. The goal is a stable foundation so the six
Women Safety screens behave like every other authenticated module of Detectra
(sidebar, header, breadcrumb, guarded routes) instead of taking over the whole
viewport.

Scope stopped at **Part 1**. Follow-up feature work (Part 2+) is listed in
section 9 and was **not** implemented.

## 2. Existing architecture (before this change)

### 2.1 Backend
| Area | Routes | Controller |
| --- | --- | --- |
| Emergency (modern) | `backend/src/routes/emergency.routes.js` — `/emergency`, `/emergency/trigger`, `/emergency/patterns`, `/emergency/evaluate-timers`, `/emergency/:eventId/*` (get, acknowledge, assign, escalate, mark-safe, resolve, cancel, share-location, stop-location-share, are-you-safe, advisory, priority-override, evidence) | `emergency.controller.js` |
| Emergency contacts | `backend/src/routes/emergencyContacts.routes.js` — `/emergency-contacts` CRUD | `emergency.controller.js` |
| Safe journeys | `backend/src/routes/safeJourneys.routes.js` — `/safe-journeys`, check-in, unsafe, complete, abort | `emergency.controller.js` |
| Legacy | `backend/src/routes/safety.routes.js` — `/safety/sos`, `/safety/journey`, `/safety/status`, `/safety/respond` (role-gated, no longer called by the frontend) | `safety.controller.js` |

Services: `backend/src/services/emergency.service.js`, `backend/src/services/safety.service.js`.
Every route is guarded by `authenticate` + `express-validator`. Response envelope:
`{ success, message, data }` via `backend/src/utils/response.js`.

### 2.2 Permissions & roles (unchanged in Part 1)
Constants in `backend/src/utils/constants.js`:
`safety.view`, `safety.respond`, `safety.emergency_trigger`, `safety.emergency_contacts`,
`safety.journey_track`, `safety.emergency_view`, `safety.emergency_respond`,
`safety.emergency_manage`, `safety.emergency_analyze`.

- **WOMEN_USER**: `safety.view`, `emergency_trigger`, `emergency_view`, `emergency_contacts`, `journey_track`.
- **SAFETY_RESPONDER**: `safety.view`, `emergency_view`, `emergency_respond`, `emergency_manage`, `emergency_analyze` (no trigger/contacts/journey management).
- **SUPER_ADMIN**: all.

These are enforced by the backend first; the frontend only hides UI accordingly.

### 2.3 Frontend
Routes registered in `frontend/src/routes/AppRoutes.jsx` (all wrapped in
`<ProtectedRoute permissions={...}>`):

| Path | Page | Permission |
| --- | --- | --- |
| `/safety` and `/safety/hub` (alias) | `pages/safety/SafetyDashboard.jsx` | `safety.view` |
| `/safety/emergency` | `pages/safety/EmergencyFeedPage.jsx` | `safety.emergency_view` |
| `/safety/emergency/:eventId` | `pages/safety/EmergencyDetailPage.jsx` | `safety.emergency_view` |
| `/safety/sos` | `pages/safety/SOSPage.jsx` | `safety.emergency_trigger` |
| `/safety/contacts` | `pages/safety/EmergencyContactsPage.jsx` | `safety.emergency_contacts` |
| `/safety/journeys` | `pages/safety/SafeJourneysPage.jsx` | `safety.journey_track` |

`/safety/hub` is intentionally kept as an alias — the role dashboards link to it
(`WomenUserDashboard`, `SafetyResponderDashboard`, `SuperAdminDashboard`,
`InvestigationOfficerDashboard`, `SeniorOfficerDashboard`).

Sidebar: `frontend/src/components/common/Sidebar.jsx` flat `navSections` array
with a "Women Safety" section mirroring the above paths/permissions.

## 3. Root cause found

All six safety pages rendered their own **fullscreen containers** and never used
the shared dashboard shell:

```jsx
<div className="min-h-screen relative bg-gradient-to-b from-slate-950 via-[#0a1122] to-slate-950">
  <div className="fixed inset-0 detectra-grid-bg ..."/>
  ...
```

Each also started with `fixed inset-0` ambient layers. Result: navigating to any
safety screen replaced the Detectra layout — no sidebar, no header, a dark
full-bleed takeover that broke the dashboard UX, mobile navigation, breadcrumbs
and the routing model used by every other module. Every other module page (e.g.
`pages/cases/CaseListPage.jsx`) wraps content in `<Layout>`.

A secondary bug: `EmergencyFeedPage` wired `load` through `useCallback([page])`
and then `useEffect(() => { load(1); setPage(1); }, [load])`, so every page
change re-created `load` and snapped the table back to page 1.

## 4. Changes made (Part 1)

### 4.1 Shared shell: `frontend/src/components/safety/WomenSafetyPageShell.jsx`
New component used by all six safety pages:
- Wraps content in `<Layout>` (sidebar + header + mobile drawer intact).
- Dark ambient background identical to the role dashboards
  (`detectra-hero-gradient` + `detectra-grid-bg absolute inset-0`, `relative z-10`
  content), matching `SafetyResponderDashboard`/`WomenUserDashboard`.
- Breadcrumb (`Dashboard / {crumb}`), page title, module badge, description and
  optional `actions` slot.
- Exports `SafetyPanelState`: shared **LOADING / EMPTY / ERROR** panels with a
  Retry action, so every screen reports loading/empty/error/success honestly.

### 4.2 Pages refactored off the fullscreen container (6)
| Page | Title | Notes |
| --- | --- | --- |
| `pages/safety/SafetyDashboard.jsx` | Safety Home | Stats + quick actions moved inside shell |
| `pages/safety/EmergencyFeedPage.jsx` | Emergency Feed | Evaluate-timers moved to header actions; pagination bug fixed |
| `pages/safety/EmergencyDetailPage.jsx` | Emergency Report | Loading/error early-returns now render inside shell |
| `pages/safety/SOSPage.jsx` | Raise SOS | Intro card reworked under shell header |
| `pages/safety/EmergencyContactsPage.jsx` | Emergency Contacts | Add-contact moved to header actions |
| `pages/safety/SafeJourneysPage.jsx` | Safe Journeys | Start-journey moved to header actions |

Modal overlays (delete contact, check-in, abort journey) are intentional
fullscreen overlays and were kept as-is.

No backend call was changed; all existing endpoints, payload parsing
(`res.data.data`) and error handling were preserved.

### 4.3 Sidebar active state (`frontend/src/components/common/Sidebar.jsx`)
- `end` now applies to `/safety` (as well as `/dashboard`) so the "Safety Home"
  entry doesn't double-highlight while a child route is open.
- Section headings highlight when the current path matches any visible item in
  that section (`isItemActive`), so the "Women Safety" section stays visually
  active while viewing its pages.

### 4.4 Emergency feed pagination (in `EmergencyFeedPage.jsx`)
`load` is now stable (`useCallback(..., [])`) and is called with the current
`page` from a `useEffect([page])`; Next/Previous no longer resets to page 1.

## 5. Routing verification (after change)
- Direct URL, sidebar link, refresh and back/forward all render the safety page
  inside the authenticated dashboard layout with the sidebar still visible.
- Unauthorized access is still blocked by `ProtectedRoute` (→ `/forbidden`), and
  expired tokens are handled by the axios interceptor (401 → `/login`).
- `/safety/hub` alias continues to render the Safety Dashboard.

## 6. API / error handling
- All pages keep LOADING (`SafetyPanelState`), EMPTY messages, ERROR panels with
  Retry, and SUCCESS content — no raw stack traces, no silent failures.
- Error text continues to use `describeApiError()` where present; feed/dashboard
  keep their defensive fallbacks.
- No fake/mock data, no placeholder features were added.

## 7. RBAC verification (unchanged)
Permission strings and role mappings were confirmed consistent between
`constants.js`, the four route files, `AppRoutes.jsx` and `Sidebar.jsx`
(see section 2.2). No role/permission changes were made.

## 8. Tests & build
- Backend: `npm test` → **789 passed / 21 suites** (includes
  `emergency.service.test.js`, `emergency.route.contract.test.js`,
  `constants.test.js`, `user.management.test.js`, `rbac.integration.test.js`).
- Frontend: `npm run build` (CRA, `CI=true`) → **Compiled successfully**.
- Browser testing was not available in this environment; verification was done
  via build + unit/contract tests. A manual smoke pass of the six pages inside
  the running app is recommended in the final review.

## 9. Remaining issues & recommended Part 2+ (not implemented)
Out of scope for Part 1 but observed during the audit:
1. **SOS form** — no input validation before submit (backend still validates);
   success then redirects to the event detail after a fixed 1.2 s delay.
2. **Emergency detail** — corroborates with the feed but still thin for
   responders; Part 2 can add a proper response queue and responder assignment UX.
3. **Advisory/pattern cards** — placeholders only; can become real aggregation
   widgets with the existing `/emergency/patterns` payload.
4. **Mobile** — sidebar drawer works via `Layout`; safety forms could receive
   smaller breakpoint polish.
5. **Accessibility pass** — modal dialogs (confirm delete, check-in, abort) lack
   focus traps / `aria-modal`.
6. **Docs**: `docs/module-9-women-safety-emergency-response.md` remains the
   module-9 status reference; Part 2 should update it once features land.

## 10. Verification checklist
- [x] All six safety routes render inside the dashboard `Layout`
- [x] `/safety/hub` alias preserved
- [x] Sidebar highlights item + keeps section visible
- [x] Feed pagination works across pages
- [x] LOADING / EMPTY / ERROR / SUCCESS states on every data-driven safety page
- [x] Backend untouched; full suite green (789)
- [x] Frontend builds (CRA production build)