# Part 6 — Conditional Legal Review

## Scope

Part 6 implements **conditional legal review** in DETECTRA. Legal review is
**never automatic**: a case is escalated for legal review only after an
explicit, audited, human request (`legalReviewRequired` + a required reason),
made by an `INVESTIGATION_OFFICER`, `SENIOR_OFFICER`, or `SUPER_OFFICER`
(`legal.review.request`). A `LEGAL_OFFICER` then decides the resulting round:

- **approve** → round `APPROVED`, case → `APPROVED` — an evaluation of the
  package **only**; it never closes, archives, or records a verdict/guilt
  finding,
- **send back** → round `SENT_BACK`, case → `UNDER_INVESTIGATION` for
  correction (a fresh round re-opens on the next submission),
- **reject** → round `REJECTED`, case → `REJECTED` (declined package).

The Part 3/4/5 defect (workflow engine auto-fanning work into legal review from
`sensitivity`, `documentType`, or AI doc-type signals) is fixed: the workflow
`when` gates now respond only to the explicit `flags.requiresLegalReview` flag,
and `engine.js` derives `requiresLegalReview` **only** from
`caseDoc.legalReviewRequired === true`. No new `CASE_STATUS` is added — legal
review is an append-only round on the case, parked inside the existing status
model (the queue keys off the round state, not a guide). No `caseProved` /
AI-conclusion is touched.

## What was added

### Backend — authorization model

- `backend/src/utils/constants.js`
  - New permissions (dot-namespaced, pass `constants.test.js`):
    `legal.review.view`, `legal.review.request`, `legal.review.approve`,
    `legal.review.send_back`, `legal.review.reject`.
  - Grants: `LEGAL_OFFICER` → all five; `INVESTIGATION_OFFICER`,
    `SENIOR_OFFICER`, `SUPER_OFFICER` → `view` + `request` only.
    `AUDITOR`/`COURT_USER`/other roles are **not** granted any.
    `SUPER_ADMIN` receives every permission automatically via `hasPermission`
    (verified by the existing SUPER_ADMIN invariant in `constants.test.js`).
  - New statuses `LEGAL_REVIEW_STATUSES` = `PENDING | APPROVED | SENT_BACK |
    REJECTED` and `LEGAL_REVIEW_STATUS_TRANSITIONS` (a `PENDING` round may
    transition to any of the three terminal states; terminal states are
    immutable).
  - New audit events `LEGAL_REVIEW_REQUESTED`, `LEGAL_REVIEW_OPENED`,
    `LEGAL_REVIEW_APPROVED`, `LEGAL_REVIEW_SENT_BACK`, `LEGAL_REVIEW_REJECTED`
    (category `WORKFLOW_MANAGEMENT`) and `LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT`
    (category `AUTHORIZATION`, severity `HIGH`).

### Backend — data model

- `backend/src/models/Case.js`
  - New `LegalReviewRoundSchema` sub-schema and a `legalReviews[]` field on
    `Case`, alongside new case fields `legalReviewRequired` (Boolean),
    `legalReviewReason`, `legalReviewRequestedBy`. A round stores: `round`
    (1,2,3…), `status`, `requester`, `requestedAt`, `requestReason`, `reviewer`,
    `reviewedAt`, `comment`. Rounds are append-only (`_id: false`) so the full
    decision history is preserved on the case and travels with it under the
    same case-level access controls.

### Backend — engine / workflow isolation (defect fix)

- `backend/src/workflows/engine.js` — `requiresLegalReview` is now
  `Boolean(caseDoc && caseDoc.legalReviewRequired === true)` — derived **only**
  from the explicit human flag. The prior sensitivity / document-type / AI
  triggers are removed. `requiresCourtReview` (COURT_DOCUMENT) and
  `requiresForensicReview` are unchanged (out of scope).
- `backend/src/workflows/seedDefinitions.js` — the three legal-step HIGHLY_
  CLASSIFIED `when` clauses that auto-routed work into legal review are now
  gated on `{ field: 'flags.requiresLegalReview', op: 'eq', value: true }`.

### Backend — services

- `backend/src/services/case.service.js`
  - `getCaseById` serializes `legalReviewRequired`, `legalReviewReason`,
    `legalReviewRequestedBy`, and `legalReviews` (newest first; additive and
    safe against existing assertions), and exposes an access flag
    `canRequestLegalReview`. The legal fields are added to `protectedFields`.
  - `submitInvestigation` re-opens a **fresh legal round** when
    `legalReviewRequired` is set and the last round was `SENT_BACK` (timeline
    `LEGAL_REVIEW_REOPENED`).
- `backend/src/services/legalReview.service.js` (new)
  - `getLegalReviewQueue(user, req)` — every case flagged
    `legalReviewRequired` **with a pending round** the caller can access
    (clearance + role scoped via `buildCaseAccessQuery`), skipping closed /
    archived cases, sorted oldest request first (FIFO). Items expose `round`,
    `roundStatus`, `requestedAt`, `legalReviewReason`, and `eligible`
    (separation of duties + SUPER_ADMIN always eligible).
  - `getLegalReviewContext(caseId, user, req)` — full surface (rounds, latest
    round, `canView`/`canRequest`/`canDecide`) and logs `LEGAL_REVIEW_OPENED`.
    404s are raised **before** `.populate` is chained.
  - `requestLegalReview` — permission + closed/archived check first, then
    `canModifyCase`; an explicit **meaningful reason (10–3000 chars) is
    required**; sets the flag and opens round N+1 (a second pending request is
    rejected — 400). Audits `LEGAL_REVIEW_REQUESTED`.
  - `approveLegalReview` — round → `APPROVED`, case → `APPROVED` + `approvedAt`
    (never CLOSED/ARCHIVED). Optional comment (≤ 3000). Audits
    `LEGAL_REVIEW_APPROVED`.
  - `sendBackLegalReview` — round → `SENT_BACK`, case →
    `UNDER_INVESTIGATION`. **Meaningful comment (10–3000 chars) required.**
    Audits `LEGAL_REVIEW_SENT_BACK`.
  - `rejectLegalReview` — round → `REJECTED`, case → `REJECTED`. **Meaningful
    reason (10–3000 chars) required.** Audits `LEGAL_REVIEW_REJECTED`.
  - **Separation of duties** (`_assertNoSelfDecision`): an officer can never
    decide a legal review they requested. `SUPER_ADMIN` is exempt. Reflected in
    queue `eligible` flags.
  - **Defense in depth**: permissions, case access, pending-round state,
    closed/archived state, and comment-length rules are all enforced in the
    service (the router middleware enforces permissions too). Every denied
    attempt logs `LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT`.

### Backend — contracts

- `backend/src/utils/validators.js` — `legalReviewCaseIdParamSchema`,
  `legalReviewRequestSchema` (reason 10–3000), `legalReviewApproveSchema`
  (optional comment ≤ 3000), `legalReviewSendBackSchema` (comment 10–3000),
  `legalReviewRejectSchema` (reason 10–3000).
- `backend/src/controllers/legalReview.controller.js` (new) and
  `backend/src/routes/legalReview.routes.js` (new), mounted at
  `/legal-reviews` in `backend/src/routes/index.js` (after `/senior-reviews`):
  - `GET    /legal-reviews`                      — queue (`legal.review.view`)
  - `GET    /legal-reviews/:caseId`              — context (`legal.review.view`)
  - `POST   /legal-reviews/:caseId/request`      — explicit request (`legal.review.request`)
  - `POST   /legal-reviews/:caseId/approve`      — (`legal.review.approve`)
  - `POST   /legal-reviews/:caseId/send-back`    — (`legal.review.send_back`)
  - `POST   /legal-reviews/:caseId/reject`       — (`legal.review.reject`)
  - Every route: `authenticate` + `requirePermission` + `validate`.

### Frontend

- `frontend/src/utils/constants.js` — `PERMISSIONS.LEGAL_REVIEW_*`.
- `frontend/src/services/legalReview.service.js` (new) — `list`, `getContext`,
  `request`, `approve`, `sendBack`, `reject`.
- `frontend/src/components/cases/LegalReviewPanel.jsx` (new) — CaseDetail
  **Legal Review** tab: requested/reason banner, an explicit **Request
  Conditional Legal Review** form (shown only when `ctx.canRequest` and no
  round is pending), a decision card for legal officers (approve with optional
  note, send-back with required comment, reject with required reason), and the
  immutable round history. Approve requires a confirmation stating it is an
  evaluation of the package only — never a close/archive or guilt finding. The
  panel is permission-gated and the server's `canDecide` drives whether decision
  controls render (separation of duties enforced server-side).
- `frontend/src/components/cases/CaseDetail.jsx` — added the "Legal Review"
  tab (visible to anyone holding a `legal.review.*` permission).
- `frontend/src/pages/dashboards/LegalOfficerDashboard.jsx` — added a dedicated
  **Conditional Legal Review Queue** GlassCard (flag-based pending-round queue
  with eligibility flags, FIFO ordering, reason, and round badge) plus an
  attention item. The legacy "Legal Review Queue" card was **left untouched** —
  it is the separate legacy workflow queue, not this module.

## Isolation notes (documented, not changed)

- **No new `CASE_STATUS`.** Legal review rides on the existing status model:
  approve → `APPROVED`, send-back → `UNDER_INVESTIGATION`, reject → `REJECTED`.
  The queue keys off the latest round's `PENDING` state, never a hidden status.
- **Legal review never auto-opens.** The engine and seed-definition defects that
  fanned work into legal review from sensitivity / document type / AI signals
  are fixed; nothing else in the legacy engine was changed.
- **Super, forensic and workflow paths untouched.** Part 4 forensics and the
  legacy workflow "Legal Review Queue" card are unchanged.
- **No fake/demo records** for review history or audit events.

## Verification

Backend: `npm test` (17 suites, **615 tests**) — all pass, including the new
`legalReview.module.test.js` (33 tests), the updated
`workflow.management.test.js` (48 tests: the flagged request now routes to legal
review and the unflagged HIGHLY_CLASSIFIED / COURT_DOCUMENT cases no longer do),
and no regressions in `constants.test.js` (SUPER_ADMIN full-grant invariant
still holds).

Frontend: `GENERATE_SOURCEMAP=false CI=true npm run build` — production build
passes (0 warnings).

The new test module covers: permission matrix (LEGAL_OFFICER all five / IO,
SENIOR, SUPER view+request / AUDITOR none / SUPER_ADMIN all), status
transitions, queue scoping + membership + FIFO + pending-only + eligible flags,
context + `LEGAL_REVIEW_OPENED` audit, request (IO and SENIOR happy paths,
meaningful-reason requirement, no double pending, closed/archived block,
unauthorized attempt audited), approve (→ `APPROVED` **not** CLOSED, empty
comment allowed, decided-round and not-requested blocks, separation of duties
with SUPER_ADMIN exemption, archived block), send-back (→
`UNDER_INVESTIGATION` + required comment), reject (→ `REJECTED` + required
reason), IDOR/missing case 404, and the full send-back → resubmission (round 2)
→ approval E2E cycle. The legacy regression tests confirm no AI/database/case
hash is altered by legal review and the Document/Evidence services are never
touched.