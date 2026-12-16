# DETECTRA — Case Management UI Repair

Section 1 of the **UI Functional Repair** pass: make the **Case Management** page
fully functional and professional with real, role-scoped data — no blank/empty
pages. Only the Cases module was touched; other modules and dashboards are
untouched.

## Problem
- `/cases` rendered an empty table: the DETECTRA database held **0 cases**
  (users were seeded in Step 1, cases were not).
- The Cases UI predated the DETECTRA glass design used by the
  SUPER_ADMIN dashboard (ambient grid background, cyan accents,
  `detectra-glass-card`, `detectra-input`, `detectra-btn-primary`).
- Status dropdown offered every status, but the backend enforces a strict
  lifecycle — invalid picks were only rejected client-side with no guidance.

## Changes

### Backend — demo data (`backend/seed-detectra-demo.js`)
- Added **demo case provisioning** (`seedDemoCases`) after user provisioning.
- Seeds **11 realistic cases** spanning the full lifecycle
  (`DRAFT`, `OPEN`, `UNDER_INVESTIGATION`, `PENDING_REVIEW`, `APPROVED`,
  `CLOSED`, `ARCHIVED`, `ON_HOLD`, `REJECTED`) across types
  (Fraud, Missing Person, Women Safety, Cyber Crime, Domestic Violence,
  Theft, Criminal Investigation, Accident), priorities (Low→Critical),
  sensitivities (Normal→Sensitive), with tags, case notes, timeline events,
  team assignments (investigator / forensic / senior / super officer) and
  closing summaries.
- Uses the `CaseCounter` sequence (`CASE-YYYY-NNNNNN`) for real numbers.
- **Idempotent** — matched by case title on re-run; skips existing cases.
  No `deleteMany`.
- Re-running the seed only adds missing cases (verified: 1 created, 10 skipped).

### Frontend — DETECTRA glass restyle
- **`pages/cases/CaseListPage.jsx`** — ambient grid + midnight-gradient backdrop,
  "Case Management / INVESTIGATION OPERATIONS" header.
- **`components/cases/CaseList.jsx`** — glass stat tiles (Total, Open, Under
  Investigation, Pending Review, Approved, High Priority, Critical, Closed,
  Archived), glass filter bar with search field (magnifier icon), status/type/
  priority/sensitivity selects (auto-apply + reset to page 1), Search button,
  `detectra-btn-primary` **New Case** button gated on `cases.create`, glass
  results table with case-number link, colored priority/sensitivity pills,
  **Error banner with Retry**, styled **empty state**, pagination, live
  "N total" counter.
- **`components/cases/CaseForm.jsx`** — glass inputs/selects, glass error box,
  primary gradient submit, existing create/update logic retained.
- **`pages/cases/CaseDetailPage.jsx` + `components/cases/CaseDetail.jsx`** —
  glass cards for title, action bar, overview, team, timeline, notes;
  amber/purple/emerald glass badges for priority and sensitivity; cyan
  timeline dots; glass tabs; glass modal inputs. All existing actions
  preserved (change status/priority/sensitivity, assign officers, add
  investigator, add note, close, archive, reopen, delete, soft-delete guard).
- **Status guidance**: added `STATUS_TRANSITIONS` mirror of the backend
  lifecycle to `utils/caseOptions.js`; the status dropdown now only offers
  transitions the API will accept.

### Shared components (backward-compatible)
- **`components/common/Table.jsx`** — row key now accepts `row.id || row._id`.
- **`components/common/StatusBadge.jsx`** — added colors for
  `UNDER_INVESTIGATION`, `PENDING_REVIEW`, `ON_HOLD`, `RETURNED` so case and
  workflow statuses render with correct colors instead of the gray fallback.

## Verification
- Backend jest: **492/492 pass** (14 suites) — `npm test -- --runInBand`.
- Frontend: `CI=true npm run build` — **green**.
- Headless Chrome (real browser, live servers on ports 3000/5005):
  - **SUPER_ADMIN** `/cases` → sidebar + header, glass stats (11 total,
    2 under investigation, 2 pending review, 4 high, 2 critical…), table with
    all 11 cases, filters, New Case. No runtime exceptions.
  - **SUPER_ADMIN** `/cases/:id` (Draft case) → title + badges, action bar
    (status/priority/sensitivity + Assign/Investigator/Close/Archive/Delete),
    7 tabs rendering Overview (description, tags, details). No exceptions.
  - **INVESTIGATION_OFFICER** `/cases` → role-filtered sidebar; stats and 4
    cases scoped to their sensitivity clearance (NORMAL only) and assignments.
    No exceptions. New Case visible (has `cases.create`).
- RBAC at API level: INVESTIGATION_OFFICER stats/list correctly restricted;
  create works; **delete correctly blocked** (`403` — no `cases.delete`),
  SUPER_ADMIN delete works.
- Create + cleanup smoke: created `SMOKE TEST — Case UI E2E`
  (`CASE-2026-000012`, `_id 6aa2f848...`), then **soft-deleted** by
  SUPER_ADMIN with reason `smoke test cleanup` — retained for audit, hidden
  from `/cases` (list back to 11).

## Notes / Known limitation (pre-existing, not introduced here)
- Backend case `search` merges the access `$or` clause together with
  title/number/description `$or` terms, so for officer roles the text search
  matches *all accessible cases* (filtering is effectively skipped). This is a
  pre-existing backend behavior in `services/case.service.js:buildAccessQuery` +
  `getCases`; intentionally not changed during the UI repair to avoid
  destabilizing completed backend modules.
- The dark glass design is always applied on the Cases pages regardless of the
  theme toggle (consistent with the SUPER_ADMIN dashboard pattern).

## Files touched
- `backend/seed-detectra-demo.js`
- `frontend/src/pages/cases/CaseListPage.jsx`
- `frontend/src/pages/cases/CaseDetailPage.jsx`
- `frontend/src/components/cases/CaseList.jsx`
- `frontend/src/components/cases/CaseForm.jsx`
- `frontend/src/components/cases/CaseDetail.jsx`
- `frontend/src/utils/caseOptions.js`
- `frontend/src/components/common/Table.jsx`
- `frontend/src/components/common/StatusBadge.jsx`

## Demo login
- Super Admin: `superadmin@detectra.com` / `Detectra@123` (role: Super Administrator, `http://localhost:3000/login`)
- Investigation Officer: `investigation.officer@detectra.com` / `Detectra@123`
- Re-seed cases anytime: `cd backend && node seed-detectra-demo.js`