# Part 5 — Senior Officer Review & Supervisory Approval

## Scope

Part 5 implements the **mandatory supervisory review** stage of the investigation
lifecycle in DETECTRA. When an investigator submits an investigation report
(`case.status → PENDING_REVIEW`), a **Senior Officer review round** is opened and
a Senior / Super Officer must review the package before the investigation can
proceed.

**Senior Officer approval is supervisory approval of the investigation package,
not a final legal or guilt determination.** Approval moves the case to `APPROVED`
but never closes it, never archives it, and never records a verdict, guilt
finding, or `caseProved`/AI conclusion.

**Legal, Super Officer and Court workflows remain conditional and are not
implemented as mandatory stages in Part 5.** They are only reachable through the
existing (legacy) workflow engine and remain optional by design in this part.

## What was added

### Backend — authorization model

- `backend/src/utils/constants.js`
  - New permissions (dot-namespaced, pass `constants.test.js`): `senior.review.view`,
    `senior.review.approve`, `senior.review.send_back`, `senior.review.reject`.
  - Granted to `SENIOR_OFFICER` and `SUPER_OFFICER`. `SUPER_ADMIN` is granted every
    permission automatically via `hasPermission`. `AUDITOR` and all other roles are
    **not** granted any senior-review permission (they only ever see `seniorReviews`
    on a case through normal case serialization).
  - New statuses `SENIOR_REVIEW_STATUSES` = `PENDING | APPROVED | SENT_BACK | REJECTED`
    and `SENIOR_REVIEW_STATUS_TRANSITIONS` (a `PENDING` round may transition to any of
    the three terminal states; terminal states are immutable).
  - New audit events: `SENIOR_REVIEW_OPENED`, `SENIOR_REVIEW_APPROVED`,
    `SENIOR_REVIEW_SENT_BACK`, `SENIOR_REVIEW_REJECTED` (category `WORKFLOW_MANAGEMENT`)
    and `SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT` (category `AUTHORIZATION`,
    severity `HIGH`).

### Backend — data model

- `backend/src/models/Case.js`
  - New `SeniorReviewRoundSchema` sub-schema and a `seniorReviews[]` field on `Case`.
    A round stores: `round` (1,2,3…), `status`, `assignedTo` (oversight officer at
    round open), `reviewer`, `reviewedAt`, `comment`, `reportVersion`,
    `submittedBy`, `submittedAt`. Rounds are append-only (`_id: false`) so the full
    decision history is preserved on the case and travels with it under the same
    case-level access controls.

### Backend — services

- `backend/src/services/case.service.js`
  - `submitInvestigation` now **opens a fresh review round** on every submission
    (round = number of existing rounds + 1, `assignedTo` = `case.seniorOfficer`,
    `reportVersion` = current report version). The timeline event and
    `INVESTIGATION_REPORT_SUBMITTED` audit event are unchanged, so all existing
    tests pass.
  - `getCaseById` now serializes `seniorReviews` (newest first, raw refs — additive
    and safe against existing assertions).
- `backend/src/services/seniorReview.service.js` (new)
  - `getSeniorReviewQueue(user, req)` — every `PENDING_REVIEW` case the caller can
    access (clearance + role scoped via `buildCaseAccessQuery`), sorted oldest
    submission first (FIFO oversight). Items expose `roundStatus`, `round`,
    `reportVersion`, `submittedBy/At` and `eligible` (separation of duties).
  - `getSeniorReviewContext(caseId, user, req)` — full review surface (rounds,
    latest pending round, `canDecide`) and logs `SENIOR_REVIEW_OPENED`.
  - `approveSeniorReview` — round → `APPROVED`, case → `APPROVED` (supervisory
    completion only; no close / archive / verdict). Optional comment.
  - `sendBackSeniorReview` — round → `SENT_BACK`, case → `UNDER_INVESTIGATION`
    (correction loop). A **meaningful comment (10–3000 chars) is required**.
  - `rejectSeniorReview` — round → `REJECTED`, case → `REJECTED` (submission
    declined; reopenable per existing transitions). A **reason (10–3000 chars) is
    required**.
  - **Lazy round creation** (`_ensurePendingRound`): a `PENDING_REVIEW` case that
    reached that state via the direct `updateCase` path (which never opened a round)
    gets round #1 created on its first decision — the queue treats such cases as
    awaiting review with no data loss.
  - **Separation of duties** (`_assertNoSelfReview`): a reviewer can never review an
    investigation they submitted or a case they created. `SUPER_ADMIN` is exempt.
    Applies to every decision and is reflected in queue `eligible` flags.
  - **Defense in depth**: permissions, case access, status, and comment-length rules
    are all enforced in the service (the router middleware enforces permissions too).
  - Every denied attempt logs `SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT`.

### Backend — contracts

- `backend/src/utils/validators.js` — `seniorReviewCaseIdParamSchema`
  (`param('caseId')`), `seniorReviewApproveSchema`, `seniorReviewSendBackSchema`,
  `seniorReviewRejectSchema`.
- `backend/src/controllers/seniorReview.controller.js` (new) and
  `backend/src/routes/seniorReview.routes.js` (new), mounted at `/senior-reviews`
  in `backend/src/routes/index.js`:
  - `GET    /senior-reviews`            — queue (`senior.review.view`)
  - `GET    /senior-reviews/:caseId`    — context (`senior.review.view`)
  - `POST   /senior-reviews/:caseId/approve`   (`senior.review.approve`)
  - `POST   /senior-reviews/:caseId/send-back` (`senior.review.send_back`)
  - `POST   /senior-reviews/:caseId/reject`    (`senior.review.reject`)
  - Every route: `authenticate` + `requirePermission` + `validate`.

### Frontend

- `frontend/src/utils/constants.js` — `PERMISSIONS.SENIOR_REVIEW_*`.
- `frontend/src/services/seniorReview.service.js` (new) — `list`, `getContext`,
  `approve`, `sendBack`, `reject`.
- `frontend/src/components/cases/SeniorReviewPanel.jsx` (new) — CaseDetail
  **Senior Review** tab: submission summary, decision card (approve with optional
  comment, send-back with required comment, reject with required reason) and the
  immutable round history. Approve requires a confirmation stating it is
  **supervisory approval, not a final legal or guilt determination**. The panel is
  permission-gated and the server's `canDecide` drives whether decision controls
  render (separation of duties enforced server-side).
- `frontend/src/components/cases/CaseDetail.jsx` — added the “Senior Review” tab
  (visible to anyone holding a `senior.review.*` permission).
- `frontend/src/pages/dashboards/SeniorOfficerDashboard.jsx` — added a dedicated
  **Supervisory Approval Queue** GlassCard (case-based `PENDING_REVIEW` queue with
  eligibility flags and FIFO ordering) plus an attention item. The legacy
  “Senior Review Queue” card was **left untouched** — it is the separate legacy
  workflow queue, not this module.

## Isolation notes (documented, not changed)

- **Legal, Super Officer and Court workflows stay conditional.** No mandatory
  routing into them is added in Part 5. An `APPROVED` case is a clean handoff point
  for Part 6, but nothing in Part 5 forces a downstream stage.
- **Legacy workflow engine untouched.** `workflow.service.js`, `engine.js`,
  `seedDefinitions.js` and the workflow-driven “Senior Review Queue” card are
  unchanged (their Senior+/Super+ mandates and F2/F3/F4 fan-out defects from Part 4
  are documented in `part-4-conditional-forensic-workflow.md` and intentionally
  isolated).
- **Part 4 forensics untouched.** No changes to `ForensicExaminationRequest`,
  evidence hashes, or chain of custody. Part 5 only surfaces completed forensic
  findings to reviewers through the existing case view.
- **No new fake/demo records** for review history or audit events.

## Verification

Backend: `npm test` (16 suites, 582 tests) — all pass, including the new
`seniorReview.module.test.js` (24 tests) and no regressions in
`case.management.test.js`, `forensic.request.test.js`, or `constants.test.js`.

Frontend: `GENERATE_SOURCEMAP=false CI=true npm run build` — production build
passes.

The new test file covers: permission matrix, status transitions, queue scoping and
eligibility, context + audit, approve / send-back / reject happy paths, missing
permission and missing case access (with `SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT` logs),
separation of duties (submitter and creator blocked; SUPER_ADMIN exempt),
non-`PENDING_REVIEW` rejection, lazy round creation, comment/reason requirements,
and the full send-back → re-submission (round 2) → approval cycle.