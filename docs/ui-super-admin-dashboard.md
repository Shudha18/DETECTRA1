# Section 9 — SUPER_ADMIN Command Center Dashboard

## Overview
The Super Administrator Command Center (`/admin/dashboard`) answers "what is happening across the
platform right now?" as a premium, all-glass production dashboard built **entirely from real backend
data** — no mock statistics, no hard-coded values, no fabricated metrics. It reuses the existing
`/api/v1/admin/dashboard` aggregate plus four purpose-built admin endpoints
(`/workflow/stats`, `/audit/stats`, `/users/permissions/matrix`, unauthenticated `/health`). Access
is SUPER_ADMIN-scoped, enforced by the backend (authoritative) with `ProtectedRoute roles` as the
first gate; the frontend adds no bypass. All other modules (cases, documents, evidence, cases,
safety, workflows, AI, search, sharing) were **not** rebuilt — the dashboard only integrates with
them through navigation links and live API reads.

This was the first role-specific dashboard in the DETECTRA UI, and work stops after Section 9 — no
other role dashboards were started.

## Scope
Only the SUPER_ADMIN dashboard surface and its navigation wiring were delivered: a rewritten
`SuperAdminDashboard.jsx`, a sidebar highlight fix, and a live-verification pass. No backend code
changed. Sharing UI (Section 8) remains intact and unaffected.

## Section 9 → dashboard mapping (spec requirements)
| Spec goal | Where satisfied |
|---|---|
| §1–3 Role-specific first dashboard, no duplicates | Rebuilt `/admin/dashboard`; reuses existing aggregate + admin endpoints; no new backend APIs |
| §4 Hero "Command Center" + user name + SUPER ADMIN badge + system status + date/time | Command Center hero with logged-in user name, `SUPER ADMIN` badge, live system-status pill, live date/time |
| §5 Possible metric cards | Total Users / Active Users / Total Cases / Total Documents / Evidence Items / Workflow Instances (from `/workflow/stats`) / Open Security Alerts / Active Emergencies |
| §6–9 Cases ● Status chart, Documents ● AI, Evidence ● integrity, User admin overview | Investigation Overview stacked bar (9 case statuses), Document Intelligence, Evidence & Chain of Custody, User & Role Overview |
| §10 Workflow overview ● 9-status distribution + Approval Queue + "My Approval Queue" | Approval & Workflow Center: full 9-status grid from `/workflow/stats.statusCounts` (NOT_STARTED…CANCELLED), queue totals, "My Approval Queue" → `/workflow` |
| §11 Security overview ● alerts + failed logins + permission denials + audit-chain integrity | Security Command Center: open/acknowledged/resolved alerts, failed logins, unauthorized attempts, audit event total, audit severity distribution, honest integrity state |
| §12 Recent administrative activity (audit) | Recent Administrative Activity feed (real audit logs) |
| §13 Women safety | Women Safety & Emergency Response (real events) |
| §14 AI honest status | AI Intelligence card reflecting live `/health` probe (OFFLINE = "AI Service Unavailable" surfaced honestly) |
| §15 User management entry | Manage Users quick-action + section header link → `/admin/users` |
| §16 Users/Roles/Permissions summary | User & Role Overview: role distribution + roles count + permissions count from real matrix (+ honest "n/a" + "matrix unavailable" if it fails) |
| §17 Quick actions | 10 permission-gated quick actions linking to existing modules |
| §18 Recent cases: Case Number, Title, Status, Sensitivity, Updated, Action | Recent Cases table with exactly those six columns; "View" → `/cases/:id` |
| §19 Pending work / requires attention | **Requires Attention** section — only real-data items are rendered (workflow queue, correction-required, open alerts, failed logins, unauthorized attempts, integrity, evidence issues, active emergencies, AI failures); "No items currently require attention" when empty |
| §20 System/health | System Health card (Backend, Database, AI, Authentication) from live `/health` |
| §21 Global search entry | Full-width Global Search entry → existing `/search` module (no new search built) |
| §22 Refresh that doesn't destroy layout | Manual Refresh button re-fetches all sources without blanking the page |
| §23 Loading states w/o blank screen | Skeleton cards render during first load; hero remains visible |
| §24 Error states per section | Per-source errors degrade to "…unavailable" + Retry while other sections still render |
| §25–29 Empty states, visuals, animations, responsive, a11y | Honest empty states; glass design; `Reveal` fade-in; grid→stack responsive; semantic sections + aria-labels |
| §30 Security / no bypass | Backend authoritative; `ProtectedRoute roles=['SUPER_ADMIN']`; per-item permission gating via `hasPermission` |
| §31 Sidebar highlight | Sidebar "Dashboard" now highlights on the role's real dashboard path (`/admin/dashboard`), not only `/dashboard` |

## Root causes addressed
1. **Dashboard existed but missed the workflow picture** — the old dashboard only surfaced
   pending/completed/rejected from the aggregate and had no concept of the 9-status workflow
   distribution or the approval queue. It now presents the full `/workflow/stats` breakdown and
   "My Approval Queue".
2. **No security "hot" metrics** — failed logins and unauthorized attempts existed in `/audit/stats`
   but were never surfaced. They are now first-class items in Security Command Center and
   Requires Attention.
3. **No requires-attention surface** — the old page had no prioritised "what needs me now" section.
4. **No global search entry** — users had to know `/search` existed. A one-click global search entry
   was added at the top of the dashboard.
5. **Recent cases had no Updated/Action** — the spec's exact column set was off (showed Created, no
   action column).
6. **Recent Document deep-links were broken** — the table linked `/documents/:id` which has no route
   (404). It now links to `/documents`.
7. **Full-page loading/error** — the whole page vanished behind a spinner on load and hard-failed on
   error. Now: skeleton cards on first load, per-section "unavailable + Retry" on partial failure,
   and a non-destructive manual Refresh.
8. **Sidebar highlight** — Dashboard's `NavLink` pointed at `/dashboard`, so it never highlighted on
   `/admin/dashboard`. Now it resolves the role dashboard path.
9. **AI honesty** — the AI service was verified offline at runtime; the card/labels/badges reflect
   the real `/health` probe (shows "AI Service Unavailable"), never a fake "Online".

## Changes
- `frontend/src/pages/dashboards/SuperAdminDashboard.jsx` — full rewrite (same file path/route,
  same design language) closing every gap above. Added data sources:
  - `workflowService.getStats()` → `/workflow/stats` (9-status `statusCounts`, `queueTotal`, `total`)
  - `auditService.getStats()` → `/audit/stats` (failedLogins, unauthorizedAttempts, total,
    bySeverity, highCritical)
  - `userService.getPermissionMatrix()` → `/users/permissions/matrix` (roles & permissions counts)
  - live `/health` + AI `/health` probes (unchanged pattern)
  - All are `Promise.allSettled`-style; each section renders its own loading/error/empty state.
  - New sections: Requires Attention, Global Search entry, full workflow status grid + queue,
    role/permission summary line, security hot metrics + severity distribution, Refresh button,
    skeleton loading, per-section retry.
  - Recent Cases now: **Case Number | Title | Status | Sensitivity | Updated | Action→View**.
  - Recent Documents deep-links fixed to `/documents`.
- `frontend/src/components/common/Sidebar.jsx` — Dashboard nav item now resolves to the role's real
  dashboard path via `getDashboardPath()` so it highlights on `/admin/dashboard`.
- No backend files were changed. Sharing (Section 8) untouched. No secrets in source.

## API contracts consumed (live-verified)
| Endpoint | Auth | Key fields used |
|---|---|---|
| `GET /admin/dashboard` | SA | users(total/active/inactive/byRole), cases(total + 9 statuses + recentCases), documents(total + 6 statuses + ai + recentDocuments), evidence(total + statuses + integrityIssues/Intact), workflows(total/pending/…), security(open/acknowledged/resolved/totalAlerts/recentAlerts), audit(total/recentLogs/integrity), safety(active/total/resolved + recentEvents) |
| `GET /workflow/stats` | SA | statusCounts{NOT_STARTED,IN_PROGRESS,WAITING_APPROVAL,SENT_BACK,CORRECTION_REQUIRED,REJECTED,APPROVED,COMPLETED,CANCELLED}, queueTotal, total |
| `GET /audit/stats` | SA | bySeverity{INFO,LOW,MEDIUM,HIGH,CRITICAL}, failedLogins, unauthorizedAttempts, highCritical, total, integrity{valid,checked,fullyVerified} |
| `GET /users/permissions/matrix` | SA (`users.manage_roles`) | roles[], permissions[], rolePermissions{} |
| `GET /health` | none | database.status, firebase.initialized, uptime |
| (AI) `GET :5001/health` | none | AI status (verified offline → rendered OFFLINE/unavailable) |

## Behaviour matrix (verified live)
| Actor | /admin/dashboard access | What they see |
|---|---|---|
| SUPER_ADMIN | ✅ real dashboard | All sections with live data (role counts, workflow queue 18, failed logins 3, unauthorized attempts 30, open alerts 8, active emergencies 1, recent cases 10 rows, alerts preview) |
| INVESTIGATION_OFFICER | ❌ `/forbidden` (frontend) **and** 403 from backend | Behind a data-driven dashboard; no OverrideAccess, no bypass |
| Not logged in | ❌ redirect `/login`; unauthenticated `GET /admin/dashboard` → 401 | — |

## Tests
- **Backend suite:** `npm test` (backend) — **492 passed / 492 total, 14 suites** (unchanged
  baseline; no backend code touched).
- **Frontend build:** `npm run build` (frontend) — compiled successfully (`CI=true`, zero eslint
  errors).
- **Browser smoke:** `/tmp/cdp-dashboard.mjs` (raw-CDP harness, Chrome) —
  **ALL CHECKS PASSED (52 checks)**:
  - SA login → `/admin/dashboard`; hero (title, SUPER ADMIN badge, user name, clock, system pill).
  - Global Search entry; Requires Attention with real items (18 awaiting approval, correction,
    8 open alerts); System Health incl. honest AI "Unavailable".
  - Security Command Center (audit chain, failed logins, unauthorized attempts, audit events).
  - User & Role Overview + roles/permissions summary; Workflow Center with 9-status grid and
    "My Approval Queue"; Document Intelligence; Evidence; AI Intelligence.
  - Women Safety; Quick Actions; Recent Administrative Activity.
  - Recent Cases (Updated + Action columns, 10 real rows); Recent Documents (no broken `:id` links).
  - Security Alerts Preview; manual Refresh keeps layout + data; **zero console errors**.
  - Backend authority: unauthenticated `/admin/dashboard` → 401; SA → 200; `/workflow/stats`,
    `/audit/stats`, `/users/permissions/matrix` → 200.
  - IO login → own dashboard; IO `/admin/dashboard` → `/forbidden` and backend 403; no secrets leaked.

## Security notes
- No frontend-only role gate: `ProtectedRoute roles={['SUPER_ADMIN']}` and backend 403 are verified
  together in the smoke test; a non-SA is forbidden at both layers.
- Quick actions, Requires Attention items, and alert previews are individually permission-gated
  (`hasPermission`) so a low-privilege read of the component could never surface data it cannot see.
- Auditing/failed-login/unauthorized metrics are shown only with `audit.view`; evidence metrics only
  with `evidence.view`; safety only with `safety.emergency_view`.
- No secrets or credentials anywhere in the bundle (smoke-tested for the Firebase key pattern).
- AI honesty preserved: offline service rendered as unavailable, never faked online.

## Known limitations
- `permissions: n/a / matrix unavailable` gracefully shown if the matrix endpoint is ever restricted.
- Audit-chain integrity is honestly reported as COMPROMISED (a real `DOCUMENT_VIEWED` record has a
  malformed nested `caseId`) — surfaced with its reason, link to `/audit`, never silently ignored.
- Dashboard counts are point-in-time snapshots; manual Refresh re-queries every source.