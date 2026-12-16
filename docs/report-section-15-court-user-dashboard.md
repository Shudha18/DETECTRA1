# Detectra — Section 15 Report: COURT_USER Court Review Dashboard

**Scope**: Build the real COURT_USER dashboard (`/court/dashboard`) on the existing DETECTRA
architecture with real, ACL-scoped data; verify authorization/clearance/IDOR/sensitivity/
search-RBAC/workflow; run browser + backend regressions; document. Per the Section 15
directive, only COURT_USER was built (no AUDITOR/SAFETY/WOMEN/READ_ONLY dashboards).
**Date**: 2026-09-12 | **Mode**: live API probes + raw-CDP browser smoke + code review + backend fixes

---

## Verdict: 🟢 COMPLETE

The COURT_USER "Court User Dashboard" placeholder was replaced with the **"Court Review" —
Secure Case Records & Legal Review** dashboard: a read-only, clearance-restricted judicial
surface fed entirely by the existing backend APIs. Two backend ACL gaps were discovered and
fixed at their smallest root cause, and one module-RBAC bypass in `/ai/search` was closed. All
verification passed:

- **Backend test suite: 501/501 (14 suites)** — after the Section 15 backend fixes, no regression.
- **Frontend production build passes** (CI treat-warnings-as-error).
- **API authz/IDOR probe: 29/29** — authorized reads 200; forbidden surfaces/mutations 403
  (evidence, evidence dashboard, audit, verify-integrity, workflow APPROVE/REJECT); IDOR
  out-of-clearance case/documents 403; sensitivity clamp (only NORMAL); status-filter
  isolation (DRAFT/OPEN → 0 rows); `/cases/stats` scoped; cross-role isolation (LO blocked
  from court case, court blocked from LO case); `/ai/search` no EVIDENCE results for court.
- **Browser smoke: 75/75 CDP checks pass** (Court Review + security no-leak scan +
  SA/IO/SO/FO/LO regression + /evidence route guard + mobile 390px + zero console errors).
- **No seed mutation** — the dashboard is read-only by design; no workflow action exists
  for this role (403 verified at the API).
- **AI honest scope note** — court lacks `documents.verify`, so `/ai-analysis` is never
  linked; AI service (:5001) is offline and honestly reported.

---

## What was built

`frontend/src/pages/dashboards/CourtUserDashboard.jsx` (rewritten placeholder, ~750 lines),
violet-accented glass UI consistent with the other delivered dashboards:

- **Hero**: "Court Review" + subtitle **"Secure Case Records & Legal Review"** + `COURT USER`
  badge + signed-in user + live status pills (Backend/Database/Authentication/AI, normalized
  from `/health`) + **Clearance NORMAL** pill + date/time + non-destructive Refresh.
- **Requires Attention** — real backend-derived items only: pending court-scoped workflows,
  documents awaiting review, record integrity flags, high-priority cases; honest empty state
  ("Nothing requires a court action right now. Court access is read-only…").
- **6 metric tiles**: Court Cases In Scope, Closed & Archived, Documents In Scope, Documents
  Awaiting Review, Workflows In Scope, Record Integrity Flags — all from authorized responses
  (counts point-in-time; `/cases/stats` is now proven scoped).
- **Case to Court Review** — visual flow: Case Record → Documents → Workflow → Forensic
  Custody → Court Review (contextual; no new engine).
- **Court Review Workflow** — 9-status distribution (`/workflow/stats`) + stacked bar +
  counts + explicit read-only note: "View-only: the COURT_USER role is not granted approve /
  reject / send-back permissions, so the backend enforces read-only progress tracking."
- **Court Case Queue** — interactive authorized-case cards (select to load the walkthrough);
  real: **CASE-2026-000006** (CLOSED, NORMAL, MEDIUM, Vehicle Theft, 2 timeline events,
  2 notes, closing summary).
- **Court Review Workflow Queue** — instances from `/workflow/instances/pending`; read-only;
  honest empty state explaining back-tracking items would surface here but actions are never
  granted.
- **Court Document Review** — authorized documents table; real: **DOC-2026-000021**
  INVESTIGATION_REPORT, VERIFIED, integrity **INTACT**, v2, on CASE-2026-000006; note that
  this role holds `documents.download` for authorized filings.
- **Court Case Record & Timeline** — full record walkthrough for the selected case: number,
  title, description, type, priority, incident/reporting/created/closed dates, tags, closing
  summary, **Record Timeline** (2 CASE_CREATED events) and **Case Notes** (2 entries, incl.
  "Prosecution file submitted with court.").
- **Sensitivity & Data Isolation** — NORMAL-only clearance panel with Cleared/Blocked badges
  for NORMAL/CONFIDENTIAL/SENSITIVE/HIGHLY_CLASSIFIED, case-status scope
  (APPROVED/CLOSED/ARCHIVED only), scoped counts, backend-authority note.
- **Backend Authorization Scope** — granted/denied permission chips (cases.view,
  documents.view/download, workflow.view granted; evidence.view, audit.view,
  workflow.approve, documents.verify denied) with the note "Denied modules return 403 at the
  API — verified by direct probes, never bypassed by the UI."
- **Document & Record Integrity** — integrity badges (INTACT/MISMATCH/NEVER_CHECKED),
  verification status + verifiedBy; honest note that direct re-verification is a forensic
  capability not granted here.
- **Evidence Reference** — honest denied panel: no evidence content, counts or links; states
  that direct API access returns **403 Insufficient permissions** (live-verified).
- **Search & AI Assistant** — inline `/ai/search` form showing live authorized results with
  source-type badges (case/document); note that evidence chunks are suppressed by the backend
  RBAC fix; AI service health (offline, no fabricated results); documents.verify analytics
  not surfaced (no dead link to `/ai-analysis`).
- **Recent Court Activity** — derived only from authorized case `recentActivity` +
  documents + workflow records (never `/audit`).
- **Quick Actions** — 4 permission-gated links: Court Case Queue, Court Documents, Court
  Workflow (view-only), Search Records; evidence and AI analytics intentionally absent with
  an explanatory footnote.
- **Responsive**: grid→stack + scrollable tables; **390px verified** (scrollWidth=390, no
  horizontal overflow). **a11y**: aria-labels, semantic headers, aria-hidden decorative icons.

## Backend fixes delivered this section (smallest root cause)

1. **`case.service.getCaseStats` status clobber** — per-status counts built with
   `{ ...base, status: value }` overwrote the COURT_USER court-ready restriction, leaking
   **global** draft/open counts. Now the status value is intersected with the court-ready set
   (non-court statuses count as 0). Live proof: before fix `open:9, draft:1`; after fix
   `open:0, draft:0, total:1, closed:1`.
2. **`case.service.getAll` status-filter clobber** — `?status=DRAFT|OPEN` overwrote the
   restriction, letting a court-role caller list non-court cases. Now such filters resolve to
   an empty match. Live proof: `?status=DRAFT` → total 0, `?status=OPEN` → total 0,
   `?status=CLOSED` → total 1.
3. **`search.service._buildSearchFilter` source-type permission gate** — `/ai/search` scoped
   only by case access, so COURT_USER (and LEGAL_OFFICER) could see evidence chunk
   titles/snippets despite lacking `evidence.view`. Now EVIDENCE chunks are excluded unless
   `evidence.view` is granted (and DOCUMENT chunks unless `documents.view` is granted).
   Live proof: search "Vehicle" now returns the CASE result only (CAN-bus evidence chunk
   removed); RAG cites 3 authorized sources instead of 4.

Each fix kept every other role's behaviour unchanged (only COURT_USER status handling and the
evidence/document source gate differ), and the full suite remains **501/501**.

## Verification methodology

1. **Backend inspection** — read COURT_USER permissions (constants.js:260–265),
   `CLEARANCE_BY_ROLE[COURT_USER] = 0` (NORMAL only), `ROLE_HIERARCHY[COURT_USER] = 30`,
   `caseAccess.buildCaseAccessQuery`/`canViewCase` (status = APPROVED/CLOSED/ARCHIVED),
   `workflow.service` ACTION_PERMISSIONS gate (line 781), `_rolesUserCanAct`, route guards.
   Three real ACL gaps found and fixed (above).
2. **Live data probe** (`/tmp/court-data-probe.mjs`, `/tmp/court-shape*.mjs`,
   `/tmp/court-ai.mjs`) — confirmed the authorized surface + payload shapes before writing the
   UI: 1 case, 1 document, 0 workflows, evidence/audit 403, `/cases/stats` initially LEAKING
   global counts (fixed), timeline being a bare array, detail `recentActivity`/notes/timeline
   shapes, `/ai/search` initially leaking EVIDENCE chunks (fixed).
3. **Backend fix verification** — restart, re-probe stats status, re-probe search results.
4. **Frontend build** — `CI=true npm run build` (warnings-as-errors) → compiled clean. Two
   lint fixes: unused `CheckBadgeIcon`, unused helper/state (RowLink/HealthIndicator/error
   states) removed.
5. **API authz/IDOR probe** (`/tmp/court-authz-probe.mjs`) — **29/29** after two probe-contract
   corrections (verify-integrity is POST; workflow action route uses the MongoId not the
   workflow UUID; IO legitimately sees case 6 as an assigned team member — confirmed via
   IO /cases list, so the 200 is correct, not a leak).
6. **Browser smoke** (`/tmp/cdp-court-dashboard.mjs`) — **75/75** including a no-leak scan
   (no password/JWT; only CASE-2026-000006 referenced; no EVD numbers; "Highly Classified"/
   "Sensitive"/"Confidential" ≤ bounded occurrences inside the intentional isolation
   disclosure panel only), inline-search RBAC check (NO evidence source rendered), `/evidence`
   → `/forbidden` guard, SA/IO/SO/FO/LO regression, court re-login stability, mobile 390px.
7. **Focused re-check** (`/tmp/court-recheck.mjs`) — verified the three initially-failing
   assertions were test bugs, not product bugs: integrity badge renders as "Intact" (label),
   and the sensitivity words come only from the deliberate disclosure panel (1 occurrence each,
   no record badges outside NORMAL).
8. **Backend regression** — `npm test` → **501/501, 14 suites** after the Section 15 fixes.

### Assertion corrections during verification (not product bugs)
- "Integrity INTACT" → dashboard displays the human label "Intact" (3 occurrences, incl. the
  integrity section and doc table). Checked as `/Intact/`.
- "No 'Highly Classified'/'Sensitive'/'Confidential'" → the Sensitivity & Data Isolation
  panel *intentionally* names the blocked levels (Cleared/Blocked chips). Bounded ≤1/≤2
  occurrence checks apply; record-level sensitivity badges are all NORMAL (4 "Normal" spans).
- "IO: case 6 → 403" → IO is an assigned member of case 6's team; real scope list contains
  CASE-2026-000006, so a 200 is correct/authorized, not a cross-role leak. The meaningful
  isolation (LO → case 6 = 403, court → case 5 = 403) is asserted instead.

## Live-verified data (court.user@detectra.com)

- Cases **1** in scope — **CASE-2026-000006** (CLOSED, NORMAL, MEDIUM, Vehicle Theft,
  2 timeline events, 2 notes, closing summary present). SENSITIVE/HIGHLY_CLASSIFIED rows: **0**.
- Documents **1** — **DOC-2026-000021** INVESTIGATION_REPORT VERIFIED INTACT v2
  ("Chop-shop search memo (corrected)"), on CASE-2026-000006. preview + download → 200.
- Evidence **0 visible** — every evidence endpoint → **403** (role lacks `evidence.view`).
- Audit **0 visible** — `/audit` → **403**.
- Workflow — `/workflow/instances` + `/workflow/instances/pending` → **200, empty**;
  any `POST .../action` (APPROVE/REJECT) → **403** (ACTION_PERMISSIONS gate).
- `/cases/stats` → `{total:1, closed:1, open:0, draft:0, approved:0, highPriority:0,…}`.
- Search RBAC — `POST /ai/search` "Vehicle" → CASE result only (no EVIDENCE chunk).

## Verified behaviour matrix

| Actor / call | Result |
|---|---|
| COURT → `/court/dashboard` | ✅ real "Court Review" dashboard |
| COURT → cases (+status=CLOSED), case detail + timeline, docs (+preview/download), workflow instances/pending, workflow stats, `/cases/stats` | ✅ 200, scoped |
| COURT → `/cases?status=DRAFT`, `/cases?status=OPEN` | ✅ 200, 0 rows (status-scope isolation fix) |
| COURT → CONFIDENTIAL case 5 + its pending doc 19 | ❌ 403 (clearance/IDOR) |
| COURT → `/evidence`, `/evidence/dashboard`, `/audit` | ❌ 403 |
| COURT → `POST /documents/:id/verify-integrity` | ❌ 403 |
| COURT → `POST /workflow/instances/:id/action` (APPROVE/REJECT) | ❌ 403 (read-only) |
| COURT → `POST /ai/search` | ✅ 200 scoped; EVIDENCE chunks suppressed (RBAC fix) |
| LEGAL → court case 6 | ❌ 403 (cross-role isolation) |
| IO → case 6 (assigned team member) | ✅ 200 (legitimate assignment) |
| `/cases/stats` global leak | ❌ fixed → open 0 / draft 0 (was 9 / 1 before fix) |
| AI :5001 | ⚫ offline → honest "AI Assistant Offline" chip + no fabricated AI |

## Tests & artifacts

- Backend: `npm test` → **501/501, 14 suites**.
- Frontend: `CI=true npm run build` → compiled successfully.
- Authz: `/tmp/court-authz-probe.mjs` → **29/29** (+ `/tmp/court-fix.mjs` focused 4/4 contract checks).
- Browser: `/tmp/cdp-court-dashboard.mjs` → **75/75** (+ `/tmp/court-recheck.mjs` focused re-verification).
- Docs: `docs/ui-court-user-dashboard.md` (full mapping, clearance/permission basis, files).

## Known limitations
- Court access is read-only by design; workflow decisions are impossible (403) — decisions
  belong to the officers who hold the relevant workflow permissions.
- Recent activity is a derived feed (case `recentActivity` + documents + workflow records),
  not the audit log (no `audit.view`).
- Counts are point-in-time; Refresh re-queries.
- Only NORMAL records are visible (clearance 0) — by design and explicitly surfaced.
- The dashboard intentionally performs no calls to denied endpoints: a 403 would trigger the
  axios interceptor redirect to `/forbidden`; blocked modules are rendered as permission-gated
  states, and the 403 behaviour is separately proven by direct API probes.
- The 15-min per-IP auth limiter (20 requests) limits high-frequency login probing; probes
  were spaced to respect it. No accounts were changed.

## Files
- **Frontend**: `frontend/src/pages/dashboards/CourtUserDashboard.jsx` (delivered).
- **Backend**: `backend/src/services/case.service.js` (COURT_USER status-scope + stats fix),
  `backend/src/services/search.service.js` (evidence/document source-type permission gate).
- Unchanged-but-reused: routes, Sidebar, Layout, StatusBadge, services.
- Not committed to repo: `/tmp/{court-data-probe,court-shape,court-ai,court-authz-probe,court-fix,cdp-court-dashboard,court-recheck}.mjs`.

## Credential note
All demo accounts use the documented test password (see `docs/demo-credentials.local.md`). No
secrets or credentials were written to this report or the UI.