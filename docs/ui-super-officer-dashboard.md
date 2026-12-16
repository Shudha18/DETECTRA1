# Section 12 — SUPER_OFFICER Dashboard (Investigation Command)

## Overview
The Investigation Command (`/super/dashboard`) gives the SUPER_OFFICER a premium, all-glass,
production dashboard built **entirely from real, ACL-scoped backend data** — no mock statistics, no
fabricated counters/feeds. It reuses only existing APIs and routes (`/cases`, `/cases/stats`,
`/documents`, `/evidence`, `/evidence/dashboard`, `/workflow/stats`, `/workflow/instances/pending`,
`/search`, unauthenticated `/health`). Access is role-scoped by the existing
`ProtectedRoute roles={[SUPER_ADMIN, SUPER_OFFICER]}` entry (AppRoutes) and, authoritatively, by the
backend ACL + workflow engine — the frontend adds no bypass and renders only what the SUPER_OFFICER
permission set and clearance allow (`cases.view`, `workflow.view`, `documents.view`,
`evidence.*`, `EVIDENCE_TRANSFER`, …). No new permissions, roles, endpoints or backend analytics
were added for the dashboard itself.

While verifying access for this dashboard a **P1 sensitivity list-filter bypass** was found and fixed
on the backend (see "Security — P1 fixed this session"); it is part of this section's deliverable.

The old placeholder was replaced in place. **Per the Section 12 directive, the seven other
dashboards (FORENSIC, LEGAL, COURT, AUDITOR, SAFETY, WOMEN, READ_ONLY) were NOT built, and no final
RBAC audit was performed.**

## Scope
Only the SUPER_OFFICER dashboard surface was delivered (one rewritten
`SuperOfficerDashboard.jsx`). Route and sidebar needed **no** changes: `/super/dashboard` already
existed with roles SUPER_ADMIN + SUPER_OFFICER, and `getDashboardPath()` / permission-driven Sidebar
already highlighted the real path. Backend changes were limited to the sensitivity-filter hardening
described below (no new endpoints). Cases, documents, evidence, workflow and search pages were not
rebuilt — the dashboard integrates via navigation links and live API reads.

## Section 12 → dashboard mapping (spec requirements)
| Spec goal | Where satisfied |
|---|---|
| SUPER_OFFICER role surface, no duplicates, reuse existing APIs | Rebuilt `/super/dashboard`; only the existing route + permission set; no new backend module, routes or pages |
| Role specific design only, never copy other roles' privileged info | Only SUPER_OFFICER–permitted surfaces; admin/audit/user surfaces (require `audit.view`, `users.*`) are absent (backend 403); Quick Actions are `hasPermission`-gated with a command-focus note |
| Hero | "Investigation Command" + logged-in user name + `SUPER OFFICER` badge + live system-status pill (backend/db/AI from `/health`) + live date/time + Refresh |
| Global Search entry | Full-width entry → existing `/search` |
| Requires Attention | Real-data items only: super-level workflow decisions (`actionsAllowed`>0), workflow sent-back/correction, docs flagged for correction, evidence integrity issues, critical/pending-review cases; honest "No critical investigation actions require your attention." empty state |
| Executive metrics | 6 real tiles: Active Investigations, Escalated Cases (derived), Awaiting Super Action, Sensitive Investigations (within clearance), Correction Required, Awaiting Approval |
| Escalated Investigations | **Derived honestly** from real case state (sensitivity within clearance, CRITICAL/HIGH priority, PENDING_REVIEW, active awaiting-approval/sent-back/correction workflows) — explicit note that no separate escalation subsystem exists |
| My Action Queue | Real actionable instances from `GET /workflow/instances/pending` filtered to non-empty `actionsAllowed`, with workflow definition, case ref, sensitivity, status, current step, **Take Action** (existing `WorkflowActions` modal enumerating only authorized actions) and Open Case links |
| Workflow Command Overview | 9-status distribution from `GET /workflow/stats` (`statusCounts`) with **Awaiting My Action** highlight + stacked distribution bar |
| Sensitive Investigations | CONFIDENTIAL + SENSITIVE only (SUPER_OFFICER clearance = level 2); HIGHLY_CLASSIFIED **never** shown with an explicit clearance note |
| Investigation Performance | Real authorized case stats + real investigator workload (derived from assigned officers — no manufactured analytics) |
| Document Review & Verification | Real PENDING_REVIEW / CORRECTION_REQUIRED / AI_PROCESSED docs (ACL-scoped) + "X of Y authorized document(s) pending review" note |
| Evidence & Chain of Custody | `GET /evidence/dashboard` summary (total, in custody, examining, sealed, released, returned, integrity checked, integrity issues) + recent evidence with status/integrity badges + integrity-alert banner |
| Integrity & Risk Indicators | Evidence integrity, document correction load, workflow backlog — honest note: **no risk scores manufactured** |
| Investigation Intelligence | Live `/health` probe — AI offline renders honest "AI Service Unavailable"; advisory-only notice; links to `/search` and `/ai-analysis` (SUPER_OFFICER holds `documents.verify` so the deep link is legitimate) |
| Quick Actions | 6 permission-gated links (Open Cases, Review Workflow, Review Documents, Review Evidence, Intelligence Search, AI Analysis); **no Create Case** — SUPER_OFFICER lacks `cases.create` (verified backend 403); no `/admin/users`, `/security`, `/audit` |
| Recent Investigation Activity | Derived **only** from authorized case/document/evidence/workflow records (no `audit.view` → `/audit` never called); timestamped, linked, honest "no global audit data is exposed" note |
| System Health | Backend API / Database / AI / Authentication from `/health` |
| Security / no bypass | Backend ACL + step-assignment authoritative (re-verified live: unauthorized `/audit`, `/users`, `/security/config` → 403; HIGHLY_CLASSIFIED queries → 0; `POST /cases` → 403); `ProtectedRoute` role gate; no fake data, no secret leakage |
| Loading / Error / Empty | Skeleton cards on first load (hero visible), per-section "unavailable + Retry", honest empty states, non-destructive Refresh |
| Responsive & a11y | Grid→stack layouts, scrollable tables, semantic `<section aria-label>`s, 390px mobile verified (no horizontal overflow) |
| Tests & docs | Backend 501/501 (includes +5 new P1 regression tests); frontend build; CDP smoke (SO + IO negative + SA/IO/SO regression + mobile + security negatives); this document |

## Security — P1 fixed this session
While probing SUPER_OFFICER access, a **list-filter clearance bypass** was identified and fixed on the
backend (not present in the Section 10/11 report's bug table):

- **Vulnerability**: `filters.sensitivity` from the request overwrote the ACL's
  `sensitivity: { $in: clearedLevels(user) }` clause in the case, document and evidence **list**
  endpoints. A user whose clearance excludes HIGHLY_CLASSIFIED could send
  `?sensitivity=HIGHLY_CLASSIFIED` and receive HIGHLY_CLASSIFIED **metadata** (case number, title);
  body/document content stayed protected by separate checks.
- **Fix**: shared `clampSensitivityFilter(user, requested)` in `backend/src/utils/caseAccess.js`
  (plus a local copy in `case.service.js`). Out-of-clearance requests are clamped to an impossible
  set (`{ $in: [] }`) → deny-empty. Applied in `case.service.js:248`,
  `document.service.js:307`, `evidence.service.js:524`.
- **+5 regression tests** (`case.management`, `document.management`, `evidence.management`) →
  suite now **501/501, 14 suites**.
- **Live proof**: `/tmp/leak-proof.mjs` — after restart, SENIOR/SUPER/AUDITOR with
  `?sensitivity=HIGHLY_CLASSIFIED` return `total: 0` on `/cases`, `/documents`, `/evidence`;
  SUPER_ADMIN regression intact (1 HIGHLY case, 1 HIGHLY doc; 0 HIGHLY evidence exists in seed).

## Root causes addressed
1. **Placeholder dashboard** — `SuperOfficerDashboard.jsx` was a stub with zero backend wiring; it is
   now a real data dashboard.
2. **Sensitivity list-filter bypass (P1)** — a query-string sensitivity filter could leak
   HIGHLY_CLASSIFIED metadata to lower-clearance roles on list endpoints; fixed + tested (501/501).
3. **No super-command workflow surface existed** — `/workflow/instances/pending` is
   action-role-scoped (SUPER_OFFICER command chain may act on SUPER_OFFICER, SENIOR_OFFICER and
   INVESTIGATION_OFFICER steps); My Action Queue + take-action modal enumerate only backend-authorized
   actions.
4. **Case sensitivity display was unprotected in a new surface** — SUPER_OFFICER clearance is level 2
   (NORMAL + CONFIDENTIAL + SENSITIVE), so HIGHLY_CLASSIFIED must never appear; the Sensitive card
   only ever lists within-clearance items with an explicit note.
5. **AI service is offline (port 5001)** — the Intelligence section reports the honest state and
   never fabricates analysis results.

## Changes
- `frontend/src/pages/dashboards/SuperOfficerDashboard.jsx` — full rewrite of the placeholder (same
  file path/route, same design language as the SA/IO/SO dashboards). Sections as mapped above;
  reuses `Layout`, `StatusBadge`, `SensitivityBadge`, `WorkflowActions`, `Reveal`, `useAuth`,
  `hasPermission`, existing services, and the established local GlassCard/SectionError/EmptyState
  pattern (file-scoped, mirroring the Senior dashboard convention).
- `backend/src/utils/caseAccess.js` — added + exported `clampSensitivityFilter`.
- `backend/src/services/case.service.js`, `document.service.js`, `evidence.service.js` — applied the
  clamp at the list-filter sites (confirmed fix for the P1).
- `backend/__tests__/{case,document,evidence}.management.test.js` — +5 tests (501 total).
- No routing/Sidebar changes (already correct). No secret/credential material in the UI.

## API contracts consumed (all live-verified as SUPER_OFFICER)
| Endpoint | Auth | Key fields used |
|---|---|---|
| `GET /cases/stats` | SO (`cases.view`) | total, draft, open, underInvestigation, pendingReview, approved, closed, archived, onHold, rejected, highPriority, critical |
| `GET /cases?limit=12&sortBy=-updatedAt` | SO (`cases.view`) | cases[]{caseNumber,title,status,sensitivity,assignedOfficers[],investigators[],priority,updatedAt}, pagination.total |
| `GET /documents?limit=30&sortBy=-uploadedAt` | SO (`documents.view`) | documents[]{documentNumber,title,caseId{caseNumber,_id},documentType,status,aiStatus,uploadedAt}, pagination.total |
| `GET /evidence/dashboard` | SO (`evidence.view`) | summary{total, inCustody, underExamination, sealed, released, returned, archived, integrityChecked, integrityIssues} |
| `GET /evidence?limit=8&sortBy=-updatedAt` | SO (`evidence.view`) | evidence[]{evidenceNumber,title,caseId{caseNumber},status,integrityStatus} |
| `GET /workflow/stats` | SO (`workflow.view`) | statusCounts{9}, total, queueTotal (SO-scoped) |
| `GET /workflow/instances/pending?page=1&limit=50` | SO (`workflow.view`) | instances[]{_id, definitionName, status, currentStepNumber, actionsAllowed[], entity{caseId,caseNumber,caseTitle,caseStatus,caseSensitivity}, updatedAt} |
| `GET /health` | none | status, database.status, firebase.initialized, uptime |
| (AI) `GET :5001/health` | none | AI status (verified offline → honest "AI Service Unavailable") |

## Live-verified numbers (seed data, super.officer@detectra.com)
- Cases: **20 total** (10 open, 2 under investigation, 2 pending review, 1 draft, 1 approved,
  1 closed, 1 archived, 1 on hold, 1 rejected; 5 high priority, 2 critical).
- Documents: **24**; Evidence: summary **total 21** (in custody 6, under examination 5, sealed 5,
  released 2, returned 2, archived 1; integrityIssues 0, integrityChecked 5).
- Workflow: **22 total / 18 queue (SO-scoped) / 11 actionable-by-role**; statuses WAITING_APPROVAL 12,
  CANCELLED 3, APPROVED 2, NOT_STARTED 1, IN_PROGRESS 1, SENT_BACK 1, CORRECTION_REQUIRED 1, REJECTED 1.
- Sensitive Investigations card: CONFIDENTIAL + SENSITIVE only; HIGHLY_CLASSIFIED total 0 across
  cases/docs/evidence (clamp active). There is exactly 1 HIGHLY case + 1 HIGHLY doc in the seed
  (visible only to SUPER_ADMIN, clearance 3).

## Behaviour matrix (verified live)
| Actor | Access | What they see |
|---|---|---|
| SUPER_OFFICER | ✅ real dashboard | 20 ACL-scoped cases, 11 actionable workflow instances (Take Action modal lists only authorized actions), 24 docs, 21 evidence items, honest AI offline, permission-gated Quick Actions (no Create Case), activity from authorized records |
| SUPER_ADMIN | ✅ (`/super/dashboard` includes SA) | Same SO surface when on this route; separate Command Center unaffected |
| INVESTIGATION_OFFICER | ❌ `/super/dashboard` → `/forbidden` | No bypass |
| SENIOR_OFFICER | ❌ `/super/dashboard` (not in route roles) | Route gate blocks |
| SO → `/audit`, `/users`, `/users/stats`, `/audit/stats`, `/audit/integrity` | ❌ backend 403 | Dashboard never calls them |
| SO → `POST /cases` | ❌ backend 403 (no `cases.create`) | No Create Case surfaced |
| SO → `?sensitivity=HIGHLY_CLASSIFIED` (cases/docs/evidence) | ❌ total 0 (clamp) | No HIGHLY metadata leak |

## Tests
- **Backend suite:** `npm test` (backend) — **501 passed / 501 total, 14 suites** (includes the +5
  new clamp regression tests for this section's P1 fix).
- **Frontend build:** `npm run build` (frontend, CI treat-warnings-as-error) — compiled successfully
  (two unused-vars removed to satisfy the linter).
- **API authz probe:** `/tmp/so-authz-probe.mjs` — all checks pass: 11 positive 200s, 5 negative 403s
  (users/users-stats/audit/audit-stats/audit-integrity), HIGHLY filters 0 for SO+SENIOR+IO, SA
  regression intact, `POST /cases` → 403 (no create).
- **Browser smoke:** `/tmp/cdp-super-dashboard.mjs` (raw-CDP harness, Chrome) — **ALL 70 CHECKS
  PASSED**:
  - SO login → `/super/dashboard`; hero (title "Investigation Command", SUPER OFFICER badge, user
    name, date, Refresh). Search entry present.
  - Requires Attention shows **real** items (11 super-level workflow decisions, 2 sent-back/
    correction, etc.); Escalated Investigations renders with honest derivation note.
  - My Action Queue renders **8 actionable rows** with workflow statuses, sensitivity badges and
    **Take Action**; modal opens and lists only authorized actions (no submission — no seed mutation).
  - Workflow Command Overview (statuses + Awaiting My Action); Case Oversight (CASE numbers +
    `/cases/:id` links); Investigation Performance; Sensitive Investigations **CONFIDENTIAL/SENSITIVE
    only, no HIGHLY_CLASSIFIED**, clearance note; Document Review & Verification links to live routes;
    Evidence & Chain of Custody (EVD numbers, custody metrics); Integrity & Risk Indicators (honest
    "no risk scores manufactured"); Investigation Intelligence honest ("AI Service Unavailable"),
    advisory notice, `/search` link; Quick Actions (no admin/security/audit links, **no Create
    Case**, command-focus note); Recent Investigation Activity (10 entries) + no-global-audit note;
    System Health.
  - **Security**: no "Highly Classified" text anywhere; no secrets in DOM; `/audit` → 403,
    `/users` → 403, `/security/config` → 403 as SO; IO → `/super/dashboard` → `/forbidden`.
  - **Mobile 390px**: innerWidth 390, **no horizontal overflow** (scrollWidth 390).
  - **Zero console errors** during SO dashboard load.
- **Regression smoke:** `/tmp/cdp-dash-regression.mjs` — **13/13 PASSED**: SA → `/admin/dashboard`,
  IO → `/investigator/dashboard`, SO → `/senior/dashboard` all render with no console errors; SA can
  open `/super/dashboard` (route allows SUPER_ADMIN) and it renders cleanly.

## Security notes
- Only-real-role data: backend ACL + action-role workflow guards scope every feed to the SUPER_OFFICER;
  the surface never calls `/audit`/`/users` (403) and never deep-links into pages requiring
  permissions SUPER_OFFICER lacks.
- Clearance enforced both backend (ACL + newly-clamped sensitivity filter) and in display:
  HIGHLY_CLASSIFIED rows never render; the Sensitive card carries an explicit clearance note.
- Quick Actions are `hasPermission`-gated (no Create Case — backend 403 on `POST /cases`).
- Workflow authority: Take Action modal only offers backend-authorized actions; actions on another
  role's step return 403 before any mutation.
- AI honesty preserved: offline service rendered as unavailable; advisory-only labelling.
- No secrets in the bundle or DOM.

## Known limitations
- Recent Investigation Activity is a derived feed (authorized case/document/evidence/workflow records),
  not full audit logs — SUPER_OFFICER has no `audit.view`, by design.
- "Escalated Investigations" is a derived view from real case/workflow state with an explicit note;
  DETECTRA has no separate escalation subsystem/API.
- Dashboard counts are point-in-time; manual Refresh re-queries all sources.
- AI-capability cards mark capabilities offline while the service is down (current real state).

## Files
- Changed (frontend): `frontend/src/pages/dashboards/SuperOfficerDashboard.jsx`
- Changed (backend, P1): `backend/src/utils/caseAccess.js`,
  `backend/src/services/{case,document,evidence}.service.js`
- Changed (tests): `backend/__tests__/{case,document,evidence}.management.test.js`
- Reused (unchanged): `frontend/src/components/common/Layout.jsx`,
  `frontend/src/components/common/StatusBadge.jsx`,
  `frontend/src/components/workflow/WorkflowActions.jsx`,
  `frontend/src/utils/{constants,workflowOptions,helpers}.js`,
  `frontend/src/services/{case,workflow,document,evidence}.service.js`
- Unchanged (already correct): `frontend/src/routes/AppRoutes.jsx` (`/super/dashboard`),
  `frontend/src/components/common/Sidebar.jsx`
- Harnesses: `/tmp/so-authz-probe.mjs`, `/tmp/leak-proof.mjs`, `/tmp/cdp-super-dashboard.mjs`,
  `/tmp/cdp-dash-regression.mjs`