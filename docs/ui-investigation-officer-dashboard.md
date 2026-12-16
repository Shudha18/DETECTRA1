# Section 10 — INVESTIGATION_OFFICER Dashboard (Investigation Workspace)

## Overview
The Investigation Officer Workspace (`/investigator/dashboard`) gives a case officer a premium,
all-glass, production dashboard built **entirely from real, ACL-scoped backend data** — no mock
statistics, no hard-coded values, no fabricated metrics. It reuses only existing APIs and routes
(`/cases`, `/cases/stats`, `/documents`, `/evidence`, `/evidence/dashboard`, `/workflow/stats`,
`/workflow/instances/pending`, `/search`, unauthenticated `/health`). Access is role-scoped by
`ProtectedRoute roles={INVESTIGATION_ROLES}` (SUPER_ADMIN, INVESTIGATION_OFFICER, SENIOR_OFFICER,
SUPER_OFFICER, READ_ONLY_OFFICER) and, authoritatively, by the backend ACL — the frontend adds no
bypass. `READ_ONLY_OFFICER` reaches the same route and sees the same surface with its own narrower
permission set automatically gating every action.

The old placeholder (three dummy `StatsCard`s + stub feeds) was replaced in place. **Work stops
here — no other role dashboard (SENIOR_OFFICER, SUPER_OFFICER, FORENSIC_OFFICER, LEGAL_OFFICER,
COURT_USER, AUDITOR, SAFETY_RESPONDER, WOMEN_USER, READ_ONLY_OFFICER) was started.**

## Scope
Only the INVESTIGATION_OFFICER dashboard surface was delivered (one rewritten
`InvestigationOfficerDashboard.jsx`). No backend code changed, no new endpoints, no new pages, no
duplicate routes. Cases/documents/evidence/search/workflow pages were **not** rebuilt — the
dashboard integrates with them via navigation links and live API reads.

## Section 10 → dashboard mapping (spec requirements)
| Spec goal | Where satisfied |
|---|---|
| §1–3 IO-specific dashboard, no duplicates, reuse existing APIs | Rebuilt `/investigator/dashboard`; no new backend module, routes or pages |
| §4 Role-specific design only, never copy other roles' privileged info | Investigation Workspace uses only IO-permitted surfaces; admin/user/metrics that need `audit.view`/`users.*` are absent |
| §5 Hero | "Investigation Workspace" + logged-in user name + `INVESTIGATION OFFICER` badge + live system-status pill (backend/db/AI from `/health`) + live date/time + Refresh |
| §6 My Cases (primary) | Full-width table: **Case Number \| Title \| Status \| Sensitivity \| Assigned \| Updated \| Action→`/cases/:id`** from `GET /cases` (ACL-scoped; sorted by `-updatedAt`) |
| §7 Case Status Overview | Stacked status bar + legend from `GET /cases/stats` (real 9-case-status counts), High Priority & Critical rows, honest ACL-scoping note |
| §8 Document Investigation | "Documents awaiting review" banner + list (real PENDING_REVIEW/CORRECTION_REQUIRED docs, ACL-scoped), document + case numbers, review focus |
| §9 Evidence & Chain of Custody | `GET /evidence/dashboard` summary (total, in custody, examining, sealed) + integrity-issue alert + recent evidence with status & integrity badges; no false forensic capability claims |
| §10 Investigation Workflow | 9-status distribution from `GET /workflow/stats` + **My Action Queue** label + real queue total, plus **My Action Queue** list from `GET /workflow/instances/pending` (definition name, case ref, status, current step) |
| §11 Global Search entry | Full-width Global Search entry → existing `/search` |
| §12 AI Assistant | **AI Intelligence** card with live `/health` probe (AI offline → honest "AI Service Unavailable"), capabilities list, advisory-only notice; deep doc analysis link points to `/search` (AI Analysis page requires `documents.verify`, which IO lacks) |
| §13 Requires Attention | Real-data items only: workflow queue awaiting action, correction-required workflows, docs awaiting review, evidence integrity issues, cases pending review; "You're all caught up." when empty |
| §14 Recent Investigation Activity | Derived **only** from authorized case/document/evidence records (IO has no `audit.view`, so `/audit` is never called); timestamped, linked, with an honest source-scope note |
| §15 Quick Actions | Permission-gated actions (cases.view, documents.upload, documents.view, evidence.view, workflow.view, safety.view) linking to existing modules; no admin-only entries |
| §16 Security / no bypass | Backend ACL authoritative (verified 403 on `/audit`, `/admin/dashboard`); `ProtectedRoute` role gate; no fake data, no secret leakage |
| §17 Loading / Error / Empty | Skeleton cards on first load (hero visible), per-section "unavailable + Retry" on failure, honest empty states, non-destructive Refresh |
| §18 Performance | ~9 parallel-safe requests on mount (stats/cases/documents/evidence-dashboard/evidence/workflow-stats/workflow-pending + 2 health probes), no polling, one page |
| §19 Sidebar highlight | Sidebar "Dashboard" highlights on the role's real path (`/investigator/dashboard`) via `getDashboardPath()` + `end` (Section 9 change) — re-verified for IO |
| §20 Responsive & a11y | Grid→stack layouts, scrollable tables, semantic `<section aria-label>`s, reduced-motion safe |
| §22–25 Tests & docs | Backend 492/492; frontend build; CDP smoke (IO + SA regression + unauthenticated + security negatives); this document |

## Root causes addressed
1. **Placeholder dashboard** — the IO route rendered three identical dummy `StatsCard`s and stub
   `RecentCases`/`ActivityFeed` with zero backend wiring. It is now a real data dashboard.
2. **No IO-bound metrics existed** — `/cases/stats` and `/workflow/stats` exist but were never shown
   for a case officer. The workspace surfaces them with IO ACL scoping (verified live: 4 cases,
   queue 4, docs 7, evidence 7).
3. **"Recent activity" had no IO-safe source** — IO lacks `audit.view` (backend 403 on `/audit`), so
   the activity feed is derived from authorized case/document/evidence records instead of audit logs.
4. **AI page gating** — `/ai-analysis` requires `documents.verify` which IO does not hold. The AI
   card therefore never deep-links there (would bounce to `/forbidden`); it links to `/search`.
5. **Status key mismatch** — frontend case statuses are uppercase; `/cases/stats` returns camelCase
   keys (`underInvestigation`, `pendingReview`). Mapping normalised (stacked bar now renders).

## Changes
- `frontend/src/pages/dashboards/InvestigationOfficerDashboard.jsx` — full rewrite of the
  placeholder (same file path/route, same design language as the SA dashboard). New sections:
  investigation hero, global search entry, Requires Attention, 8 stat tiles, My Cases table,
  Case Status Overview, Investigation Workflow (9-status + queue), Document Investigation,
  Evidence & Chain of Custody, My Action Queue, AI Intelligence, Quick Actions,
  Recent Investigation Activity, System Health, Refresh, skeleton/per-section error/empty states.
- No other files changed (Sidebar was already correct from Section 9).
- No backend files were changed.

## API contracts consumed (all live-verified as IO)
| Endpoint | Auth | Key fields used |
|---|---|---|
| `GET /cases/stats` | IO (`cases.view`) | total, draft, open, underInvestigation, pendingReview, approved, closed, archived, onHold, rejected, highPriority, critical |
| `GET /cases?limit=8&sortBy=-updatedAt` | IO (`cases.view`) | cases[]{caseNumber,title,status,sensitivity,assignedOfficers[],investigators[],createdBy,updatedAt}, pagination.total |
| `GET /documents?limit=50&sortBy=-uploadedAt` | IO (`documents.view`) | documents[]{documentNumber,title,caseId{caseNumber},status,aiStatus,uploadedAt,createdAt}, pagination.total |
| `GET /evidence/dashboard` | IO (`evidence.view`) | summary{total, registered…released, sealed, archived, integrityIssues, integrityChecked} |
| `GET /evidence?limit=8&sortBy=-updatedAt` | IO (`evidence.view`) | evidence[]{evidenceNumber,title,caseId{caseNumber},status,integrityStatus,createdAt,updatedAt} |
| `GET /workflow/stats` | IO (`workflow.view`) | statusCounts{9}, queueTotal (IO-scoped), total |
| `GET /workflow/instances/pending?page=1&limit=6` | IO (`workflow.view`) | instances[]{definitionName,status,currentStepNumber,steps[],entity{caseNumber,caseTitle},updatedAt} |
| `GET /health` | none | database.status, firebase.initialized, uptime |
| (AI) `GET :5001/health` | none | AI status (verified offline → honest "AI Service Unavailable") |

## Behaviour matrix (verified live)
| Actor | Access | What they see |
|---|---|---|
| INVESTIGATION_OFFICER | ✅ real dashboard | 4 ACL-scoped cases, 7 docs (2 awaiting review), 7 evidence items, workflow queue 4 (total 5), honest AI offline, permission-gated Quick Actions, activity from authorized records |
| READ_ONLY_OFFICER | ✅ same route | Same surface; Quick Actions auto-shrink (no create/upload), no privileged sections |
| SUPER_ADMIN | ✅ (`INVESTIGATION_ROLES`) | Same IO workspace when on this route; separate Command Center unaffected |
| Not logged in | ❌ `/login`; unauthenticated `/cases`, `/workflow/stats` → 401 | — |
| IO → `/admin/dashboard` | ❌ `/forbidden` (frontend) **and** backend 403 | No bypass |
| IO → `/audit` | ❌ backend 403 (no `audit.view`) | Dashboard never calls it |

## Tests
- **Backend suite:** `npm test` (backend) — **492 passed / 492 total, 14 suites** (unchanged
  baseline; no backend code touched).
- **Frontend build:** `npm run build` (frontend) — compiled successfully (CI treat-warnings-as-error,
  zero eslint errors).
- **Browser smoke:** `/tmp/cdp-investigator-dashboard.mjs` (raw-CDP harness, Chrome) —
  **ALL 72 CHECKS PASSED**:
  - IO login → `/investigator/dashboard`; hero (title, INVESTIGATION OFFICER badge, user name, clock,
    system pill). Global Search entry; Requires Attention shows **real** items (4 workflow actions
    awaiting, 2 docs awaiting review, 1 case pending review).
  - My Cases renders 4 real rows with case numbers, Status/Sensitivity badges, Updated column and
    `/cases/:id` links; all stat tiles present.
  - Case Status Overview (real statuses + High Priority/Critical + ACL note); Investigation Workflow
    (9-status grid, My Action Queue); Document Investigation (review banner, DOC numbers);
    Evidence & Chain of Custody (EVD numbers, custody metrics); My Action Queue (definition names).
  - AI Intelligence honest (Unavailable), advisory-only notice, **no** `/ai-analysis` link.
  - Quick Actions permission-gated (Upload Document present; no `/admin/users`, `/security`, `/audit`).
  - Recent Investigation Activity (10 entries) with authorized-source note; System Health.
  - Sidebar Dashboard link → `/investigator/dashboard` with active styling.
  - Manual Refresh keeps the page and data; **zero console errors**.
  - Backend authority: `/cases/stats`, `/cases`, `/documents`, `/evidence/dashboard`,
    `/workflow/stats`, `/workflow/instances/pending` → 200 for IO; `/audit` and `/admin/dashboard`
    → 403 for IO; IO → `/admin/dashboard` → `/forbidden`; unauthenticated `/cases`,
    `/workflow/stats` → 401.
  - SA regression: login → `/admin/dashboard`, Command Center renders.

## Security notes
- Only-real-role data: backend ACL (`buildCaseAccessQuery`) scopes every feed to the IO; surface
  never calls `/audit` (403) and never deep-links into a page requiring permissions IO lacks.
- Quick Actions and Requires Attention items are `hasPermission`-gated.
- AI honesty preserved: offline service rendered as unavailable, advisory-only labelling; no link to
  `/ai-analysis` (needs `documents.verify`).
- No secrets in the bundle.

## Known limitations
- Recent Investigation Activity is a derived feed (authorized case/document/evidence records), not
  full audit logs — IO has no `audit.view`, by design.
- Document "awaiting review" is a snapshot of the ACL-scoped document set at load; Refresh re-queries.
- Dashboard counts are point-in-time; manual Refresh re-queries all sources.
- AI-capability cards mark capabilities "Offline" with the service down (current real state).

## Files
- Changed: `frontend/src/pages/dashboards/InvestigationOfficerDashboard.jsx`
- Companion (prior section): `frontend/src/components/common/Sidebar.jsx`, `docs/ui-super-admin-dashboard.md`
- Smoke harness: `/tmp/cdp-investigator-dashboard.mjs`