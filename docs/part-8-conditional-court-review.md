# Part 8 — Conditional Court User Review & Controlled Court-Side Access

## Scope

Part 8 implements **conditional court user review** and **controlled court-side
access** in DETECTRA. It introduces the second explicit **role-separation
guardrail** of the investigation pipeline:

> **COURT_USER is a controlled court-side access/review role — not an
> investigation approver.**

A COURT_USER reviews a read-only, sealed package summary that is surfaced to
them **only** when a case is explicitly flagged for court review. They cannot
modify evidence, documents, the chain of custody, case status, or declare
guilt. They record a court-side response and complete the round; completion
**never closes or archives the case** and is not a verdict or guilt
determination.

And:

> **Court review is conditional and is not mandatory for every case.**

A court review round exists **only** when it is explicitly requested by an
authorized officer with a meaningful reason (`courtReviewRequired: true` +
reason) for an actual court-related requirement — a court referral, filing,
authorized legal process, or authorized court review of the package. It is
**never** triggered automatically by sensitivity, document type
(`COURT_DOCUMENT`), or AI signals. A case that completed Senior, Legal, and/or
Super review without such a request does **not** require court review.

Seperation of duties is preserved end-to-end:

- Officers who **request** court review (Investigation / Senior / Legal / Super
  Officer) hold `view` + `request` + `assign` but **never** `respond`.
- Only the **assigned COURT_USER** (with the `counterpart` `respond`
  permission) records the response and completes the round.
- **SUPER_ADMIN** retains the invariant override: it can act for any role and
  can respond/complete a court review round on behalf of the court side.

A completed court review round does **not** close or archive the case, does not
create a new case status, and is **not** a legal finding or verdict. There is no
external court API integration — this is an internal, guarded workflow surface.

## Important details kept intact

- **Parts 3, 5, 6 and 7 reviews remain untouched** — Senior, Legal and
  Super officers act as before. Their statuses are surfaced read-only inside
  the court panel so the court side sees prior review decisions (Senior review,
  Legal review, Super review) without re-deciding them.
- **Part 4 forensics, evidence and chain-of-custody are untouched.** The court
  panel is read/review oriented: it never writes to Document, Evidence, or
  ChainOfCustody records. Hashes and the chain stay intact (regression-tested).
- **HIGHLY_CLASSIFIED never auto-requests court review.** Sensitivity controls
  *access* (clearance); explicit, audited request controls *court review*.
- **The workflow engine no longer routes work to COURT_USER by default.** Court
  steps are `when`-gated on `flags.requiresCourtReview`, which is derived only
  from `caseDoc.courtReviewRequired === true`.

## What was added

### Backend — authorization model

- `backend/src/utils/constants.js`
  - New dot-namespaced permissions: `court.review.view`,
    `court.review.request`, `court.review.assign`, `court.review.respond`.
  - Grants:
    - `SUPER_ADMIN` → every permission automatically (existing invariant
      still holds).
    - `COURT_USER` → `view` + `respond` **only**. It is not granted `request`
      or `assign`, and receives no workflow decision, evidence, audit, or
      modify permissions — it stays a read/review role.
    - `INVESTIGATION_OFFICER`, `SENIOR_OFFICER`, `SUPER_OFFICER` and
      `LEGAL_OFFICER` → `view` + `request` + `assign` (request and control, but
      never decide on the court side).
    - `AUDITOR`, `FORENSIC_OFFICER` and every other role → none.
  - New `COURT_REVIEW_STATUSES` = `REQUESTED | ASSIGNED | ACCESSED |
    RESPONSE_RECORDED | COMPLETED` and a strict linear
    `COURT_REVIEW_STATUS_TRANSITIONS` map (each status has exactly one legal
    successor; `COMPLETED` is terminal and immutable).
  - New audit events `COURT_REVIEW_REQUESTED`, `COURT_REVIEW_ASSIGNED`,
    `COURT_REVIEW_ACCESSED`, `COURT_REVIEW_RESPONSE_RECORDED`,
    `COURT_REVIEW_COMPLETED` (category `WORKFLOW_MANAGEMENT`) and
    `COURT_REVIEW_UNAUTHORIZED_ATTEMPT` (category `AUTHORIZATION`,
    severity `HIGH`). Every lifecycle transition (including round ACCESS) is
    audit-logged.

- `backend/src/models/Case.js` — new immutable fields
  `courtReviewRequired`, `courtReviewReason`, `courtReviewRequestedBy` and
  `courtReviews[]` (rounds stored newest-first at serialization).

- `backend/src/utils/caseAccess.js` — `COURT_USER` case-scoping: within a court
  review assignment, access is limited to (a) an active round assigned to the
  user (scoped read) or (b) cases that are APPROVED / CLOSED / ARCHIVED and
  within the user's NORMAL clearance (the court reference scope). This is the
  same effective scope the court dashboard relies on, with the assigned-round
  read surface added for the active review.

- `backend/src/services/case.service.js` — `getCaseById` serialization adds the
  read-only court fields (`courtReviewRequired`, `courtReviewReason`,
  `courtReviewRequestedBy`, `courtReviews[]`) and the `access` flags
  `canRequestCourtReview`, `canRespondCourtReview`. COURT_USER case list
  filtering continues to obey status + clearance scope.

- `backend/src/services/courtReview.service.js` — the court review service:
  - `getCourtReviewQueue(user, req)` — list of court review rounds visible to
    the caller's role (+ case metadata).
  - `getCourtReviewContext(caseId, user, req)` — serialized context with the
    sealed read-only package summary (document count, evidence count, forensic
    requests, AI advisory), the Investigation report summary, Senior/Legal/Super
    review statuses, round history, and role-aware `canRequest` / `canAssign` /
    `canRespond` flags.
  - `requestCourtReview(caseId, user, req, body)` — opens the first round
    (`REQUESTED`); requires the `court.review.request` grant and a meaningful
    reason; rejects duplicates and closed/archived cases.
  - `assignCourtReview(caseId, user, req, body)` — `REQUESTED → ASSIGNED` to a
    `COURT_USER`.
  - `respondCourtReview(caseId, user, req, body)` — `ACCESSED →
    RESPONSE_RECORDED`.
  - `completeCourtReview(caseId, user, req)` — `RESPONSE_RECORDED →
    COMPLETED`, revokes the assigned court user's scoped access. Never touches
    case status.
  - Round-state-aware authorization so `canRespond` is assignment-scoped (a
    requester/assigner cannot respond) and `canRequest` requires no active
    round; `canAssign` requires a `REQUESTED` round. `SUPER_ADMIN` is allowed
    to act as described above.
  - `_loadAssignedRoundCase` evaluates, in order: unassigned round → 400,
    round assigned to someone else → 403, round in the wrong state → 400 —
    giving correct request/assign/respond semantics.

- `backend/src/controllers/courtReview.controller.js` and
  `backend/src/routes/courtReview.routes.js` — routes mounted at
  `/api/v1/court-reviews` (registerd in `routes/index.js`):
  - `GET /court-reviews`  → `court.review.view`
  - `GET /court-reviews/:caseId` → `court.review.view` (returns the sealed,
    read-only planning context)
  - `POST /court-reviews/:caseId/request` → `court.review.request`
  - `POST /court-reviews/:caseId/assign` → `court.review.assign`
  - `POST /court-reviews/:caseId/respond` → `court.review.respond`
  - `POST /court-reviews/:caseId/complete` → `court.review.respond`
  - Validation schemas in `backend/src/utils/validators.js`
    (`courtReviewRequestSchema`, `courtReviewAssignSchema`,
    `courtReviewRespondSchema`, `courtReviewCompleteSchema`,
    `courtReviewCaseIdParamSchema`).

- `backend/src/workflows/engine.js` — `flags.requiresCourtReview` is derived
  **only** from `caseDoc.courtReviewRequired === true`, and the corresponding
  workflow steps are `when`-gated on that flag. The workflow engine therefore
  no longer routes every case toward a court stage; a court step is only
  reachable for an explicitly flagged case.

- `backend/src/workflows/seedDefinitions.js` — the `DOCUMENT_LEGAL_OR_COURT`
  definition's court step is conditional on `flags.requiresCourtReview`, so the
  legacy "Court (Legal review)" step is no longer mandatory-by-default.

### Backend tests

- `backend/__tests__/courtReview.module.test.js` — 33 tests covering the full
  lifecycle (`REQUESTED → ASSIGNED → ACCESSED → RESPONSE_RECORDED →
  COMPLETED`), request/assign/respond permission gates, round-state semantics,
  separation of duties, SUPER_ADMIN override, case-status invariant (completion
  does not close/archive), audit events, and the conditional
  (never-auto-trigger) invariant.
- Full backend suite: 19 suites / 693 tests green, no regressions to Parts 2–7.

### Frontend

- `frontend/src/utils/constants.js` — adds `COURT_REVIEW_VIEW`,
  `COURT_REVIEW_REQUEST`, `COURT_REVIEW_ASSIGN`, `COURT_REVIEW_RESPOND`
  permission constants.
- `frontend/src/services/courtReview.service.js` — axios service mirroring the
  `superReview.service.js` pattern: `list`, `getContext`, `request`, `assign`,
  `respond`, `complete`.
- `frontend/src/components/cases/CourtReviewPanel.jsx` — the Court Review panel:
  - Explains the conditional rule and that COURT_USER is a controlled
    read/review role, **not** an investigation approver.
  - Shows the request banner, request form (only when the caller holds
    `canRequest` and no round is active), assign form (only on a `REQUESTED`
    round, dropdown limited to `COURT_USER` accounts), and respond/complete
    forms (only for the assigned court reviewer on `ACCESSED` /
    `RESPONSE_RECORDED` rounds).
  - Surfaces the sealed read-only package summary, the Investigation report
    summary, prior review statuses, forensic request results, AI advisory
    counts (clearly labeled advisory-only) and the immutable round history.
  - Completion copy makes explicit: never closes or archives the case, not a
    guilt or verdict determination.
- `frontend/src/components/cases/CaseDetail.jsx` — adds a **Court Review** tab
  behind a `hasAnyPermission([...COURT_REVIEW_*])` gate.
- `frontend/src/components/cases/LegalReviewPanel.jsx` — a read-only
  **Legal → Court handoff** banner: when a Legal Officer (who holds
  request/assign) opens the Legal Review panel, they see whether conditional
  court review is required, the latest round status, reason, and a pointer to
  the Court Review tab.
- `frontend/src/pages/dashboards/CourtUserDashboard.jsx` — adds a
  **Court Review Queue — Controlled Access** section that lists real rounds from
  `/court-reviews`, an "Active Court Reviews" stat tile, and Surfaced via the
  standard `loadData` refresh. COURT_USER sees only the rounds within their
  scope; the read-only nature and clearances remain enforced by the backend.
- Frontend production build passes (`CI=true npx react-scripts build`).

## Security properties

1. **Conditional trigger** — court review is opened only by an explicit,
   audited, meaningfully-reasoned request from an authorized officer. No
   sensitivity level, document type, or AI signal auto-creates a round.
2. **Controlled role** — `COURT_USER` receives no workflow decision, evidence,
   audit, request, or assign permissions. The backend enforces the grant set;
   the frontend never bypasses it.
3. **Scoped access** — during an active assignment the court user's case access
   is tied to the assigned round; otherwise it reverts to the standard
   APPROVED / CLOSED / ARCHIVED + NORMAL-clearance court reference scope.
4. **Separation of duties** — requester/assigner roles never respond; only the
   assigned COURT_USER (or SUPER_ADMIN acting for any role) records a response
   and completes the round.
5. **Case status invariant** — completion does not close or archive the case
   and is not a verdict or guilt determination.
6. **No external integration** — this is internal workflow only; there is no
   external court API.

## Files touched

- `backend/src/utils/constants.js`
- `backend/src/utils/validators.js`
- `backend/src/utils/caseAccess.js`
- `backend/src/models/Case.js`
- `backend/src/services/case.service.js`
- `backend/src/services/courtReview.service.js`
- `backend/src/controllers/courtReview.controller.js`
- `backend/src/routes/courtReview.routes.js`
- `backend/src/routes/index.js`
- `backend/src/workflows/engine.js`
- `backend/src/workflows/seedDefinitions.js`
- `backend/__tests__/courtReview.module.test.js`
- `frontend/src/utils/constants.js`
- `frontend/src/services/courtReview.service.js`
- `frontend/src/components/cases/CourtReviewPanel.jsx`
- `frontend/src/components/cases/CaseDetail.jsx`
- `frontend/src/components/cases/LegalReviewPanel.jsx`
- `frontend/src/pages/dashboards/CourtUserDashboard.jsx`