# Part 7 — Conditional Super Officer Review (Higher-Command Oversight)

## Scope

Part 7 implements **conditional super officer (higher-command) review** in
DETECTRA. It introduces the first explicit **role-separation guardrail of the
investigation pipeline**:

> **SUPER_OFFICER is a higher-level investigation command role and is distinct
> from SUPER_ADMIN.**

A Super Officer exercises command/oversight over escalated investigation
packages. They are **not** platform administrators and are subject to the same
RBAC, clearance and per-case access rules as every other non-admin role.

And:

> **Super Officer review is conditional and is not mandatory for every case.**

It runs **only** when higher-command oversight is explicitly required by a
documented business rule — a Senior Officer escalation of an approved case,
case complexity, a case type, a policy-defined threshold, or a higher-command
request (`superOfficerReviewRequired: true` + a required reason). It is
**never** triggered automatically by sensitivity, document type, or AI signals.
A case that a Senior officer approved **without** escalation does **not**
require Super review.

A `SUPER_OFFICER` decides the resulting round:

- **approve** → round `APPROVED`, case → `APPROVED`. This is

  > **Super Officer approval is supervisory/command approval, not a final legal
  > or guilt determination and does not close the case.**

  A clean handoff to the next pipeline stage is left for a future part — Part 7
  does **not** add a new case status, a verdict, or a court stage.
- **send back** → round `SENT_BACK`, case → `UNDER_INVESTIGATION` for
  correction (a fresh round re-opens on the next submission),
- **reject** → round `REJECTED`, case → `REJECTED` (declined package).

Part 7 also fixes the legacy workflow-engine defect where Super (Final
approval) steps could be reached from workflow state alone: `engine.js` now
derives `flags.requiresSuperReview` **only** from
`caseDoc.superOfficerReviewRequired === true`, and every seeded Super "Final
approval" step is `when`-gated on that explicit flag.

## Important details kept intact

- **Part 3 Senior review remains mandatory** and is completely untouched; the
  Super queue simply surfaces the senior review status.
- **Part 6 legal review is not re-implemented**; legal results are surfaced
  read-only to the Super decision-maker.
- **Part 4 forensics and evidence/chain-of-custody are untouched.** Super
  review is read/review oriented: it never writes to Document, Evidence, or
  ChainOfCustody records. Hashes and the chain stay intact (regression-tested).
- **HIGHLY_CLASSIFIED never auto-requires Super review.** Sensitivity
  controls *access* (clearance); the Super role controls *command oversight*.

## What was added

### Backend — authorization model

- `backend/src/utils/constants.js`
  - New permissions (dot-namespaced, pass `constants.test.js`):
    `super.review.view`, `super.review.request`, `super.review.approve`,
    `super.review.send_back`, `super.review.reject`.
  - Grants: `SUPER_OFFICER` → all five (view + request + approve + send-back +
    reject). `SENIOR_OFFICER` → `view` + `request` only (senior officers can
    escalate but never decide). `INVESTIGATION_OFFICER`, `AUDITOR`,
    `COURT_USER` and every other role are **not** granted any.
    `SUPER_ADMIN` receives every permission automatically (existing SUPER_ADMIN
    invariant in `constants.test.js` still holds).
  - New statuses `SUPER_REVIEW_STATUSES` = `PENDING | APPROVED | SENT_BACK |
    REJECTED` and `SUPER_REVIEW_STATUS_TRANSITIONS` (a `PENDING` round may
    transition to any of the three terminal states; terminal states are
    immutable).
  - New audit events `SUPER_REVIEW_REQUESTED`, `SUPER_REVIEW_OPENED`,
    `SUPER_REVIEW_APPROVED`, `SUPER_REVIEW_SENT_BACK`, `SUPER_REVIEW_REJECTED`
    (category `WORKFLOW_MANAGEMENT`) and `SUPER_REVIEW_UNAUTHORIZED_ATTEMPT`
    (category `AUTHORIZATION`, severity `HIGH`).

### Backend — data model

- `backend/src/models/Case.js`
  - New `SuperReviewRoundSchema` sub-schema and a `superReviews[]` field on
    `Case`, alongside new case fields `superOfficerReviewRequired` (Boolean),
    `superOfficerReviewReason`, `superOfficerReviewRequestedBy`. A round stores:
    `round` (1,2,3…), `status`, `requester`, `requestedAt`, `requestReason`,
    `assignedTo`, `reviewer`, `reviewedAt`, `comment`. Rounds are append-only
    (`_id: false`) so the full higher-command decision history is preserved on
    the case and travels with it under the same case-level access controls.

### Backend — engine / workflow isolation (defect fix)

- `backend/src/workflows/engine.js` — `buildContext` gains
  `flags.requiresSuperReview = Boolean(caseDoc && caseDoc.superOfficerReviewRequired === true)`
  — derived **only** from the explicit human flag. No legacy engine logic was
  changed beyond this derivation.
- `backend/src/workflows/seedDefinitions.js` — all **9** seeded "Final
  approval" steps assigned to `SUPER_OFFICER` are now gated with a single
  `superFinalApprovalStep` constant whose `when` clause is
  `{ field: 'flags.requiresSuperReview', op: 'eq', value: true }`. A case
  workflow therefore reaches the Super approval step **only** when a higher-
  command review was actually requested.

### Backend — services

- `backend/src/services/case.service.js`
  - `getCaseById` serializes `superOfficerReviewRequired`,
    `superOfficerReviewReason`, `superOfficerReviewRequestedBy`, and
    `superReviews` (newest first; additive and safe), and exposes an access
    flag `canRequestSuperReview`. The super fields are added to
    `protectedFields`.
  - `submitInvestigation` re-opens a **fresh super round** when
    `superOfficerReviewRequired` is set and the last round was `SENT_BACK`
    (timeline `SUPER_REVIEW_REOPENED`).
- `backend/src/services/superReview.service.js` (new)
  - `getSuperReviewQueue(user, req)` — every case flagged
    `superOfficerReviewRequired` **with a pending round** the caller can access
    (role + clearance scoped via `buildCaseAccessQuery`, so HIGHLY_CLASSIFIED
    cases outside the Super Officer's clearance are excluded), skipping closed /
    archived cases, sorted oldest request first (FIFO). Items expose
    `superOfficerReviewReason`, `superOfficerReviewRequestedBy`,
    `seniorReviewStatus`, `legalReviewStatus` / `legalReviewRequired`,
    `requestedAt`, `round`, `roundStatus = PENDING`, `eligible` (separation of
    duties + SUPER_ADMIN always eligible) and `isOnCase`.
  - `getSuperReviewContext(caseId, user, req)` — full **read-oriented** surface:
    rounds, latest round, the investigation report summary, read-only Senior
    and Legal review outcomes, a **package summary** (document / evidence /
    forensic counts and completed forensic findings), and **AI advisory
    signals** (`highRiskDocuments`, `documentsWithAnomalies`). Every open is
    audited `SUPER_REVIEW_OPENED`. 404s are raised **before** `.populate` is
    chained.
  - `requestSuperReview` — permission + closed/archived check first, then
    `canModifyCase`; an explicit **meaningful reason (10–3000 chars) is
    required**; sets the flag and opens round N+1 (a second pending request is
    rejected — 400). Audits `SUPER_REVIEW_REQUESTED`.
  - `approveSuperReview` — round → `APPROVED`, case → `APPROVED` (never
    CLOSED/ARCHIVED, never a legal/guilt determination). Optional comment
    (≤ 3000). Audits `SUPER_REVIEW_APPROVED`.
  - `sendBackSuperReview` — round → `SENT_BACK`, case →
    `UNDER_INVESTIGATION`. **Meaningful comment (10–3000 chars) required.**
    Audits `SUPER_REVIEW_SENT_BACK`.
  - `rejectSuperReview` — round → `REJECTED`, case → `REJECTED`. **Meaningful
    reason (10–3000 chars) required.** Audits `SUPER_REVIEW_REJECTED`.
  - **Separation of duties** (`_assertNoSelfDecision`): an officer can never
    decide a super review they requested. `SUPER_ADMIN` is exempt (mirrors
    senior/legal semantics). Reflected in the queue `eligible` flags.
  - **Defense in depth**: permissions, case access, pending-round state,
    closed/archived state, and comment-length rules are all enforced in the
    service (the router middleware enforces permissions too). Every denied
    attempt logs `SUPER_REVIEW_UNAUTHORIZED_ATTEMPT`.
  - **No write-through to other modules**: the service only reads (and opens on
    the case) — the package summary uses `countDocuments` / read-only `find`
    and never touches Document/Evidence/ChainOfCustody records.

### Backend — contracts

- `backend/src/utils/validators.js` — `superReviewCaseIdParamSchema`,
  `superReviewRequestSchema` (reason 10–3000), `superReviewApproveSchema`
  (optional comment ≤ 3000), `superReviewSendBackSchema` (comment 10–3000),
  `superReviewRejectSchema` (reason 10–3000).
- `backend/src/controllers/superReview.controller.js` (new) and
  `backend/src/routes/superReview.routes.js` (new), mounted at
  `/super-reviews` in `backend/src/routes/index.js`:
  - `GET    /super-reviews`                    — queue (`super.review.view`)
  - `GET    /super-reviews/:caseId`            — context (`super.review.view`)
  - `POST   /super-reviews/:caseId/request`    — explicit request (`super.review.request`)
  - `POST   /super-reviews/:caseId/approve`    — (`super.review.approve`)
  - `POST   /super-reviews/:caseId/send-back`  — (`super.review.send_back`)
  - `POST   /super-reviews/:caseId/reject`     — (`super.review.reject`)
  - Every route: `authenticate` + `requirePermission` + `validate`.

### Frontend

- `frontend/src/utils/constants.js` — `PERMISSIONS.SUPER_REVIEW_*`.
- `frontend/src/services/superReview.service.js` (new) — `list`, `getContext`,
  `request`, `approve`, `sendBack`, `reject`.
- `frontend/src/components/cases/SuperReviewPanel.jsx` (new) — CaseDetail
  **Super Review** tab: required/reason banner, read-only Senior and Legal
  result pills, an explicit **Request Higher-Command Review** form (shown only
  when `ctx.canRequest` and no round is pending), a decision card for Super
  Officers (approve with optional note, send-back with required comment, reject
  with required reason), the **package summary** (documents, evidence,
  forensic requests and conclusions, AI high-risk advisory), and the immutable
  round history. Approve requires a confirmation stating it is
  supervisory/command approval only — never a close/archive or legal/guilt
  determination. The panel is permission-gated and the server's `canDecide`
  drives whether decision controls render (separation of duties enforced
  server-side).
- `frontend/src/components/cases/CaseDetail.jsx` — added the "Super Review" tab
  (visible to anyone holding a `super.review.*` permission).
- `frontend/src/pages/dashboards/SuperOfficerDashboard.jsx` — added a dedicated
  **Conditional Super Officer Review Queue** GlassCard (flag-based pending-round
  queue with eligibility flags, FIFO ordering, reason, senior/legal status
  columns, sensitivity and round badge) plus an attention item. The legacy
  workflow cards were left untouched.

## Isolation notes (documented, not changed)

- **No new `CASE_STATUS`.** Super review rides on the existing status model:
  approve → `APPROVED`, send-back → `UNDER_INVESTIGATION`, reject →
  `REJECTED`. The queue keys off the latest round's `PENDING` state, never a
  hidden status.
- **Super review never auto-opens.** The engine/seed-definition defect that
  made Super (Final approval) steps reachable from workflow state alone is
  fixed; nothing else in the legacy engine was changed.
- **Mandatory Senior review untouched** (Part 5). **Legal review untouched**
  (Part 6). **Forensics / evidence / chain-of-custody untouched** (Part 4).
- **Role separation is explicit**: `SUPER_OFFICER` is a higher-level
  investigation command role and is distinct from `SUPER_ADMIN`; Super Officers
  never gain admin powers and admins are still subject to no new rules here.
- **No fake/demo records** for review history or audit events.

## Verification

Backend: `npm test` (18 suites, **660 tests**) — all pass, including the new
`superReview.module.test.js` (42 tests), the updated
`workflow.management.test.js` (51 tests: the flagged request now routes to the
Super approval step and unflagged HIGHLY_CLASSIFIED / precedent cases never
gain a Super step), and no regressions in `constants.test.js` (SUPER_ADMIN
full-grant invariant still holds).

Frontend: production build passes (**0 warnings**).

The new test module covers: permission matrix (SUPER_OFFICER all five /
SENIOR view+request / IO + AUDITOR none / SUPER_ADMIN all), status
transitions, a senior-approved case (never escalated) having **no** Super
requirement, queue scoping + occurrence + FIFO + pending-only + eligible flags
+ SA backlog visibility, context + `SUPER_REVIEW_OPENED` audit + package
summary incl. forensic findings and AI advisory, unauthorized/IDOR/404 paths,
request (Senior and Super happy paths, meaningful-reason requirement, no double
pending, closed/archived block, unauthorized attempt audited), approve (→
`APPROVED` **not** CLOSED and no guilt/verdict field touched, empty comment
allowed, never-escalated and decided-round blocks, separation of duties with
SUPER_ADMIN exemption, SENIOR-no-decide, archived block), send-back (→
`UNDER_INVESTIGATION` + required comment), reject (→ `REJECTED` + required
reason, unauthorized rejection blocked+audited), the full send-back →
resubmission (round 2) → approval E2E cycle, proof that decisions never write to
Document/Evidence/Forensic storage (hashes + chain intact) and that rounds +
audit entries are written for every decision, prior review history stays
intact, and cross-case references are never pulled into the decision surface.