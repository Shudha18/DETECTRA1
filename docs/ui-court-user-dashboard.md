# Section 15 — COURT_USER Dashboard (Court Review)

## Overview
The Court Review (`/court/dashboard`) replaces the COURT_USER placeholder with a real,
production-quality dashboard fed **entirely from real, ACL-scoped backend data** — no mock
statistics, no fabricated counters/feeds. It reuses only existing APIs and routes: `/cases`,
`/cases/stats`, `/cases/:id`, `/cases/:id/timeline`, `/documents`, `/documents/:id`,
`/documents/:id/preview`, `/documents/:id/download`, `/workflow/stats`,
`/workflow/instances`, `/workflow/instances/pending`, `/ai/search` (POST), unauthenticated
`/health` (backend :5005 and AI :5001). Nothing was added to the backend for this section
— the backend remains authoritative.

The dashboard is intentionally **read-only**: the COURT_USER role is not granted workflow
action permissions (approve / reject / send-back), evidence access, audit access, or AI
document-verify analytics. The frontend never calls any endpoint the role cannot reach;
denied modules render honest access-denied notes instead of attempting API calls that would
trigger a 403/redirect.

## Scope
Only the COURT_USER dashboard surface was delivered (one rewritten
`CourtUserDashboard.jsx`). No routing or Sidebar changes were needed: `/court/dashboard`
already existed with `roles={[SUPER_ADMIN, COURT_USER]}` (AppRoutes) and
`getDashboardPath()` already resolved COURT_USER → `/court/dashboard`. Cases, documents,
workflow and search pages were not rebuilt.

## Backend fixes (Section 15)
During live inspection two backend ACL gaps were discovered and fixed at their smallest
root cause before building the dashboard:

1. **`getCaseStats` status clobber (case.service.js)** — The helper that builds per-status
   counts clobbered the COURT_USER court-ready status restriction (`$in:
   [APPROVED, CLOSED, ARCHIVED]`), causing per-status counters (draft, open, etc.) to leak
   **global** case counts. Fixed by intersecting the requested status value with the
   court-ready allowed list before calling `countDocuments`.

2. **`getAll` status filter clobber (case.service.js)** — Passing `?status=DRAFT` or
   `?status=OPEN` overwrote the court-ready status restriction, allowing a court-role caller
   to retrieve draft/open cases that should never enter this scope. Fixed by rejecting
   status filters that contradict the court-ready set with `{ $in: [] }` (empty match).

3. **Search evidence chunk leak (search.service.js)** — `/ai/search` scoped results only
   by case access, not by module permission. COURT_USER (and LEGAL_OFFICER, lacking
   `evidence.view`) could retrieve evidence chunk titles/snippets through the search
   endpoint — a module-level RBAC bypass. Fixed by appending a `$nin: ['EVIDENCE']` filter
   on `sourceType` when `evidence.view` is not granted, and similarly for `documents.view`.

All three fixes were confirmed against a fresh backend restart and passed the full 501/501
backend test suite (no regressions).

## Clearance & permission basis (backend constants.js)
- **COURT_USER clearance = 0** → **NORMAL** records only. CONFIDENTIAL, SENSITIVE, and
  HIGHLY_CLASSIFIED cases, documents and evidence can never appear.
- **Permissions** (constants.js, lines 260–265): `cases.view`, `documents.view`,
  `documents.download`, `workflow.view`. This is the smallest active role in the system.
- **Not granted (live-verified 403)**: `evidence.view`, `audit.view`, `documents.verify`,
  `documents.approve/reject/integrity`, `workflow.approve/reject/send_back`,
  `cases.create/update/assign/close/archive/reopen`, `documents.upload/update/archive/sensitivity`,
  `evidence.*`, `users.*`, `admin.*`, `security.*`.
- **Case scope** (`caseAccess.buildCaseAccessQuery` + `canViewCase`): COURT_USER is
  restricted to cases whose status is in **APPROVED / CLOSED / ARCHIVED** — court-ready
  records only. Seed: **CASE-2026-000006** (CLOSED, NORMAL, MEDIUM priority, Vehicle Theft).
- **Document scope**: same case-access filter; only NORMAL documents on court-ready cases.
  Seed: **DOC-2026-000021** (INVESTIGATION_REPORT, VERIFIED, integrity INTACT, version 2).
- **Evidence scope**: `evidence.view` not granted → explicit 403 on all evidence endpoints.
  Evidence is handled by forensic custodians; this dashboard renders no evidence content,
  counts or links.
- **Audit scope**: `audit.view` not granted → 403. Recent activity is derived from
  case detail `recentActivity` (CASE_VIEWED events), document and workflow records — never
  `/audit`.
- **Workflow role** (`workflow.service._rolesUserCanAct`): returns `[COURT_USER]`, but
  `performAction` checks `ACTION_PERMISSIONS` (line 781), which requires
  `workflow.approve` / `workflow.reject` / `workflow.send_back` — none of which are
  granted. All workflow mutations return 403. The dashboard renders workflow queues and
  statistics as **read-only** with explicit notes.

## Section 15 → dashboard mapping
| Spec goal | Where satisfied |
|---|---|
| Real COURT_USER surface, reuse existing APIs, no duplicates | Rebuilt `/court/dashboard`; only existing routes + permission set; no new backend module/endpoints/analytics |
| Hero | "Court Review" + subtitle "Secure Case Records & Legal Review" + `COURT USER` badge + logged-in user + live status pills (normalized `/health`) + Clearance NORMAL pill + date/time + Refresh (non-destructive) |
| Requires Attention | Real items only: pending court-scoped workflows, docs awaiting review, integrity flags, high-priority cases; honest empty state with explanation of read-only role semantics |
| Court Case Queue | Interactive list of authorized cases (click to load Record & Timeline walkthrough) — real: CASE-2026-000006 (CLOSED, NORMAL); high-priority callout when applicable |
| Court Review Workflow | 9-status distribution from `/workflow/stats` + stacked bar + counts + read-only note explaining view-only semantics; instances from `/workflow/instances` + `/workflow/instances/pending` |
| Court Document Review | Authorized documents table (document number, type, status, integrity, sensitivity, case, updated) — real: DOC-2026-000021 (INVESTIGATION_REPORT, VERIFIED, INTACT, v2); download capability noted |
| Court Case Record & Timeline | Case detail walkthrough for the selected queue case: number, title, description, type, priority, incident/reporting/created/closed dates, tags, notes, closing summary, and full case timeline from `/cases/:id/timeline` — real: 2 CASE_CREATED timeline events + 2 case notes |
| Document & Record Integrity | Document integrity badges (INTACT/MISMATCH/NEVER_CHECKED), verification status, verifiedBy — real: DOC-2026-000021 INTACT; honest note that direct re-verification (documents.integrity) is a forensic capability this role does not hold |
| Evidence Reference | Honest access-denied panel: "Evidence access is not granted to the COURT_USER role" + 403 enforcement note — no evidence content, counts or links rendered |
| Search & AI Assistant | Inline search using `/ai/search` (authorization-first; evidence chunks suppressed by RBAC fix); AI service health (offline); honest scope note on documents.verify (analytics not granted); no dead link to `/ai-analysis` |
| Sensitivity & Data Isolation (critical) | NORMAL-only clearance panel with Cleared/Blocked badges for each level; case-status scope (APPROVED/CLOSED/ARCHIVED only); case/document counts; backend-authority note |
| Backend Authorization Scope | Permission granted/denied chips with 403 enforcement proof; note: "Denied modules return 403 at the API — verified by direct probes, never bypassed by the UI" |
| Recent Court Activity | Derived from authorized case recentActivity + document + workflow records — never `/audit` |
| Quick Actions | 4 permission-gated links: Court Case Queue, Court Documents, Court Workflow (view-only), Search Records; evidence and AI analytics intentionally absent with explanation |
| Security / no bypass | Backend ACL + clearance + workflow engine authoritative (live-verified: `/evidence` → 403, `/audit` → 403, `/documents/:id/verify-integrity` → 403, `POST /workflow/instances/:id/action` → 403, IDOR case5 → 403, status filter isolation DRAFT/OPEN → 0 rows); no fake data, no secrets |
| Loading / Error / Empty | Skeleton cards on first load, per-section "unavailable + Retry", honest empty states |
| Responsive & a11y | Grid→stack layouts, scrollable tables, 390px verified (no horizontal overflow); aria-labels, semantic headers, aria-hidden decorative icons |

## Files created/modified
| File | Change |
|---|---|
| `frontend/src/pages/dashboards/CourtUserDashboard.jsx` | **Rewritten** from placeholder (~750 lines) |
| `backend/src/services/case.service.js` | **Fixed**: `buildAccessQuery` status clobber for COURT_USER; `getCaseStats` per-status intersection; `getAll` status-filter isolation |
| `backend/src/services/search.service.js` | **Fixed**: `_buildSearchFilter` evidence/document source-type permission gate |
| `docs/ui-court-user-dashboard.md` | This file |
| `docs/report-section-15-court-user-dashboard.md` | Verification report |

## Verification summary (see report for full details)
| Check | Result |
|---|---|
| Backend test suite | 501/501, 14 suites — no regression from Section 15 backend fixes |
| Frontend production build | Passes (CI treat-warnings-as-error) |
| API authz/IDOR probe | 29/29 — authorized 200, forbidden 403 (evidence/audit/workflow actions/verify-integrity), IDOR case5 403, sensitivity 0 rows, status-filter isolation, cross-role (LO/IO), search RBAC fix verified, `/cases/stats` scoped |
| Browser smoke (CDP) | 75/75 — Court Review hero + all sections, live data, no-leak scan, integrity/permission states, search RBAC, /evidence guarded, SA/IO/SO/FO/LO regression, mobile 390px |
| Backend fixes verified | Stats scope: total=1, closed=1, open=0; status-filter isolation: DRAFT/OPEN → 0; search: no EVIDENCE sourceType results for court |
| Zero console/JS errors | Confirmed on Court Review |
