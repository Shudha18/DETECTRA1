# Section 14 — LEGAL_OFFICER Dashboard (Legal Command)

## Overview
The Legal Command (`/legal/dashboard`) replaces the LEGAL_OFFICER placeholder with a real,
production dashboard fed **entirely from real, ACL-scoped backend data** — no mock statistics, no
fabricated counters/feeds. It reuses only existing APIs and routes: `/cases`, `/cases/stats`,
`/documents`, `/workflow/stats`, `/workflow/instances/pending`, `/evidence`, `/evidence/dashboard`,
`/evidence/:id/verify-integrity`, `/evidence/:id/verify-chain`, `/documents/:id/verify-integrity`,
`/search`, unauthenticated `/health` (backend :5005 and AI :5001). Nothing was added to the backend
for this section — **the backend remains authoritative** for permissions, case scope, document review,
clearance filtering and workflow action assignment; the frontend renders only what the LEGAL_OFFICER
permission set and clearance allow and adds **no** bypass.

As before, the remaining untouched dashboards (COURT, AUDITOR, SAFETY, WOMEN, READ_ONLY) were
**not** built and **no final RBAC audit** was performed (per the Section 12–14 directive).

## Scope
Only the LEGAL_OFFICER dashboard surface was delivered (one rewritten
`LegalOfficerDashboard.jsx`). No routing/Sidebar changes were needed: `/legal/dashboard` already
existed with `roles={[SUPER_ADMIN, LEGAL_OFFICER]}` (AppRoutes) and `getDashboardPath()` already
resolved LEGAL_OFFICER → `/legal/dashboard`. Cases, documents, evidence and workflow pages were
not rebuilt.

## Clearance & permission basis (backend-objective, constants.js)
- **LEGAL_OFFICER clearance = 1** → **NORMAL + CONFIDENTIAL** records only. SENSITIVE and
  HIGHLY_CLASSIFIED evidence/documents/cases can **never** render.
- **Permissions** (constants.js): `cases.view`, `documents.view/download/approve/reject/integrity`,
  `workflow.view/approve/reject/send_back`, `evidence.view/download/verify_integrity/verify_chain`.
- **Not granted**: `cases.create/update/assign/close/archive/reopen`, `documents.upload/update/archive/sensitivity`,
  `evidence.create/update/seal/unseal/transfer/accept/examine/archive`, `users.*`, `admin.*`,
  `audit.view`, `security.*`, `court.*`. Verified live → 403.
- **Case scope** (`caseAccess.buildCaseAccessQuery`): LEGAL is only an **assigned team member** on
  cases; scope comes from `createdBy`/`assignedOfficers`/`investigators`/`assignedTeam`/`seniorOfficer`
  /`superOfficer` (same as other operational roles). Seed: LEGAL is on **CASE-2026-000005** (CONFIDENTIAL, APPROVED, HIGH priority).
- **Document scope**: filtered by `buildCaseAccessQuery` (same as cases — only NORMAL + CONFIDENTIAL
  on authorized cases). Seed: DOC-2026-000018 (STATEMENT/VERIFIED) + DOC-2026-000019 (LEGAL_DOCUMENT/PENDING_REVIEW).
- **Evidence scope**: same case-based ACL; only NORMAL + CONFIDENTIAL. Seed: EVD-2026-000036 (RELEASED/CONFIDENTIAL) + EVD-2026-000035 (SEALED/CONFIDENTIAL).
- **Workflow role** (`workflow.service._rolesUserCanAct`): LEGAL may act only on
  **LEGAL_OFFICER** steps (exact-match expert track). Seed instance: "Document Legal/Court Review"
  (definition DOCUMENT_LEGAL_OR_COURT) at step 2 (Legal review) with `actionsAllowed` =
  `APPROVE`, `REQUEST_CORRECTION`, `SEND_BACK`, `REJECT`. Every action goes through the backend
  engine with authorization and reason validation — no inline shortcuts.
- **AI Analysis access**: LEGAL does **not** hold `documents.verify` → the `/ai-analysis` page is
  forbidden for this role; the dashboard honestly notes this instead of providing a dead link.

## Section 14 → dashboard mapping
| Spec goal | Where satisfied |
|---|---|
| Real LEGAL_OFFICER surface, reuse existing APIs, no duplicates | Rebuilt `/legal/dashboard`; only existing routes + permission set; no new backend module/endpoints/analytics |
| Hero | "Legal Command" + `LEGAL OFFICER` badge + logged-in user + live status pill (normalized `/health`) + date/time + Refresh (non-destructive) |
| Global Search entry | Full-width entry → existing `/search` (permission-gated `cases.view`) |
| Requires Attention | Real items only: pending workflow actions, docs awaiting review, correction-required docs, high-priority cases, evidence integrity issues; honest empty state ("Nothing requires legal action right now.") |
| Legal metrics | 6 real tiles: Legal Workflows Awaiting Action, Cases in Legal Scope, Documents Awaiting Legal Review, Approved Legal Documents, Evidence Related to Legal Scope, Workflow Health |
| Legal Review Queue | Combined workflow instances + pending-review documents table (reference, submission, source/status, case, sensitivity, stage, updated, actions). Workflow row links to `/workflow` and `/cases/:id`; document row links to `/documents`. |
| Legal Case Review | Authorized case cards (case number, title, status, sensitivity, type, priority, updated) → `/cases/:id`; high-priority callout when applicable |
| Document Legal Review | Authorized documents table (document number, type, status, integrity badge, case reference) — only NORMAL + CONFIDENTIAL, ACL-scoped |
| Legal Approval Queue | Workflow instances at LEGAL step with `actionsAllowed` badges (Approve, Request Correction, Send Back, Reject) + "Take Action" → `/workflow`; note: "Every decision is executed by the backend workflow engine with role authorization and reason validation." |
| Workflow Status | 9-status distribution from `/workflow/stats` + stacked bar + per-status counts; total count with clearance note |
| Case→Court Preparation | Visual relationship: Case → Documents → Evidence → Forensic Reports → Legal Review → Workflow → Court Prep; contextual only, no new engine |
| Evidence in Legal Scope | Summary tile (total/sealed/released) from `/evidence/dashboard` + authorized evidence list with integrity badges |
| Sensitivity & Access Control | Clearance explanation (NORMAL + CONFIDENTIAL), confidential case/doc counts, explicit note: backend excludes out-of-clearance records, SENSITIVE/HIGHLY_CLASSIFIED never rendered; Backend/Database/Auth/AI health indicators |
| Search & AI | Search entry → `/search` (always available); AI analytics note: "AI Assistant analytics require an access scope this role is not granted — no advisory results are available here." (honest, no dead link, no fabricated data) |
| Legal Risk/Attention | Requires Attention real items (see above) |
| Recent Legal Activity | Derived **only** from authorized cases/documents/workflow instances/evidence — never `/audit` |
| Quick Actions | 4 permission-gated links: Review Cases, Review Documents, Legal Workflow, Search Records; AI Assistant omitted (not granted `documents.verify`); **no admin/security/court-only/forensic-admin** |
| Security / no bypass | Backend ACL + clearance + workflow engine authoritative (re-verified live: `/audit`, `/users`, `/security/config` → 403; `POST /cases`, `evidence.seal/unseal/release` → 403; IDOR out-of-clearance evidence/case → 403; SENSITIVE/HIGHLY_CLASSIFIED docs = 0 rows); `ProtectedRoute` role gate; no fake data, no secrets |
| Loading / Error / Empty | Skeleton cards on first load, per-section "unavailable + Retry", honest empty states, in-card error surfacing |
| Responsive & a11y | Grid→stack layouts, scrollable tables, 390px verified (no horizontal overflow) |

## Files created/modified
| File | Change |
|---|---|
| `frontend/src/pages/dashboards/LegalOfficerDashboard.jsx` | **Rewritten** from placeholder (~840 lines) |
| `docs/ui-legal-officer-dashboard.md` | This file |
| `docs/report-section-14-legal-officer-dashboard.md` | Verification report |
| `/tmp/legal-authz-probe.mjs` | API authz probe harness (33 assertions) |
| `/tmp/cdp-legal-dashboard.mjs` | CDP browser smoke harness |

No backend files were modified. No routes or Sidebar changes required.

## Verification summary (see report for full details)
| Check | Result |
|---|---|
| Backend test suite | 501/501, 14 suites — no regression |
| Frontend production build | Passes (CI treat-warnings-as-error) |
| API authz probe | 33/33 — authorized 200, forbidden 403, IDOR 403, sensitivity clamp verified, workflow actions correct |
| Browser smoke (CDP) | 62/62 — Legal Command, all sections, no-leak scan, SA/IO/SO/FO regression, mobile 390px |
| Zero console/JS errors | Confirmed on Legal Command; AI offline honestly reported |
