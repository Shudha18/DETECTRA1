# Detectra — Section 14 Report: LEGAL_OFFICER Legal Command Dashboard

**Scope**: Build the real LEGAL_OFFICER dashboard (`/legal/dashboard`) on the existing DETECTRA
architecture with real, ACL-scoped data; verify authorization/clearance/IDOR/sensitivity/workflow;
run browser + backend regressions; document. Stop after Section 14 (do not build COURT_USER or
AUDITOR dashboards).
**Date**: 2026-09-12 | **Mode**: live API probes + raw-CDP browser smoke + code review

---

## Verdict: 🟢 COMPLETE

The LEGAL_OFFICER "Legal Command" placeholder was replaced with a real production-quality dashboard
fed entirely by the existing backend APIs with correct RBAC/clearance/case-scope/IDOR enforcement
and proper legal-domain semantics (review queues, document legal review, approval queue, workflow →
court preparation). All verification passed:

- **Backend test suite: 501/501 (14 suites)** — no backend change this section and no regression.
- **Frontend production build passes** (CI treat-warnings-as-error).
- **API authz probe: 33/33** — authorized reads 200, forbidden surfaces/mutations 403 (audit/users/
  security-config, `POST /cases|/documents|/evidence`, evidence seal/unseal/release, doc archive,
  case update/delete), out-of-clearance IDOR (evidence + case) 403, sensitivity clamp verified
  (SENSITIVE/HIGHLY_CLASSIFIED = 0 rows), `evidence.verify_integrity`, `verify_chain` and
  `documents.verify_integrity` succeed for authorized records.
- **Browser smoke: 62/62 CDP checks pass** (Legal dashboard + security no-leak scan + SA/IO/SO/FO
  regression + mobile 390px + zero console errors).
- **No seed mutation** — the dashboard takes no inline approval action; all workflow decisions are
  executed through `/workflow` (backend engine, authz + reason validation).
- **AI honest scope note** — LEGAL is not granted `documents.verify`, so `/ai-analysis` is
  forbidden; the dashboard says so and provides no dead link.

Per the Section 12–14 directive, the remaining dashboards (COURT, AUDITOR, SAFETY, WOMEN, READ_ONLY)
were **not** built and **no final RBAC audit** was performed.

---

## What was built

`frontend/src/pages/dashboards/LegalOfficerDashboard.jsx` (rewritten placeholder, ~840 lines):

- **Hero**: "Legal Command" + subtitle "Legal Review & Case Preparation" + `LEGAL OFFICER` badge +
  logged-in user + live status pill (normalized `/health`: backend/database/authentication/AI),
  date/time, Refresh (non-destructive).
- **Global search entry** → existing `/search` (gated `cases.view`).
- **Requires Attention** — real items only: pending legal workflow actions, documents awaiting
  legal review, correction-required/rejected documents, high-priority cases in scope, evidence
  integrity issues; honest empty state ("Nothing requires legal action right now.").
- **6 metric tiles**: Legal Workflows Awaiting Action, Cases in Legal Scope, Documents Awaiting
  Legal Review, Approved Legal Documents, Evidence Related to Legal Scope, Workflow Health — all
  derived from authorized responses only.
- **Case → Court Preparation** — visual: Case → Documents → Evidence → Forensic Reports → Legal
  Review → Workflow → Court Prep (contextual; no new workflow engine).
- **Legal Workflow Status** — 9-status distribution (`/workflow/stats`) + stacked bar + counts +
  clearance note.
- **Legal Review Queue** — primary table merging actionable workflow instances (Document/Evidence
  submissions at a LEGAL step) and pending-review documents: reference, submission, source, case,
  sensitivity, stage, updated, actions (Workflow / Case / Details). Real data: the
  "Document Legal/Court Review" instance + DOC-2026-000019 (PENDING_REVIEW).
- **Legal Case Review** — authorized case cards → `/cases/:id` (real: CASE-2026-000005, CONFIDENTIAL,
  APPROVED, HIGH) with status + sensitivity badges and a high-priority callout.
- **Document Legal Review** — authorized documents table (document number, type, status, integrity
  badge, case) — real: LEGAL_DOCUMENT (PENDING_REVIEW, INTACT) and STATEMENT (VERIFIED).
- **Legal Approval Queue** — workflow instances at a LEGAL step with `actionsAllowed` badges
  (Approve / Send Back / Request Correction / Reject) + "Take Action" → `/workflow`, with the note that
  every decision is executed by the backend workflow engine (authz + reason validation). No inline
  mutation — prevents out-of-band or seed-changing shortcuts.
- **Evidence in Legal Scope** — summary (total/sealed/released) from `/evidence/dashboard` +
  authorized evidence list with integrity badges (real: EVD-2026-000035 SEALED, EVD-2026-000036 RELEASED).
- **Sensitivity & Access Control** — clearance explanation (NORMAL + CONFIDENTIAL), confidential
  case/document counts, explicit backend-authority note, and backend/database/authentication/AI
  health indicators.
- **Search & AI Assistant** — always-available Search entry → `/search`; AI analytics card shows the
  honest message: "AI Assistant analytics require an access scope this role is not granted — no
  advisory results are available here." (no `Open Analytics` link for this role — that route is 403
  for LEGAL because the role lacks `documents.verify`).
- **Recent Legal Activity** — derived only from authorized cases/documents/workflow/evidence
  records (never `/audit`).
- **Quick Actions** — 4 permission-gated links: Review Cases, Review Documents, Legal Workflow,
  Search Records. AI Assistant is intentionally excluded (route would 403). No user-management /
  security / role / forensic-admin / court-only actions.
- **System status** — inline chips; AI honestly reported.
- **Responsive**: grid→stack + scrollable tables; 390px verified with no horizontal overflow.
- **a11y**: aria-labels on card sections, semantic headers, `aria-hidden` on decorative icons,
  accessibility-safe color badges, focus treatment via links/buttons.

## Verification methodology

1. **Backend inspection** — read LEGAL_OFFICER permissions (constants.js:243–258),
   `CLEARANCE_BY_ROLE[LEGAL_OFFICER] = 1`, `ROLE_HIERARCHY = 40`, `caseAccess.buildCaseAccessQuery`
   (LEGAL has no exemption → assigned-team + clearance filter), `_rolesUserCanAct` (exact
   LEGAL_OFFICER track), workflow seed definitions (`DOCUMENT_LEGAL_OR_COURT`, `DOCUMENT_HIGH_SENSITIVITY`
   LEGAL steps), document/evidence/case/audit route guards. No backend edits.
2. **Live data probe** (`/tmp/legal-data-probe.mjs`) — confirmed the authorized surface before
   writing the UI: 1 case, 2 documents, 1 pending workflow (actions
   `APPROVE,SEND_BACK,REQUEST_CORRECTION,REJECT`), 2 evidence items, `/evidence/dashboard` summary,
   `/cases/stats`; payload shapes (caseId populated-or-string, entity ".").
3. **Frontend build** — `CI=true npm run build` (warnings-as-errors) → compiled clean. Two mid-build
   fixes: icon name changes (`StampIcon`/`GavelIcon` do not exist in this heroicons build →
   `DocumentCheckIcon`/`BriefcaseIcon`), unused `DOCUMENT_STATUS_META`.
4. **API authz probe** (`/tmp/legal-authz-probe.mjs`) — 33/33. Positive reads 200; forbidden
   surfaces 403 (audit incl. stats/export/integrity, users, security-config); forbidden mutations
   403 (`POST /cases`, `POST /documents`, `POST /evidence`, `PUT /cases`, `DELETE /cases`,
   `POST /documents/:id/archive`, evidence seal/unseal/release); in-scope detail + integrity +
   verify-chain + verify-integrity 200; sensitivity clamp verified (SENSITIVE filter list → 0
   rows, HIGHLY_CLASSIFIED docs → 0 rows); IDOR out-of-clearance evidence EVD-2026-000040 → 403 and
   out-of-scope high-case EM17891406644526408 → 403.
5. **Browser smoke** (`/tmp/cdp-legal-dashboard.mjs`) — 62/62: login → `/legal/dashboard`, hero +
   subtitle + badge, all sections/queues/tiles present, live references
   (CASE-2026-000005 ×8, DOC-2026-000019, EVD-2026-000036), workflow definition + approvals
   (Approve/Send Back/Request Correction/Reject), no-leak scan (no password/JWT; no
   HIGHLY_CLASSIFIED/SENSITIVE badges; `CONFIDENTIAL` occurrences ≤ 5 = 2 labels + 3 cleared badges),
   no console errors, `/workflow` navigation, re-login stability, SA/IO/SO/FO regression, mobile
   390px no-overflow.
6. **Backend regression** — `npm test` → **501/501, 14 suites** (unchanged; backend untouched).

### One failing assertion fixed during verification
The placeholder expectation "AI service is currently unavailable" was wrong: LEGAL_OFFICER does not
hold `documents.verify`, so `/ai-analysis` is forbidden for this role. The AI intent was kept honest
without producing a dead/forbidden link: the Search & AI card states the scope restriction. The
assertion was corrected to match the backend-authoritative behavior (and the absence of the Open
Analytics link verified).

## Live-verified data (legal.officer@detectra.com)

- Cases **1** in scope — **CASE-2026-000005** (CONFIDENTIAL, APPROVED, DOMESTIC_VIOLENCE, HIGH
  priority). SENSITIVE/HIGHLY_CLASSIFIED rows: **0**.
- Documents **2** — DOC-2026-000018 STATEMENT VERIFIED INTEGRITY, DOC-2026-000019 LEGAL_DOCUMENT
  PENDING_REVIEW INTACT (both CONFIDENTIAL, on CASE-2026-000005).
- Evidence **2** — EVD-2026-000035 (SEALED), EVD-2026-000036 (RELEASED) — both CONFIDENTIAL, integrity
  checked live via `verify-integrity` and `verify-chain` (both 200, tamper-evident linkage OK).
- Workflow **1 actionable** — "Document Legal/Court Review" (DOCUMENT_LEGAL_OR_COURT) on
  CASE-2026-000005, WAITING_APPROVAL, step 2 Legal review,
  `actionsAllowed = [APPROVE, REQUEST_CORRECTION, SEND_BACK, REJECT]`.
- `/workflow/stats` total **1** (WAITING_APPROVAL 1). `/cases/stats` approved **1**, highPriority **1**.

## Verified behaviour matrix

| Actor / call | Result |
|---|---|
| LEGAL → `/legal/dashboard` | ✅ real dashboard |
| LEGAL → cases/stats/documents/workflow-stats/workflow-pending/evidence/evidence-dashboard/detail+integrity+chain | ✅ 200 |
| LEGAL → `/audit` (`/`, `/stats`, `/export`), `/users`, `/security/config` | ❌ 403 |
| LEGAL → `POST /cases`, `POST /documents`, `POST /evidence`; `PUT`/`DELETE /cases`; doc archive | ❌ 403 |
| LEGAL → evidence `seal`/`unseal`/`release` | ❌ 403 |
| LEGAL → out-of-clearance evidence EVD-2026-000040 + its verify-integrity | ❌ 403 (IDOR blocked) |
| LEGAL → out-of-scope high case EM17891406644526408 | ❌ 403 |
| LEGAL lists SENSITIVE / HIGHLY_CLASSIFIED cases+docs | ❌ 0 (clearance 1; clamp active) |
| LEGAL → AI (`documents.verify` / `/ai-analysis`) | ❌ not granted → honest scope note |
| AI :5001 | ⚫ offline → honest "AI Assistant Offline" chip |

## Tests & artifacts

- Backend: `npm test` → **501/501, 14 suites**.
- Frontend: `CI=true npm run build` → compiled successfully.
- Authz: `/tmp/legal-authz-probe.mjs` → **33/33**.
- Browser: `/tmp/cdp-legal-dashboard.mjs` → **62/62**.
- Docs: `docs/ui-legal-officer-dashboard.md` (full mapping, clearance/permission basis, files).

## Known limitations
- The dashboard takes no inline approval action; workflow decisions route through `/workflow`
  (backend engine). This is intentional (authority + no seed mutation).
- Recent activity is a derived feed, not audit logs (no `audit.view`, by design).
- Counts are point-in-time; Refresh re-queries.
- LEGAL sees only NORMAL + CONFIDENTIAL records (clearance 1) — by design and explicitly surfaced.
- The 15-min per-IP auth limiter (20 requests) was hit during high-frequency probing; verification
  was spaced to respect it. No accounts were changed.

## Files
- **Frontend**: `frontend/src/pages/dashboards/LegalOfficerDashboard.jsx` (delivered).
- **Backend**: none changed this section.
- Unchanged-but-reused: routes, Sidebar, Layout, StatusBadge, services.
- Not committed to repo: `/tmp/{legal-data-probe,legal-shape,legal-authz-probe,legal-login-debug,cdp-legal-dashboard}.mjs`.

## Credential note
All demo accounts use the documented test password (see `docs/demo-credentials.local.md`). No secrets
or credentials were written to this report or the UI.