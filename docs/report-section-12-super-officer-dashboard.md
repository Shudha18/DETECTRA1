# Detectra — Section 12 Report: SUPER_OFFICER Investigation Command Dashboard

**Scope**: Build the real SUPER_OFFICER dashboard (`/super/dashboard`) on existing DETECTRA
architecture with real, ACL-scoped data; verify access; run regressions; document.
**Date**: 2026-09-12 | **Mode**: live API probes + raw-CDP browser smoke + code review

---

## Verdict: 🟢 COMPLETE

The SUPER_OFFICER "Investigation Command" placeholder was replaced with a real, production-quality
dashboard fed entirely by the existing backend APIs with correct RBAC/clearance scoping. All
verification passed:

- **Backend test suite: 501/501 (14 suites)** — includes **+5 new regression tests**
  (a P1 sensitivity list-filter bypass found and fixed during this section's access-verification).
- **Frontend production build passes** (CI treat-warnings-as-error).
- **API authz probe: 100% pass** — 11 positive 200s, 5 negative 403s, no HIGHLY_CLASSIFIED leak,
  `POST /cases` 403 (no create permission).
- **Browser smoke: 70/70 CDP checks pass** (SO dashboard + SQL-negatives + IO route-gate + mobile
  390px + console-error scan). **Regression smoke: 13/13** (SA/IO/SO dashboards unaffected).
- **Zero console/JS errors** on the new dashboard; AI offline honestly reported.

Per the Section 12 directive, the seven other dashboards (FORENSIC, LEGAL, COURT, AUDITOR, SAFETY,
WOMEN, READ_ONLY) were **not** built, and **no final RBAC audit** was performed this section.

---

## What was built

`frontend/src/pages/dashboards/SuperOfficerDashboard.jsx` (rewritten placeholder, ~1,440 lines):

- **Hero**: "Investigation Command" + `SUPER OFFICER` badge + logged-in user + live system-status
  pill (`/health`), date/time, Refresh (non-destructive, re-queries all sources).
- **Global search entry** → existing `/search`.
- **Requires Attention** — real items: ≥1 actionable super-level workflow decision, sent-back/
  correction workflows, docs flagged for correction, evidence integrity issues, critical/pending
  cases. Honest empty state: "No critical investigation actions require your attention."
- **6 executive metrics**: Active Investigations, Escalated Cases (derived, honest), Awaiting Super
  Action, Sensitive Investigations (within clearance), Correction Required, Awaiting Approval.
- **Escalated Investigations** — derived only from real case/workflow state (within-clearance
  sensitivity, CRITICAL/HIGH priority, PENDING_REVIEW, awaiting-approval/sent-back workflows) with an
  explicit note that DETECTRA has **no** escalation subsystem.
- **My Action Queue** — `GET /workflow/instances/pending` filtered to `actionsAllowed.length > 0`;
  Take Action opens the existing `WorkflowActions` modal listing only backend-authorized actions.
- **Workflow Command Overview** — 9-status distribution (`statusCounts`) + Awaiting My Action.
- **Case Oversight / Investigation Performance** — authorized cases + derived investigator workload.
- **Sensitive Investigations** — CONFIDENTIAL + SENSITIVE only (SUPER_OFFICER clearance level 2);
  HIGHLY_CLASSIFIED never appears, with explicit clearance note.
- **Document Review & Verification** — PENDING_REVIEW / CORRECTION_REQUIRED / AI_PROCESSED docs.
- **Evidence & Chain of Custody** — `/evidence/dashboard` summary + recent records + integrity alert,
  EVD numbers, custody metrics.
- **Integrity & Risk Indicators** — real state only; explicitly "no risk scores manufactured".
- **Investigation Intelligence** — AI offline honestly labeled ("AI Service Unavailable"), advisory
  notice, links to `/search` and `/ai-analysis` (legitimate: SO holds `documents.verify`).
- **Recent Investigation Activity** — derived from authorized case/document/evidence/workflow records
  (no `/audit`); "no global audit data is exposed" note.
- **Quick Actions** — 6 permission-gated links (Open Cases, Review Workflow, Review Documents,
  Review Evidence, Intelligence Search, AI Analysis). **No Create Case** (SO lacks `cases.create`),
  no `/admin/users`, `/security`, `/audit`.
- **System Health** — Backend API / Database / AI / Authentication.
- Loading skeletons, per-section error + Retry, honest empty states, responsive tables, semantic
  `aria-label`s.

**No routing/Sidebar changes needed**: `/super/dashboard` existed with roles SUPER_ADMIN +
SUPER_OFFICER; sidebar highlight already resolved via `getDashboardPath()`.

---

## 🔴 New P1 discovered + FIXED this section

Beyond the Section 10/11 audit's delivered bug table, access-verification for this dashboard exposed
a **sensitivity list-filter bypass** on backend list endpoints:

- **Finding**: `filters.sensitivity` from a query string overwrote the ACL's
  `sensitivity: { $in: clearedLevels(user) }` clause in `/cases`, `/documents`, `/evidence`.
  Roles whose clearance excludes HIGHLY_CLASSIFIED could list HIGHLY_CLASSIFIED **metadata** (case
  number, title, sensitivity) via `?sensitivity=HIGHLY_CLASSIFIED`. Document/evidence bodies stayed
  protected by separate access checks, but metadata leaked to SENIOR (level 1), SUPER_OFFICER,
  and AUDITOR.
- **Fix**: `clampSensitivityFilter(user, requested)` in `backend/src/utils/caseAccess.js`
  (shared; local copy kept in `case.service.js`). Out-of-clearance requests → `{ $in: [] }`
  (deny-empty). Applied at `case.service.js:248`, `document.service.js:307`,
  `evidence.service.js:524`.
- **Tests**: +5 (case ×2, document ×2, evidence ×1) → **501/501, 14 suites**.
- **Live proof**: `/tmp/leak-proof.mjs` (post-restart) — SENIOR/SUPER/AUDITOR HIGHLY filters → 0 on
  all three endpoints; SA control still 1/1/0 (0 HIGHLY evidence exists in seed).
- **Impact**: no evidence of exploitation before fix; now backend-authoritative for every list read.

---

## Live-verified data (super.officer@detectra.com)

- Cases **20** (10 open, 2 under investigation, 2 pending review, 1 draft, 1 approved, 1 closed,
  1 archived, 1 on hold, 1 rejected; 5 high priority, 2 critical).
- Documents **24**; Evidence **21** (6 in custody, 5 examining, 5 sealed, 2 released, 2 returned,
  1 archived; integrityIssues 0, integrityChecked 5).
- Workflow **22 total / 18 queue (SO-scoped) / 11 actionable** (WAITING_APPROVAL 12, CANCELLED 3,
  APPROVED 2, NOT_STARTED 1, IN_PROGRESS 1, SENT_BACK 1, CORRECTION_REQUIRED 1, REJECTED 1).

## Verified behaviour matrix

| Actor | Behaviour | Result |
|---|---|---|
| SUPER_OFFICER | `/super/dashboard` real data | ✅ 20 cases, 11 actionable workflows, 24 docs, 21 evidence |
| INVESTIGATION_OFFICER | `/super/dashboard` | ❌ → `/forbidden` |
| SENIOR_OFFICER | `/super/dashboard` (not in route roles) | ❌ blocked by route |
| SUPER_ADMIN | `/super/dashboard` (allowed) + own Command Center | ✅ both render |
| SO → `/audit`, `/users`, `/users/stats`, `/security/config` | backend | ❌ 403 |
| SO → `POST /cases` | backend | ❌ 403 (no `cases.create`) |
| SO/SENIOR/AUDITOR → `?sensitivity=HIGHLY_CLASSIFIED` | backend | ❌ total 0 (clamp live) |

## Tests & artifacts

- Backend: `npm test` → **501/501, 14 suites**.
- Frontend: `CI=true npm run build` → compiled successfully.
- Authz: `/tmp/so-authz-probe.mjs`, leak-proof: `/tmp/leak-proof.mjs`.
- Browser: `/tmp/cdp-super-dashboard.mjs` (70/70), regression `/tmp/cdp-dash-regression.mjs` (13/13).
- Docs: `docs/ui-super-officer-dashboard.md` (full mapping, API contracts, numbers, matrix).

## Known limitations
- Recent activity is a derived feed, not audit logs (no `audit.view`, by design).
- Escalated Investigations is honestly labeled as a derived view (no escalation API exists).
- Counts are point-in-time; Refresh re-queries. AI capabilities honest-offline while :5001 is down.

## Files
- **Frontend**: `frontend/src/pages/dashboards/SuperOfficerDashboard.jsx` (delivered).
- **Backend (P1)**: `backend/src/utils/caseAccess.js`,
  `backend/src/services/{case,document,evidence}.service.js`.
- **Tests**: `backend/__tests__/{case,document,evidence}.management.test.js`.
- Unchanged-but-reused: routes, Sidebar, Layout, StatusBadge, WorkflowActions, services.
- Not committed to repo: `/tmp/*.mjs` probe/smoke harnesses.

## Credential note
All demo accounts use the documented test password (see `docs/demo-credentials.local.md`). No secrets
or credentials were written to this report or the UI.