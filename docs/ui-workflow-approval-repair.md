# Section 4 — Dynamic Workflow & Multi-Level Approval (UI Functional Repair)

## Overview
Makes the DETECTRA workflow subsystem fully functional end-to-end while reusing the existing
backend workflow engine. Previously every workflow surface rendered empty or placeholder content:
the database had zero workflow data (no `WorkflowDefinition`/`WorkflowInstance`/`WorkflowDelegation`
records), the Case detail page's **Workflow** tab was a "Module coming soon" placeholder, the board
used the old light/dark theme, there was no status analytics, and the timeline ignored step state.

## Scope
Only the workflow module was repaired. Backend engine, workflow definition/AI review logic,
cases, documents, evidence, dashboards, audit, security, sharing, search, AI and women-safety
modules were not rebuilt. The seed script was added to provision demo workflow data through the
real service-engine code path (no fabricated records, no `deleteMany`).

## Root cause
The backend workflow engine (route → controller → service → engine) was complete and correct, but
no workflow instances existed. All UI surfaces relied on live API data, so the EmptyState rendered
everywhere. Two secondary defects compounded the issue:
- `CaseDetail.jsx` tab `workflow` returned `renderPlaceholder('Workflow')`.
- Frontend components were unstyled (old theme) and `WorkflowTimeline` derived completion purely
  from step index instead of the real `status`/`isCurrent` fields.

## Changes

### Backend
- `backend/seed-detectra-workflows.js` (new, idempotent, safe)
  - Connects to the existing `DETECTRA` DB through `src/config/db`.
  - Creates workflow instances via `workflowService.startWorkflow(...)` + `performAction(...)`, so
    every definition resolution, transition, audit event and authorization check is real engine logic.
  - Uses real seeded entities and the exact role users assigned by each definition
    (Super Admin starts; Senior/Super/Forensic Officers act on their assigned steps).
  - Skips entities with an already-active instance; a re-run therefore adds nothing (verified —
    it only restored the CANCELLED scenario and added the new SENSITIVE-case scenario).
  - Targets the full spectrum of backend statuses: `NOT_STARTED`, `IN_PROGRESS`, `WAITING_APPROVAL`,
    `SENT_BACK`, `CORRECTION_REQUIRED`, `REJECTED`, `APPROVED`, `CANCELLED`.
    `COMPLETED` is intentionally left at 0 (unreachable with the seeded approval definitions, which
    always end on an APPROVE step — the stats endpoint reports it truthfully as 0).
- `backend/src/services/workflow.service.js`
  - `getStats(user, req)`: aggregates active instances over the caller's permitted case scope and
    returns `{ statusCounts, total, queueTotal }` (queue total from `listPending`).
  - `getInstance` / `getInstanceByEntity` now resolve the entity case context so the API payloads
    include `entity.caseNumber/caseTitle/caseStatus/caseSensitivity/entityTitle` and populated
    actor names/roles (matching the list endpoints). Previously detail calls returned
    `entity: { caseId: null }` and `name: null` for actors.
- `backend/src/controllers/workflow.controller.js`
  - `getStats`: guarded by `authenticate`, returns statistics via `sendSuccess`.
- `backend/src/routes/workflow.routes.js`
  - `GET /workflow/stats` (authenticated).

### Frontend
- `frontend/src/services/workflow.service.js` — added `getStats()`.
- `frontend/src/pages/workflow/WorkflowPage.jsx` — glass hero ("Workflow & Approvals",
  subtitle "Manage investigation review, multi-level approvals and controlled workflow actions.")
  with the DETECTRA ambient grid + glow, consistent with Evidence/Docs pages.
- `frontend/src/components/workflow/WorkflowBoard.jsx` — glass card, 5-stat analytics grid fed by
  the real `/workflow/stats` payload, second tab renamed **"My Approval Queue"**, rows show
  entity (`workflowEntityTypeLabel + entityTitle`) and case context
  (`caseNumber`/`caseTitle`), status pills, steps `X of Y`, and per-actor available actions.
  Delegation and Start modals restyled; empty state text is strictly data-driven
  ("No active workflows." / "No actions require your attention.").
- `frontend/src/components/workflow/WorkflowInstancePanel.jsx` — glass card, entity/case context
  header with sensitivity badge and "Step X of Y", status-aware timeline wiring, history block,
  and the standard empty state with a "Submit for Approval" action.
- `frontend/src/components/common/WorkflowTimeline.jsx` — status-aware rendering using
  `step.status` + `isCurrent` (completed/current/returned/error/pending with distinct icons and
  connector colors), honors `prefers-reduced-motion` and disables the pulse animation.
- `frontend/src/components/workflow/WorkflowActions.jsx` — glass inputs, "this action requires a
  reason" hint for `WORKFLOW_REASON_REQUIRED` actions, tone-colored submit button.
- `frontend/src/components/cases/CaseDetail.jsx` — Workflow tab now renders
  `<WorkflowInstancePanel entityType="CASE" entityId={caseId} />`; removed the placeholder.

## Verified behavior
- **Rewrite** — all instance data comes from the live engine; no hardcoded counts/statuses/names.
- **Empty states** — exact requirement strings used; no fabricated fallbacks.
- **My Approval Queue** — IO sees only scoped instances; SA queue references real senior-step work.
- **Statistics** — `/workflow/stats` returns real counts:
  `NOT_STARTED:1, IN_PROGRESS:1, WAITING_APPROVAL:3, SENT_BACK:1, CORRECTION_REQUIRED:1,
  REJECTED:1, APPROVED:1, COMPLETED:0, CANCELLED:2` (total 10).
- **Timeline** — step `status` + `isCurrent` drive Completed/Current/Pending/Returned icons, and
  actor names render (e.g. "Completed by Super Administrator (Submit)").
- **Security (verified live, 403s)**:
  - IO attempting `APPROVE` on a SENIOR_OFFICER step → 403 "Insufficient permissions…".
  - Delegation created → listed active → revoked → IO attempting the delegated action → 403.
  - IO `getInstance` on out-of-scope case evidence (CASE-2026-000002 / 000005, CONFIDENTIAL) → 403.
  - IO `getInstance` on the SENSITIVE case workflow (clearance 0 < sensitivity 2) → 403.
  - Backend tests: **492 passed / 492**.
- **Build** — `CI=true npm run build` green.
- **CDP smoke (headless Chrome, SA + IO)** — hero, stats grid, tab label, rows w/ entity+case
  context, instance panel (headers, Step X of Y, timeline labels, HISTORY w/ actor names), Case
  detail Workflow tab, IO queue scope — all pass with zero runtime exceptions.

## Seed idempotency evidence
`node backend/seed-detectra-workflows.js` run a second time:
- 8 existing active instances → `Skipped (active workflow exists)`.
- CANCELLED scenario (no longer active) → restarted and re-driven to CANCELLED.
- New SENSITIVE-case scenario added → `CASE_HIGH_SENSITIVITY` definition, WAITING_APPROVAL.
No data was deleted or duplicated.

## Notes / limitations
- Fresh installs still need an initial seed run (`seed-detectra-test-users` first) to populate the
  demo workflow instances; the UI is fully functional from empty state without it.
- `COMPLETED` is not reachable through the built-in seeded definitions (they finish with an APPROVE
  step); the stats endpoint reports the true 0 rather than fabricating a count.