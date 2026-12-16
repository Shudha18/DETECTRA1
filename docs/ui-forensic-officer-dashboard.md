# Section 13 — FORENSIC_OFFICER Dashboard (Forensic Evidence Command)

## Overview
The Forensic Evidence Command (`/forensic/dashboard`) replaces the FORENSIC_OFFICER placeholder with a
real, production dashboard fed **entirely from real, ACL-scoped backend data** — no mock statistics, no
fabricated counters/feeds. It reuses only existing APIs and routes: `/cases`, `/documents`,
`/evidence`, `/evidence/dashboard`, `/evidence/:id/custody`, `/workflow/stats`,
`/workflow/instances/pending`, `/search`, unauthenticated `/health` (backend :5005 and AI :5001).
Nothing was added to the backend for this section — **the backend remains authoritative** for
permissions, case scope, evidence ACL and workflow action assignment; the frontend renders only what
the FORENSIC_OFFICER permission set and clearance allow and adds **no** bypass.

As before, the seven other untouched dashboards were **not** built and **no final RBAC audit** was
performed (per the Section 12/13 directive).

## Scope
Only the FORENSIC_OFFICER dashboard surface was delivered (one rewritten
`ForensicOfficerDashboard.jsx`). No routing/Sidebar changes were needed: `/forensic/dashboard`
already existed with `roles={[SUPER_ADMIN, INVESTIGATION_OFFICER, FORENSIC_OFFICER]}` (AppRoutes) and
`getDashboardPath()` already resolved FORENSIC_OFFICER → `/forensic/dashboard`. Cases, documents,
evidence and workflow pages were not rebuilt.

## Clearance & permission basis (backend-objective, constants.js)
- **FORENSIC_OFFICER clearance = 0** → **NORMAL records only**. CONFIDENTIAL, SENSITIVE and
  HIGHLY_CLASSIFIED evidence/documents/cases can **never** render.
- **Permissions** (constants.js): `cases.view`, `documents.view/upload/verify/download/integrity`,
  `workflow.view/create/submit/forward`, and evidence `view/create/update/download/transfer/accept/
  release/examine/verify_integrity/verify_chain`.
- **Not granted**: `evidence.seal`, `evidence.unseal`, `evidence.archive`, `documents.approve/reject/
  sensitivity`, `cases.create/update`, `audit.view` (+ all `admin.*`/`users.*`). Verified live → 403.
- **Case scope** (`caseAccess.buildCaseAccessQuery`): FO is only an **assigned team member** on
  NORMAL cases; scope comes from `assignedOfficers`/`investigators`/`assignedTeam`/`createdBy`/
  `seniorOfficer`/`superOfficer`. Seed: FO is assigned to **CASE-2026-000001** only.
- **Workflow action role** (`workflow.service._rolesUserCanAct`): FO may act only on
  **FORENSIC_OFFICER** steps (definition `FORENSIC_REVIEW`), and only the engine-authorized actions
  (here: `FORWARD`). Everything else returns 403 before any mutation.

## Section 13 → dashboard mapping
| Spec goal | Where satisfied |
|---|---|
| Real FORENSIC_OFFICER surface, reuse existing APIs, no duplicates | Rebuilt `/forensic/dashboard`; only existing route + permission set; no new backend module/endpoints/analytics |
| Hero | "Forensic Evidence Command" + `FORENSIC OFFICER` badge + logged-in user + live status pill (normalized from `/health`) + date/time + Refresh (non-destructive) |
| Global Search entry | Full-width entry → existing `/search` (permission-gated `cases.view`) |
| Requires Attention | Real items only: integrity issues, active examinations, actionable workflow instances, docs pending review/correction; honest empty state |
| Forensic metrics | 6 real tiles: Assigned Evidence, Awaiting Examination, Under Examination, Sealed Evidence, Integrity Issues, Reports Requiring Action — from `/evidence/dashboard` summary with honest fallback to the authorized evidence list |
| Forensic Examination Queue | Authorized evidence table (evidence number, case, type, status, integrity, updated) + permission-gated Start/Complete examination modals (`evidence.examine`, custodian check) |
| Active Examinations | UNDER_EXAMINATION items with purpose + Complete action (only when current custodian is the user) |
| Evidence Integrity | Verified Intact / Not Yet Checked / Integrity Issues from `/evidence/dashboard`; explicit note: **backend-authoritative SHA-256 comparison, no frontend hashing** |
| Chain of Custody Monitor | Recent custody events (event type, actor, from→to, timestamp) with truncated **SHA-256 chain hash**; note explains `previousEventHash` tamper-evident linkage |
| Forensic Workflow | FORENSIC_REVIEW instances with non-empty `actionsAllowed` ("Awaiting Your Action" + FORWARD), 9-status distribution (`/workflow/stats`) + stacked bar; scoped to authorized evidence/cases |
| Case Context | Authorized cases (scope-limit) with status + sensitivity badges |
| Forensic Documents | EVIDENCE_REPORT / FORENSIC_REPORT / INVESTIGATION_REPORT docs only (ACL-scoped), with status + Open Case links |
| Sensitive Evidence | Honest clearance gate: NORMAL-only, explicit note — CONFIDENTIAL/SENSITIVE/HIGHLY_CLASSIFIED never displayed without clearance |
| Investigation Intelligence | Live `/health` probe → honest **"AI Service Unavailable"** (independent advisory, never replaces forensic examination); links to `/search` + `/ai-analysis` (FO holds `documents.verify` so the deep link is legitimate) |
| Recent Forensic Activity | Derived **only** from authorized evidence/documents/workflow records — never `/audit`; note: "no global audit data is exposed" |
| Quick Actions | 6 permission-gated links (Open Evidence, Case Overview, Review Documents, Review Workflow, Intelligence Search, AI Analysis); **no admin/security/audit**; note: FO has no user/permission/security-config control |
| System Health | Backend API / Database / AI / Authentication — normalized from `/health` |
| Security / no bypass | Backend ACL + clearance + workflow engine authoritative (re-verified live: `/audit`, `/users`, `/security/config` → 403; `evidence.seal/unseal/archive` → 403; cross-case evidence/custody → 403; SENSITIVE/CONFIDENTIAL/HIGHLY_CLASSIFIED sensitivities = 0 rows); `ProtectedRoute` role gate; no fake data, no secrets |
| Loading / Error / Empty | Skeleton cards on first load, per-section "unavailable + Retry", honest empty states, in-card error surfacing for the dashboard-summary and workflow-queue loads |
| Responsive & a11y | Grid→stack layouts, scrollable tables, 390px verified (no horizontal overflow) |
| Tests & docs | Backend 501/501 unchanged; frontend build; API authz probe 23/23; browser smoke 51/51; regression 13/13; this document |

## Root causes addressed
1. **Placeholder dashboard** — `ForensicOfficerDashboard.jsx` was a stub; it is now a real data
   dashboard.
2. **Wrong frontend conventions on first write** — corrected to match the codebase: `useAuth` from
   `hooks/useAuth`, `hasPermission('permission')` from `useAuth` (not a local `utils/permissions`
   module), `describeApiError` from `utils/requestErrors`, local `Reveal` import, and existing
   service method names.
3. **Health payload was rendered raw** — `/health` exposes nested objects
   (`database: {status:_}`), which crashed React ("Objects are not valid as a React child"); health
   is now normalized into `ONLINE/OFFLINE/DEGRADED/UNKNOWN` exactly like the Superior dashboard.
4. **Wrong service method names** (`caseService.getCases`,
   `documentService.getDocuments`) silently failed in loaders (caught errors) → case/document cards
   showed error states instead of data; corrected to `caseService.getAll` /
   `documentService.getAll`; now verified rendering real rows in the browser.
5. **Unused/uncertain states** — removed dead state/derived values; wired `evidence-dashboard` and
   workflow-queue error states into the UI so failures are honest and visible.
6. **AI is offline (:5001)** — Intelligence section honestly reports "AI Service Unavailable".

## API contracts consumed (all live-verified as FORENSIC_OFFICER)
| Endpoint | Auth | Key fields used |
|---|---|---|
| `GET /cases?limit=50&sortBy=-updatedAt` | FO (`cases.view`) | cases[]{caseNumber,title,status,sensitivity,assignedOfficers[],priority,updatedAt}, pagination.total |
| `GET /documents?limit=50&sortBy=-uploadedAt` | FO (`documents.view`) | documents[]{documentNumber,title,caseId{caseNumber,_id},documentType,status,uploadedAt} |
| `GET /evidence/dashboard` | FO (`evidence.view`) | summary{total,inCustody,underExamination,sealed,integrityChecked,integrityIssues} |
| `GET /evidence?limit=50&sortBy=-updatedAt` | FO (`evidence.view`) | evidence[]{evidenceNumber,title,caseId{caseNumber},caseNumber,evidenceType,status,integrityStatus,examination,currentCustodian,access{canExamine},updatedAt} |
| `GET /evidence/:id/custody?limit=20` | FO (`evidence.view`) | events[]{eventType,performedBy{name},fromCustodian{name},toCustodian{name},timestamp,eventHash,previousEventHash} |
| `POST /evidence/:id/examination/start` (`examine`) | FO | purpose, notes (modal, not auto-submitted) |
| `POST /evidence/:id/examination/complete` (`examine`) | FO | notes, resultReference |
| `GET /workflow/stats` | FO (`workflow.view`) | statusCounts{9}, total (FO-scoped) |
| `GET /workflow/instances/pending?limit=50` | FO (`workflow.view`) | instances[]{_id,definitionName,status,currentStepNumber,actionsAllowed[],entity{caseNumber,entityTitle}} |
| `GET /health` (:5005, unauth) | none | backend, database.status, firebase.initialized, uptime |
| `GET /health` (:5001, unauth) | none | AI state (verified offline → honest "AI Service Unavailable") |

## Live-verified numbers (seed, forensic.officer@detectra.com)
- Cases: **1** in scope — **CASE-2026-000001** (NORMAL). SENSITIVE/CONFIDENTIAL/HIGHLY_CLASSIFIED
  rows: **0**.
- Evidence: **3** — **EVD-2026-000023** (IN_CUSTODY, INTACT), **EVD-2026-000024**
  (UNDER_EXAMINATION), **EVD-2026-000026** (RELEASED). Sensitivity: NORMAL only.
- Documents: **4** authorized (2 EVIDENCE_REPORT: ARCHIVED + CORRECTION_REQUIRED; COMPLAINT:
  PENDING_REVIEW; FIR: VERIFIED).
- Custody: **4 hash-linked events** on EVD-2026-000026; chain `previousEventHash` linkage verified
  consistent (SHA-256).
- Workflow: **1 actionable** FORENSIC_REVIEW instance on EVD-2026-000023 (step 2, `actionsAllowed:
  [FORWARD]`).

## Behaviour matrix (verified live)
| Actor / call | Result |
|---|---|
| FORENSIC_OFFICER → `/forensic/dashboard` | ✅ real dashboard (hero, metrics, queue, integrity, custody, workflow, docs, activity) |
| FO → `/cases`, `/evidence`, `/evidence/dashboard`, `/evidence/:id`, `/evidence/:id/custody`, `/documents`, `/workflow/stats`, `/workflow/instances/pending`, `/search/controls` | ✅ 200 |
| FO → `GET /audit`, `/users`, `/security/config` | ❌ 403 |
| FO → `POST /cases` | ❌ 403 (no `cases.create`) |
| FO → `evidence/:id/seal`, `/unseal`, `/archive` | ❌ 403 (no seal/unseal/archive) |
| FO → `POST /evidence` (register) | ✅ permission gate passes (EVIDENCE_CREATE exists); invalid/missing-file body → 400 validation (not 403) |
| FO → `evidence/:id` + custody of an **other-case** item (EVD-2026-000043) | ❌ 403 (IDOR blocked) |
| FO list queries | 🟢 no SENSITIVE / CONFIDENTIAL / HIGHLY_CLASSIFIED rows (clearance 0) |
| `?sensitivity=HIGHLY_CLASSIFIED` as FO (cases/docs/evidence) | ❌ 0 rows (clamp from Section 12 remains live) |
| AI :5001 | ⚫ offline → honest "AI Service Unavailable" in UI |

## Tests
- **Backend suite:** `npm test` (backend) — **501 passed / 501 total, 14 suites** (no backend change;
  Section 12's +5 clamp tests still green).
- **Frontend build:** `CI=true npm run build` (treat-warnings-as-error) — compiled successfully after
  convention fixes.
- **API authz probe:** `/tmp/fo-authz-probe.mjs` — **23/23 PASSED**: positive authorized reads
  (200s), forbidden surfaces (audit/users/security-config → 403), forbidden mutations (POST /cases,
  seal/unseal/archive → 403), IDOR cross-case evidence + custody → 403, clearance/sensitivity clamp,
  no SENSITIVE/CONFIDENTIAL/HIGHLY_CLASSIFIED rows, custody-chain `previousEventHash` linkage
  consistent.
- **Browser smoke:** `/tmp/cdp-fo-dashboard.mjs` (raw-CDP, Chrome) — **51/51 PASSED**:
  - FO login → `/forensic/dashboard`; hero + FORENSIC OFFICER badge; Requires Attention; all 6 metric
    tiles; Forensic Examination Queue with EVD numbers; Active Examinations; Evidence Integrity;
    Chain of Custody Monitor with chain hashes; Forensic Workflow with **FORWARD actionable** (1);
    Case Context listing **CASE-2026-000001**; Forensic Documents listing Evidence Report docs
    (no empty state); Case Context listing a case (no empty state); Sensitive Evidence honest note;
    Investigation Intelligence honest **"AI Service Unavailable"**; Recent Forensic Activity; Quick
    Actions; System Health.
  - **Security**: underscore forms of HIGHLY_CLASSIFIED/CONFIDENTIAL/SENSITIVE appear only in the
    clearance note (≤1 each); no sensitivity **badges** ("Highly Classified"/"Confidential"/>
    "Sensitive" beyond title + note); no `Detectra@123`, no `Bearer`, no `eyJ` in page text.
  - **Zero console errors**; `/evidence` opens for FO; FO re-login stable.
  - **Regression in-script**: SA → `/admin/dashboard`, IO → `/investigator/dashboard`, SO →
    `/super/dashboard` all render, no console errors.
  - **Mobile 390px**: no horizontal overflow (scrollW 390).
- **Regression smoke:** `/tmp/cdp-dash-regression.mjs` — **13/13 PASSED** (SA/IO/SENIOR dashboards
  + SA → `/super/dashboard` unaffected).
- **Live health check:** backend :5005 = 200, frontend :3000 = 200, AI :5001 = connection refused
  (reported honestly).

## Security notes
- Backend authoritative at every point: route permission gates, `_assertCanAccess` ACL on evidence,
  case-scope builder, workflow `_rolesUserCanAct`, sensitivity-clamp (still active). The dashboard
  surfaces show only scoped data; cross-case access → 403 verified.
- Quick Actions are `hasPermission`-gated; no admin/user/security/audit surfaces are reachable or
  linked (verified 403 on API).
- No evidence seal/unseal/archive is exposed (FO lacks the permission; API 403 verified).
- Examination actions write only via the backend endpoints, which re-check ACL/custody at mutation
  time (modal opens only authorized actions; nothing auto-submits on page load).
- AI honesty preserved: offline service rendered as unavailable; advisory-only labelling.
- No secrets in the bundle or DOM (verified).

## Known limitations
- Real examination values are entered by the user via the modal; the dashboard samples the authorized
  evidence list and does not poll realtime — Refresh re-queries.
- Recent Forensic Activity is a derived feed from authorized evidence/documents/workflow records, not
  full audit logs (no `audit.view`, by design).
- Dashboard counts are point-in-time; manual Refresh re-queries all sources.
- AI-capability cards mark capabilities offline while the service is down (current real state).
- FO sees only NORMAL records (clearance 0) — this is by design and explicitly surfaced.

## Files
- Changed (frontend): `frontend/src/pages/dashboards/ForensicOfficerDashboard.jsx` (delivered).
- Reused (unchanged): `Layout`, `StatusBadge`, `Reveal`, `useAuth`, existing services
  (`case`, `document`, `evidence`, `workflow`), `utils/requestErrors`, existing routes/Sidebar.
- Backend: **no changes** this section (501/501; authoritative ACL unchanged).
- Harnesses: `/tmp/fo-authz-probe.mjs`, `/tmp/cdp-fo-dashboard.mjs`,
  `/tmp/cdp-dash-regression.mjs` (reused).