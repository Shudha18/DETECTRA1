# Part 9 — Case Closure, Archival & Controlled Reopen

## Scope

Part 9 implements the **end-of-lifecycle** stage of DETECTRA: the authorized,
audited **final decision to close a case**, **non-destructive archival** of a
closed case, and a **controlled reopen** that reverses a final decision. It
introduces the third explicit role-separation guardrail of the investigation
pipeline:

> **Closing a case is an authorized human final decision, not a status flip.**

A case can only be closed when the investigation report, senior review and any
conditional legal / super / court reviews are satisfied and no forensic
examination request is outstanding. The closure gate never auto-approves
anything: it verifies that a human has completed the upstream work and records
**who** made the final decision, **when**, and **why**.

And:

> **Archival is non-destructive and CLOSED-first.**

A case must already be CLOSED before it can be archived. Archival preserves all
records, timeline entries, audit events, evidence and legal-hold data; it only
removes the case from the search index and marks the lifecycle terminal.

And:

> **Reopening is a senior/command action, not a way around the gate.**

Only `SUPER_ADMIN`, `SENIOR_OFFICER` and `SUPER_OFFICER` may reopen, only for
`CLOSED | ARCHIVED | REJECTED | ON_HOLD` cases, only with a recorded reason, and
subject to the same separation-of-duties rule as closure.

**Design decision — no `RESOLVED` status was added.** The substantive
conclusion of an investigation (e.g. `APPROVED`) is already represented by the
existing review lifecycle. Closure is a *lifecycle* transition, not a new
disposition. Introducing `RESOLVED` would duplicate `APPROVED` and fracture the
status machine; instead, the final decision is recorded in dedicated
`closureReason` / `closedBy` / `closedAt` fields plus the audit trail. There is
no separate "resolved" state, no verdict, and no guilt determination anywhere in
this module.

## Important details kept intact

- **Parts 2–8 are untouched.** Case creation/ownership, the investigation stage,
  conditional forensic, senior, legal, super and court workflows all behave
  exactly as before. The closure gate *reads* their end states; it never writes
  to them.
- **Legal hold does not block closure/archival.** A legal hold is a retention
  guarantee, not a lifecycle gate. Closing or archiving a case under hold keeps
  every record; only destructive `softDelete` remains blocked while a hold is
  active. The readiness report surfaces the hold as an **informational** row.
- **`SUPER_ADMIN` retains the invariant override** and is exempt from the
  separation-of-duties rule.
- **Final decision authority is human-only.** The gate never creates a forensic
  request, never writes a review, never declares a verdict, and never closes a
  case on its own.

## What was added

### Backend — authorization & constants

- `backend/src/utils/constants.js`
  - Reuses the existing dot-namespaced permissions: `cases.close`
    (SENIOR_OFFICER, SUPER_OFFICER, SUPER_ADMIN), `cases.archive`
    (SUPER_ADMIN only), `cases.status` (reopen authority) and `cases.delete`.
  - New audit events `CASE_CLOSED`, `CASE_ARCHIVED`, `CASE_REOPENED`,
    `CASE_CLOSURE_BLOCKED` and `CASE_ARCHIVE_BLOCKED`, all category
    `CASE_MANAGEMENT` and severity `MEDIUM`.
  - Blocked closure/archival attempts are logged with `result: 'FAILURE'`
    (reason `insufficient_permissions`, `missing_reason`, `invalid_status`,
    `requirements_not_met`, `not_closed`, `already_archived` or
    `conflict_of_interest`) so refusals are as auditable as successes.

- `backend/src/models/Case.js` — new fields `closedBy`, `closureReason`,
  `archivedBy`, `archiveReason` (joining the existing `closedAt`, `archivedAt`,
  `closingSummary`, `legalHold` fields). All are `ref: 'User'` where they hold a
  user reference.

- `backend/src/utils/validators.js` and `backend/src/routes/case.routes.js`
  - `caseCloseSchema` — `closureReason` required, 10–3000 chars;
    `closingSummary` optional.
  - `caseArchiveSchema` — `reason` required, 5–1000 chars.
  - `caseReopenSchema` — `reason` required, 5–1000 chars.
  - Wired onto `POST /cases/:id/close`, `POST /cases/:id/archive` and
    `POST /cases/:id/reopen`.
  - `backend/src/controllers/case.controller.js` passes
    `{ closureReason, closingSummary }` to `closeCase` and `req.body.reason` to
    `archiveCase` / `reopenCase`.
  - `backend/src/middleware/errorHandler.js` forwards `err.code` and
    `err.blockers` to the client so structured blocker lists reach the UI.

### Backend — the closure readiness gate

- `backend/src/services/case.service.js` — `_evaluateClosureReadiness(caseDoc)`
  builds a deterministic report consumed by closure, archival and the detail
  serializer:

  ```js
  { checks: [{ key, label, ok, blocking, reason }], blockers: [{ key, reason }], blocked }
  ```

  - **Blocking checks**: `INVESTIGATION_REPORT` (submitted with a finalized
    summary), `SENIOR_REVIEW` (latest round `APPROVED`), `LEGAL_REVIEW` /
    `SUPER_REVIEW` (only when `legalReviewRequired` /
    `superOfficerReviewRequired`, latest round `APPROVED`), `COURT_REVIEW` (only
    when `courtReviewRequired`, latest round `COMPLETED`) and `FORENSIC` (no
    request in a status other than `COMPLETED`).
  - **Informational checks** (`blocking: false`, never block): `FINAL_DECISION`
    (a human must record it) and `LEGAL_HOLD` (retention warning only).
  - The forensic query runs only when the model is wired **and** a live database
    connection exists (`isDBConnected()` from `../config/db`); without a live DB
    the final `save()` still fails loudly, so a skipped check cannot silently
    mask a real problem.
  - `blockedError(code, message, blockers)` produces a `400` with
    `{ code, blockers }`; `_logBlocked(...)` records the failed attempt.

### Backend — closure, archival & reopen

- `closeCase(caseId, user, req, { closureReason, closingSummary })`
  - Requires `cases.close`, case access, a 10+ character reason, and a legal
    transition to `CLOSED` (`CASE_STATUS_TRANSITIONS`).
  - Runs the readiness gate; a blocked attempt is audited
    (`CASE_CLOSURE_BLOCKED`) and rejected with the structured blocker list.
  - Separation of duties (mirrors senior review): the closer may not be the case
    `createdBy` or the investigation report `submittedBy`, unless `SUPER_ADMIN`.
  - On success sets `status = CLOSED`, `closedAt`, `closedBy`, `closureReason`,
    clears `archivedAt`, optionally records `closingSummary`, appends a
    `CASE_CLOSED` timeline entry, logs `CASE_CLOSED`, and returns the serialized
    case.

- `archiveCase(caseId, user, req, reason)`
  - Requires `cases.archive` (SUPER_ADMIN only), case access, a 5+ character
    reason, not-already-ARCHIVED, and **`status === CLOSED`**.
  - On success sets `status = ARCHIVED`, `archivedAt`, `archivedBy`,
    `archiveReason`, appends a `CASE_ARCHIVED` timeline entry, **removes the case
    from the search index (fire-and-forget, non-destructive)**, logs
    `CASE_ARCHIVED`, and returns the serialized case. Records, timeline, audit
    and legal-hold data are preserved.

- `reopenCase(caseId, user, req, reason)`
  - Requires `cases.status`, case access, a 5+ character reason, and one of
    `SUPER_ADMIN | SENIOR_OFFICER | SUPER_OFFICER`.
  - Allowed only from `CLOSED | ARCHIVED | REJECTED | ON_HOLD`.
  - Separation of duties: the reopener may not be the creator or the
    investigation submitter, unless `SUPER_ADMIN`.
  - On success sets `status = OPEN`, clears `closedAt`, clears `archivedAt` when
    reopening from `ARCHIVED` (fixing a prior dead-code bug), appends a
    `CASE_REOPENED` timeline entry, and logs `CASE_REOPENED`.

### Backend — no bypass via the generic update path

- `updateCase`'s status branch now treats `CLOSED` and `ARCHIVED` as gated
  destinations. Requesting them through the generic `PUT /cases/:id` path now
  enforces the same `cases.close` / `cases.archive` permissions, requires
  `closureReason` (10+) or `archiveReason` (5+), applies the full closure
  readiness gate for `CLOSED`, and requires `CLOSED` before `ARCHIVED`.
  Reopening through the same path clears the lifecycle timestamps. Direct API
  manipulation therefore cannot bypass the review / final-decision checks.

### Backend — serialization

- `getCaseById` populates `closedBy` and `archivedBy` (name/email/role/
  department) and serializes `closedBy`, `closureReason`, `archivedBy`,
  `archiveReason`, the legal-hold fields and the computed `closureReadiness`
  report. The `access` block gains `canReopen` and tightens `canArchive` to
  `cases.archive && status === CLOSED` (plus case access), while `canClose`
  remains permission + access based.

### Backend tests

- `backend/__tests__/case.closure.test.js` — **46 tests** covering: premature
  closure blocked with structured `CASE_CLOSURE_BLOCKED` errors (missing report,
  pending/rejected reviews, conditional legal/super/court reviews, outstanding
  forensic requests, missing reason, illegal status), audit logging of blocked
  attempts, 404/403 handling, separation of duties and reopen authority,
  successful closure with serialized readiness, CLOSED-first archival with
  `CASE_ARCHIVE_BLOCKED` refusal, reopen rules and the `archivedAt` regression,
  the generic-update-path bypass guard, and legal-hold preservation.
- `backend/__tests__/case.management.test.js` — updated closure/archival/reopen
  coverage (ForensicExaminationRequest model mocked).
- Full backend suite: **20 suites / 741 tests green**, no regressions to
  Parts 2–8.

### Frontend

- `frontend/src/utils/constants.js` — adds `CASES_STATUS`, `CASES_CLOSE`,
  `CASES_ARCHIVE` and `CASES_DELETE` permission constants.
- `frontend/src/services/case.service.js` — `close(id, data)` now posts the full
  payload (`{ closureReason, closingSummary }`) and `reopen(id, reason)` posts
  `{ reason }`, matching the backend contract.
- `frontend/src/components/cases/CaseDetail.jsx`
  - A **Closure Readiness** card in the Overview tab renders every check
    (✓ met / ✕ blocked) from `closureReadiness.checks`, with a "ready to be
    closed" confirmation when `blocked` is false.
  - The **Close Case** modal requires a closure reason (submit disabled below 10
    characters), keeps the optional closing summary, and shows the blocker list
    when the case is not yet closeable.
  - The **Archive** modal requires a reason (submit disabled below 5
    characters) and explains the CLOSED-first, audited rule.
  - A new **Reopen** modal requires a reason (submit disabled below 5
    characters) and is gated by `access.canReopen`; the old inline reopen
    call (which posted no reason) is removed.
  - The Details column shows Closed At / Closed By and Archived At / Archived By.
- Frontend production build passes (`CI=true npx react-scripts build`).

## Security properties

1. **Authorized final decision** — closure requires `cases.close`; archival
   requires the SUPER_ADMIN-only `cases.archive`; reopen requires senior/command
   authority plus `cases.status`.
2. **Gate cannot be bypassed** — the closure readiness gate is applied on the
   dedicated close endpoint *and* on the generic status-update path; a missing
   reason or unmet requirement is rejected with a structured `blockers` list.
3. **Separation of duties** — the closing/reopening officer cannot be the case
   creator or the investigation submitter (SUPER_ADMIN exempt), mirroring senior
   review.
4. **Non-destructive archival** — only the search index entry is removed;
   records, timeline, audit trail, evidence and legal-hold data are preserved.
5. **Legal hold is respected** — closure/archival preserve held records;
   destructive delete remains blocked while a hold is active.
6. **Everything is auditable** — successful closures/archivals/reopens and every
   blocked attempt are audit-logged with a reason.
7. **No verdict, no `RESOLVED`** — no state or code path declares guilt or
   introduces a duplicate resolved disposition.

## Files touched

- `backend/src/utils/constants.js`
- `backend/src/utils/validators.js`
- `backend/src/models/Case.js`
- `backend/src/services/case.service.js`
- `backend/src/controllers/case.controller.js`
- `backend/src/routes/case.routes.js`
- `backend/src/middleware/errorHandler.js`
- `backend/__tests__/case.closure.test.js`
- `backend/__tests__/case.management.test.js`
- `frontend/src/utils/constants.js`
- `frontend/src/services/case.service.js`
- `frontend/src/components/cases/CaseDetail.jsx`
