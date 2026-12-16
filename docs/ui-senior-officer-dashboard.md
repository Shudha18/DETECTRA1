# Section 11 — SENIOR_OFFICER Dashboard (Senior Investigation Command)

## Overview
The Senior Investigation Command (`/senior/dashboard`) gives the supervising senior officer a
premium, all-glass, production dashboard built **entirely from real, ACL-scoped backend data** — no
mock statistics, no fabricated counters/feeds. It reuses only existing APIs and routes (`/cases`,
`/cases/stats`, `/documents`, `/evidence`, `/evidence/dashboard`, `/workflow/stats`,
`/workflow/instances/pending`, `/search`, unauthenticated `/health`). Access is role-scoped by
`ProtectedRoute roles={[SUPER_ADMIN, SENIOR_OFFICER]}` and, authoritatively, by the backend ACL — the
frontend adds no bypass and renders only what the SENIOR_OFFICER permission set and clearance allow
(`cases.view`, `workflow.view`, `documents.view`…). No new permissions, roles, endpoints or backend
analytics were added.

The old placeholder was replaced in place. **Work stops here — SECTION 12 IS NOT STARTED.**

## Scope
Only the SENIOR_OFFICER dashboard surface was delivered (one rewritten
`SeniorOfficerDashboard.jsx`). No backend code changed, no new endpoints, no new pages, no duplicate
routes (the `/senior/dashboard` route + Super Admin fallback already existed). Cases, documents,
evidence, workflow and search pages were **not** rebuilt — the dashboard integrates with them via
navigation links and live API reads.

## Section 11 → dashboard mapping (spec requirements)
| Spec goal | Where satisfied |
|---|---|
| Senior-officer role surface, no duplicates, reuse existing APIs | Rebuilt `/senior/dashboard`; no new backend module, routes or pages |
| Role specific design only, never copy other roles' privileged info | Only SENIOR_OFFICER–permitted surfaces; admin/audit/user surfaces (need `audit.view`, `users.*`) are absent; Quick Actions are `hasPermission`-gated |
| Hero | "Senior Investigation Command" + logged-in user name + `SENIOR OFFICER` badge + live system-status pill (backend/db/AI from `/health`) + live date/time + Refresh |
| Global Search entry | Full-width entry → existing `/search` |
| Requires Attention | Real-data items only: workflow actions within review scope, correction-required workflows, docs requiring review; honest "All investigations are currently up to date." empty state |
| Primary metrics | 6 live tiles: Active Cases, Awaiting My Action (`workflowStats.queueTotal`), Workflow Actions (`workflowStats.total`), Correction Required, Confidential Cases (within clearance), Documents Awaiting Review |
| Senior Review Queue (workflow supervision) | Real actionable instances from `GET /workflow/instances/pending` (filtered to non-empty `actionsAllowed`), with workflow definition, case ref, status, current step, **Take Action** (existing `WorkflowActions` modal enumerating only authorized actions) and Open Case links |
| Workflow Overview | 9-status distribution from `GET /workflow/stats` (`statusCounts`) with Awaiting My Action highlight |
| Sensitive Investigations | CONFIDENTIAL cases only (SENIOR_OFFICER clearance = level 1: NORMAL + CONFIDENTIAL; SENSITIVE/HIGHLY_CLASSIFIED are never shown) with an explicit clearance note |
| Investigation Portfolio | All authorized case records — Case Number \| Title \| Status \| Sensitivity \| Assigned \| Updated \| Action→`/cases/:id` |
| Investigator Workload | Real aggregate of authorized case records by assigned officer (active/total/pending review — no new backend analytics) |
| Documents Requiring Review | Real PENDING_REVIEW / CORRECTION_REQUIRED / AI_PROCESSED docs (ACL-scoped) + document/case numbers |
| Evidence & Chain of Custody | `GET /evidence/dashboard` summary (total, in custody, examining, sealed, integrity issues) + recent evidence with status & integrity badges; honest "integrity issues" alert |
| Investigation Intelligence | Live `/health` probe — AI offline renders honest "AI Service Unavailable"; advisory-only notice; links to `/search` and `/ai-analysis` (SO holds `documents.verify` so the deep link is legitimate) |
| Quick Actions | Permission-gated (Upload Document present; **no Create Case** — SO lacks `cases.create`; no `/admin/users`, `/security`, `/audit`) |
| Recent Investigation Activity | Derived **only** from authorized case/document/evidence records (SO has no `audit.view` → `/audit` never called); timestamped, linked, honest source-scope note |
| System Health | Backend API / Database / uptime from `/health` |
| Security / no bypass | Backend ACL + step-assignment authoritative (verified 403 on unauthorized REJECT, `/audit`, `/users`, `/security/config`); `ProtectedRoute` role gate; no fake data, no secret leakage |
| Loading / Error / Empty | Skeleton cards on first load (hero visible), per-section "unavailable + Retry" on failure, honest empty states, non-destructive Refresh |
| Sidebar highlight | Sidebar "Dashboard" highlights on the real path (`/senior/dashboard`) via `getDashboardPath()` + `end` (Section 9 change) — re-verified for SO |
| Responsive & a11y | Grid→stack layouts, scrollable tables, semantic `<section aria-label>`s |
| Tests & docs | Backend 492/492; frontend build; CDP smoke (SO + IO negative + SA regression + unauth + security negatives); this document |

## Root causes addressed
1. **Placeholder dashboard** — the SO route rendered a 21-line stub with zero backend wiring. It is
   now a real data dashboard.
2. **No supervisor-bound workflow surface existed** — `/workflow/instances/pending` is
   action-role-scoped and returns `actionsAllowed` per instance; the request row is shown with a
   **Take Action** modal that enumerates exactly the actions the backend will authorize.
3. **Case sensitivity was unprotected in display** — SO clearance is level 1
   (`CLEARANCE_BY_ROLE`), so SENSITIVE/HIGHLY_CLASSIFIED records must never appear. Sections are
   derived from the backend ACL output, and the "Sensitive Investigations" card only ever lists
   CONFIDENTIAL cases with an explicit clearance note.
4. **"Recent activity" had no SO-safe source** — SO lacks `audit.view` (backend 403 on `/audit`), so
   the feed is derived from authorized case/document/evidence records.
5. **AI service is offline (port 5001)** — the Intelligence section reports the service's honest
   state instead of fabricating analysis results.

## Changes
- `frontend/src/pages/dashboards/SeniorOfficerDashboard.jsx` — full rewrite of the placeholder
  (same file path/route, same design language as the SA/IO dashboards). New sections: command hero,
  global search entry, Requires Attention, 6 metric tiles, Senior Review Queue (+ reusable
  `WorkflowActions` modal), Workflow Overview, Sensitive Investigations, Investigation Portfolio,
  Investigator Workload, Documents Requiring Review, Evidence & Chain of Custody,
  Investigation Intelligence, Quick Actions, Recent Investigation Activity, System Health, Refresh,
  skeleton/per-section error/empty states.
- No other files changed (Sidebar and routes were already correct from Section 9).
- No backend files were changed.

## API contracts consumed (all live-verified as SENIOR_OFFICER)
| Endpoint | Auth | Key fields used |
|---|---|---|
| `GET /cases/stats` | SO (`cases.view`) | total, open, underInvestigation, pendingReview, approved, closed, archived, onHold, rejected, highPriority, critical |
| `GET /cases?limit=12&sortBy=-updatedAt` | SO (`cases.view`) | cases[]{caseNumber,title,status,sensitivity,assignedOfficers[],investigators[],createdBy,updatedAt}, pagination.total |
| `GET /documents?limit=50&sortBy=-uploadedAt` | SO (`documents.view`) | documents[]{documentNumber,title,caseId{caseNumber,_id},documentType,status,aiStatus,uploadedAt} |
| `GET /evidence/dashboard` | SO (`evidence.view`) | summary{total, …inCustody, underExamination, sealed, integrityIssues, integrityChecked} |
| `GET /evidence?limit=8&sortBy=-updatedAt` | SO (`evidence.view`) | evidence[]{evidenceNumber,title,caseId{caseNumber},status,integrityStatus} |
| `GET /workflow/stats` | SO (`workflow.view`) | statusCounts{9}, queueTotal (SO-scoped = 18), total (21) |
| `GET /workflow/instances/pending?page=1&limit=50` | SO (`workflow.view`) | instances[]{_id, workflowId, definitionName, status, currentStepNumber, steps[]{isCurrent,assigneeRole}, actionsAllowed[], entity{caseId,caseNumber,caseTitle,caseStatus,caseSensitivity}, updatedAt} |
| `GET /health` | none | status, database.status, firebase.initialized, uptime |
| (AI) `GET :5001/health` | none | AI status (verified offline → honest "AI Service Unavailable") |

## Live-verified numbers (seed data, senior.officer@detectra.com)
- Cases: **17 total** (10 open, 1 under investigation, 1 pending review, 1 approved, 1 archived,
  1 rejected; 3 high priority, 1 critical).
- Workflow: **21 total / 18 queue (SO-scoped) / 10 actionable**; statuses WAITING_APPROVAL 11,
  APPROVED 2, CANCELLED 3, REJECTED 1, SENT_BACK 1, CORRECTION_REQUIRED 1.
- Documents: **17**; evidence: summary **total 14** (in custody 3, under examination 3, sealed 3,
  released 2, returned 2, archived 1; integrityIssues 0, integrityChecked 4).
- Sensitive Investigations card: CONFIDENTIAL cases only (e.g., CASE-2026-000010), never
  SENSITIVE/HIGHLY_CLASSIFIED.

## Behaviour matrix (verified live)
| Actor | Access | What they see |
|---|---|---|
| SENIOR_OFFICER | ✅ real dashboard | 17 ACL-scoped cases, 10 actionable workflow instances (Take Action modal lists only authorized actions), 17 docs, 14 evidence items, honest AI offline, permission-gated Quick Actions, activity from authorized records |
| SUPER_ADMIN | ✅ (`/senior/dashboard` includes SA) | Same SO surface when on this route; separate Command Center unaffected |
| INVESTIGATION_OFFICER | ❌ `/senior/dashboard` → `/forbidden` | No bypass |
| SUPER_ADMIN | ✅ regression | `/admin/dashboard` Command Center still renders |
| Not logged in | ❌ `/senior/dashboard` → `/login`; unauthenticated APIs → 401 | — |
| SO → `/audit`, `/users`, `/security/config` | ❌ backend 403 | Dashboard never calls them |
| SO → REJECT a workflow step assigned to LEGAL_OFFICER | ❌ backend 403 "You are not assigned to this workflow step." | No mutation |

## Tests
- **Backend suite:** `npm test` (backend) — **492 passed / 492 total, 14 suites** (unchanged
  baseline; no backend code touched).
- **Frontend build:** `npm run build` (frontend) — compiled successfully (CI treat-warnings-as-error,
  zero eslint errors; unused `CASE_STATUS_META` const removed to satisfy the linter).
- **Browser smoke:** `/tmp/cdp-senior-dashboard.mjs` (raw-CDP harness, Chrome) —
  **ALL 73 CHECKS PASSED**:
  - SO login → `/senior/dashboard`; hero (title "Senior Investigation Command", SENIOR OFFICER
    badge, user name, clock, system pill). Global Search entry; Requires Attention shows **real**
    items (18 workflow actions in scope, 1 correction-required, 1 doc flagged).
  - All 6 metric tiles present; Senior Review Queue renders 8 actionable rows (out of 10/18) with
    workflow statuses and a **Take Action** button; modal opens and lists only authorized actions
    (Approve/Reject/Send Back/…); no submission (no seed-data mutation).
  - Workflow Overview (9 statuses + Awaiting My Action highlight); Sensitive Investigations shows
    CONFIDENTIAL only with clearance note and **no HIGHLY_CLASSIFIED leak**; Investigation Portfolio
    (CASE numbers, `/cases/:id` links); Investigator Workload (real officer + active/total counts);
    Documents Requiring Review rows link to real targets; Evidence & Chain of Custody (EVD numbers,
    custody metrics); Investigation Intelligence honest ("AI Service Unavailable"), advisory notice,
    links to `/search` and `/ai-analysis`; Quick Actions gated (Upload Document present, **no Create
    Case**, no `/admin/users`,`/security`,`/audit`); Recent Investigation Activity (10 entries) with
    authorized-source note; System Health.
  - **No restricted data leak**: "Highly Classified" absent from page; no secrets in DOM.
  - Backend authority as SO: unauthorized workflow `REJECT` → **403**; `/audit` → **403**;
    `/users` → **403**; `/security/config` → **403**.
  - IO → `/senior/dashboard` → `/forbidden`; SA → `/admin/dashboard` regression OK;
    unauthenticated → `/login`.
  - **Zero console errors** during SO dashboard load.
- Screenshots: `/tmp/senior-shots/senior-dashboard-desktop.png`, `senior-dashboard-mobile.png`.

## Security notes
- Only-real-role data: backend ACL (`buildCaseAccessQuery`) + action-role workflow guards scope every
  feed to the SO; the surface never calls `/audit` (403) and never deep-links into pages requiring
  permissions SO lacks.
- Clearance enforced in display: SENSITIVE/HIGHLY_CLASSIFIED case rows are never rendered
  (SO clearance level 1); the Sensitive Investigations card carries an explicit clearance note.
- Quick Actions and Requires Attention items are `hasPermission`-gated (no Create Case — SO lacks
  `cases.create`).
- Workflow authority: the Take Action modal only offers backend-authorized actions; an attempted
  action on another role's step returns 403 before any mutation.
- AI honesty preserved: offline service rendered as unavailable; advisory-only labelling.
- No secrets in the bundle.

## Known limitations
- Recent Investigation Activity is a derived feed (authorized case/document/evidence records), not
  full audit logs — SO has no `audit.view`, by design.
- "Documents awaiting review" is a snapshot of the ACL-scoped document set at load; Refresh re-queries.
- Dashboard counts are point-in-time; manual Refresh re-queries all sources.
- AI-capability card marks capabilities "Offline" with the service down (current real state).

## Files
- Changed: `frontend/src/pages/dashboards/SeniorOfficerDashboard.jsx`
- Reused (unchanged): `frontend/src/components/workflow/WorkflowActions.jsx`,
  `frontend/src/utils/workflowOptions.js`, `frontend/src/utils/helpers.js` (describeApiError/formatRelativeTime),
  `frontend/src/services/{case,workflow,document,evidence}.service.js`
- Unchanged (Section 9): `frontend/src/components/common/Sidebar.jsx`,
  `frontend/src/routes/AppRoutes.jsx`
- Smoke harness: `/tmp/cdp-senior-dashboard.mjs`, screenshots `/tmp/senior-shots/`