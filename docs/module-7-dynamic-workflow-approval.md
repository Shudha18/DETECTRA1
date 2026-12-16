# Module 7 — Dynamic Multi-Level Workflow & Approval Engine

**Status: COMPLETE** — backend green (297/297 tests, 9 suites; the 43-test workflow suite is new), frontend clean production build, and a 33-check live HTTP smoke (`backend/smoke.workflow.js`) verified against the running API + MongoDB Atlas.

## 1. Scope

Module 7 adds a config-driven, role-gated, auditable approval engine over every domain entity that needs one (documents, evidence, and cases):

- **Versioned, condition-based workflow definitions** seeded on first use per entity type and editable at runtime by admins through the API.
- **Automatic definition resolution** at start time from the entity's own fields plus case and AI context (never a hard-coded chain).
- **Server-enforced status lifecycle** (`NOT_STARTED → IN_PROGRESS → WAITING_APPROVAL → APPROVED/REJECTED`, SEND_BACK/CORRECTION, CANCELLED) — the client can never set status.
- **Runtime enforcement flags** snapshotted per instance: separation of duties (`preventCreatorApproval`, `preventSameRoleSequential`), `allowSelfApproval`, `delegationAllowed`.
- **Auditable, expiring delegation** with entity/action scope: a delegate covers a step the delegator is authorized for, is recorded as `delegatedFrom`, and loses coverage instantly on revoke or expiry.
- **Immutable history** — a chronological record of every action (actor, role, from/to status, notes, reason, `delegatedFrom`, timestamp) that is never mutated once written.
- **Security posture:** every action is gated by (1) role permission for the action type, (2) case access ACL + sensitivity clearance, (3) the step's assignee, (4) status transition rules, (5) separation-of-duties/self-approval checks, and (6) delegation scope. Expert roles (FORENSIC/LEGAL/COURT) match their own step role exactly; line officers cover the command chain below them; `SUPER_ADMIN` is exempt from self-approval constraints (ultimate authority).

## 2. Architecture

```
React (frontend) ──> Node/Express (backend, /api/v1/workflow)
                        │  auth · RBAC · case ACL · sensitivity clearance
                        │  WorkflowDefinition (versioned, condition-based)
                        │  WorkflowInstance  (snapshot of def + steps + flags)
                        │  WorkflowDelegation (entity/action-scoped, expiring)
                        │  engine.js  ── resolveDefinition → instantiateSteps
                        │              → roleCanAct → deriveStatus → transitions
                        │  audit log (every action, reject, delegate, revoke)
                        └── entity modules (documents / evidence / cases)
```

- Definitions are **descriptive, not code**: changing approval policy is an API `PUT`, and already-running instances are immune because they snapshot the definition version + steps at start.
- The engine never trusts input status flow: the `currentStep` and allowed-from/to statuses are recomputed server-side from the persisted state.

## 3. Backend Implementation (`backend/`)

### 3.1 Files

| File | Purpose |
| --- | --- |
| `src/models/WorkflowDefinition.js` | Versioned definitions: `key`, `entityType`, `priority`, `conditions` (all/any over context), ordered `steps[]`, `version`, `isActive`, `flags` (SoD/self-approval/delegation). |
| `src/models/WorkflowInstance.js` | Runtime record: immutable `definitionKey/Version` + `steps[]` snapshot, enforcement `flags`, `status`, `currentStepNumber`, `history[]`, `finalDecision`, `isActive`. Indexed for list/pending queries. |
| `src/models/WorkflowDelegation.js` | Delegation record: `fromUser`, `toUser`, entity scope, `actions[]`, `expiresAt`, soft-revoke (`isActive`/`revokedAt`). |
| `src/workflows/engine.js` | Pure decision helpers: `resolveDefinition`, `evaluateConditions`, `instantiateSteps` (applies per-step `when`, normalizes actions), `roleCanAct`, `deriveStatusFromCurrentStep`, `stepRequiresApprovalType`, `WORKFLOW_STATUS_TRANSITIONS`. |
| `src/workflows/seedDefinitions.js` | Nine seeded descriptors (see §3.2) with selectable context. |
| `src/services/workflow.service.js` | `startWorkflow` (resolve → select → snapshot → create), `performAction` (SUBMIT/APPROVE/REJECT/SEND_BACK/CORRECTION/RESUBMIT/REQUEST_CORRECTION/FORWARD/CANCEL), `getInstance(Id/ByEntity)`/`listInstances`/`listPending`/`getHistory`, definition CRUD, `delegateWorkflow`/`revokeDelegation`/`listDelegations`, `_actionsForActor`, `_isActorForStep`, `_findDelegation`, serialization. |
| `src/controllers/workflow.controller.js` | Thin handlers; every route authenticates then delegates to the service (envelope `{success,message,data}`; `start`/`delegate` → 201). |
| `src/routes/workflow.routes.js` | Route table (§3.4). |
| `src/utils/validators.js` | `workflowStartSchema`, `workflowActionSchema`, `workflowDefinition{Create,Update,Param}Schema`, `workflowDelegateSchema`, `workflowInstanceParamSchema`, `workflowDelegationParamSchema`. |
| `src/utils/constants.js` | `WORKFLOW_STATUSES`, `WORKFLOW_STATUS_TRANSITIONS`, `WORKFLOW_STEP_TYPES/STATUSES`, `ACTION_TYPES`, `ACTION_PERMISSIONS`, `CLEARANCE_BY_ROLE`, workflow audit events (`WORKFLOW_STARTED/ACTION/REJECTED/SENT_BACK/CORRECTION_REQUIRED/DELEGATED/REVOKED/COMPLETED/CANCELLED`). |
| `__tests__/workflow.management.test.js` | 43-test suite (see §6.1). |
| `smoke.workflow.js` | Live HTTP smoke against the running backend (see §6.3). |

### 3.2 Seeded definitions

Definitions are seeded on first use per entity type, then editable via the API. Selection context usable in `conditions` and per-step `when`: `entityType`, `case.type/sensitivity/status/priority`, `flags.requiresForensicReview/requiresLegalReview/requiresCourtReview/approvalLevel`, `document.type/sensitivity`, `evidence.type`, and AI signals (`ai.overallRisk`, `ai.anomalyRiskLevel`, `ai.similarityScore`, `ai.qualityScore`, `ai.exactDuplicate`, `ai.hasAnomaly`).

| Key | Entity | Priority | Routing rule (essence) |
| --- | --- | --- | --- |
| `DOCUMENT_STANDARD` | DOCUMENT | 10 | no forensic/legal flag, case sensitivity ≤ CONFIDENTIAL |
| `DOCUMENT_HIGH_SENSITIVITY` | DOCUMENT | 60 | case sensitivity = HIGHLY_CLASSIFIED |
| `DOCUMENT_AI_HIGH_RISK` | DOCUMENT | 80 | `ai.overallRisk` = HIGH → forensic FORWARD path |
| `DOCUMENT_LEGAL_OR_COURT` | DOCUMENT | 70 | `requiresLegalReview`, no forensic; optional court step via `when` |
| `EVIDENCE_STANDARD` | EVIDENCE | 10 | no forensic flag, case sensitivity ≤ CONFIDENTIAL |
| `EVIDENCE_FORENSIC` | EVIDENCE | 80 | `requiresForensicReview` (e.g. DEVICE_IMAGE) → FORENSIC_OFFICER **FORWARD** step |
| `EVIDENCE_HIGH_SENSITIVITY` | EVIDENCE | 60 | case sensitivity HIGHLY_CLASSIFIED |
| `CASE_STANDARD` | CASE | 10 | any case |
| `CASE_HIGH_SENSITIVITY` | CASE | 60 | case sensitivity HIGHLY_CLASSIFIED |

Example steps (`EVIDENCE_FORENSIC`): 1 *Submit* (CREATOR, SUBMIT) → 2 *Forensic review* (FORENSIC_OFFICER, **FORWARD**) → 3 *Senior review* (SENIOR_OFFICER, APPROVE) → 4 *Final approval* (SUPER_OFFICER, APPROVE). Conditional steps (e.g. `COURT_REVIEW` when `flags.requiresCourtReview`) are included/excluded at instantiation, so the same definition serves both route variants.

### 3.3 Status lifecycle

```
NOT_STARTED ──SUBMIT──> IN_PROGRESS ──(advance to approval step)──> WAITING_APPROVAL
WAITING_APPROVAL ──APPROVE/FORWARD (last step)──> APPROVED        (finalDecision recorded)
WAITING_APPROVAL ──REJECT──> REJECTED        ──RESUBMIT/START──> IN_PROGRESS
WAITING_APPROVAL ──SEND_BACK──> SENT_BACK     ──RESUBMIT──> IN_PROGRESS
WAITING_APPROVAL ──REQUEST_CORRECTION──> CORRECTION_REQUIRED ──RESUBMIT──> IN_PROGRESS
* ──CANCEL──> CANCELLED (only from not-settled statuses)
```

- `deriveStatusFromCurrentStep` recomputes status from the pending step: approval-ish types (`REVIEW/APPROVAL/FORENSIC_REVIEW/LEGAL_REVIEW/COURT_REVIEW`) → `WAITING_APPROVAL`; a pending `FORWARD`-action step → `IN_PROGRESS`.
- `REJECT`/`SEND_BACK`/`REQUEST_CORRECTION` require a `reason` (400 otherwise); `FORWARD`/other procedural actions accept `notes`.
- No path allows a client to set `status` — every update flows through the action engine against `WORKFLOW_STATUS_TRANSITIONS`.

### 3.4 API surface (mounted under `/api/v1/workflow`)

| Route | Method | Purpose |
| --- | --- | --- |
| `/definitions` | GET | List definitions |
| `/definitions/resolve` | GET | Run resolution for a candidate (context passed) |
| `/definitions/:id` | GET / PUT / DELETE | Read / update (new version) / deactivate |
| `/definitions` | POST | Create a custom definition |
| `/start` | POST | Resolve + snapshot + create an instance (201; 409 on duplicate active) |
| `/instances` | GET | Paginated instances visible to the user |
| `/instances/pending` | GET | My queue: rows where I am creator / step assignee / acting role, or the linked case is in my access set |
| `/instances/entity/:entityType/:entityId` | GET | Active instance for an entity |
| `/instances/:id` | GET | Instance + `steps`, `history`, `actionsAllowed` for the current user |
| `/instances/:id/history` | GET | Timestamp-sorted immutable history |
| `/instances/:id/action` | POST | Perform an action (see §3.3) |
| `/delegations` | GET / POST | List my (from/to) delegations / create (201) |
| `/delegations/:id/revoke` | POST | Soft-revoke (only the owner or SUPER_ADMIN) |

Delegate authorization for **every** action, including reads of a workflow: case ACL + sensitivity clearance (via `canViewCase`), plus step: for pending lists, an acting row is visible to an actor even without full case clearance, but the serialized instance and any action still require `canViewCase` or actor membership.

### 3.5 Enforcement checks in `performAction`

Order of gates on a non-trivial action:

1. Action type exists; the actor holds `ACTION_PERMISSIONS[action]` (e.g. `WORKFLOW_APPROVE`).
2. Instance exists and is `isActive`.
3. `canViewCase(actor, caseDoc)` (case ACL + clearance; court-user rule for court steps).
4. Transition is valid from the current persisted `status` (else 400/403).
5. `_isActorForStep` — creator steps (SUBMIT/RESUBMIT) require the creator; ROLE steps require `engine.roleCanAct(step.assigneeRole, actor.role)`; expert roles are exact-match; SUPER_ADMIN bypasses.
6. If not naturally actionable, delegation applies only when an **active, unexpired, in-scope** delegation exists — `fromUser` must have a role that `roleCanAct(requiredRole, d.fromUser.role)` covers AND the action must be in `delegation.actions` AND the entity scope must match. `delegatedFrom` is recorded on the history entry.
7. Self-approval / separation of duties: creator cannot approve their own step (`preventCreatorApproval`), an actor cannot approve the step they just acted on (`preventSameRoleSequential`) — SUPER_ADMIN exempt.
8. Reason/note requirement enforced before any side effect.

Every denial is audited (`logUnauthorized`) with the step/action context.

## 4. Frontend Implementation (`frontend/`)

- `src/services/workflow.service.js` — rewired to the `/workflow` API: `listDefinitions`, `resolveDefinitions`, `startWorkflow`, `getInstance(s)`, `listPending`, `getHistory`, `performAction`, `listDelegations`, `delegateWorkflow`, `revokeDelegation`.
- `src/utils/workflowOptions.js` — action labels + colors, status labels, definition lists.
- `src/components/workflow/WorkflowBoard.jsx` — “My Queue” / “All Instances” tabs, start modal (definitions + entity picker + context), delegations modal (create with entity/action scope + revoke), pagination, row → detail modal.
- `src/components/workflow/WorkflowActions.jsx` — action modal; auto-required `reason` for REJECT/SEND_BACK/CORRECTION_REQUIRED/REQUEST_CORRECTION; optional notes otherwise.
- `src/components/workflow/WorkflowInstancePanel.jsx` — status header, step timeline (existing `WorkflowTimeline`), immutable history, `actionsAllowed` buttons, start-if-none + refresh.
- Integration: `DocumentViewer.jsx` (“Approval Workflow” card, `entityType: DOCUMENT`) and `EvidenceDetail.jsx` (Workflow tab, `entityType: EVIDENCE`).

Production build verified clean: `Compiled successfully.`

## 5. Test Results

### 5.1 Backend (Jest)

```
Test Suites: 9 passed, 9 total
Tests:       297 passed, 297 total
```

`__tests__/workflow.management.test.js` (43 tests) covers:

- **Engine unit:** condition evaluation (`all`/`any`), priority-based resolution, per-step `when` inclusion, action defaulting (AI_REVIEW/COMPLETION → FORWARD), `deriveStatusFromCurrentStep` mapping, transition table sanity.
- **Definitions:** seed-on-first-use idempotence, create/update versioning, deactivate, resolve for an entity.
- **Standard approval flow (documents):** officer starts+submits, senior approves, getInstance visibility for each role, super completes → APPROVED; immutable 3-entry history; no actions once settled; listInstances/listPending counts per role (officer 1, senior 1, SA 2).
- **Routing:** privacy → HIGH_SENSITIVITY with conditional legal step; AI high-risk → forensic FORWARD step (status WAITING_APPROVAL at step 3); forensic evidence FORWARD path; legal/court paths.
- **Guard rails:** invalid transition 400; unauthorized actor 403; submit-by-non-creator 403; officer cannot approve; reject without reason 400; self-approval prevention; court-user rules; CONFIDENTIAL-without-clearance denial.
- **Delegation:** require `WORKFLOW_DELEGATE` + active recipient; delegate approves an assigned step with `delegatedFrom` attribution; revoke disables further delegated actions (403); list scope (from/to user).
- **Auto-start** for CREATOR-typed definitions without a submission step.
- **Audit events** for start, action, delegate, revoke, reject.

All pre-existing Modules 1–6 tests remain green (297 total, regression check).

### 5.2 Live HTTP smoke (`backend/smoke.workflow.js`)

Boots the real Express app on an ephemeral port against MongoDB Atlas, creates throwaway users/case/document/evidence, drives the flows over HTTP, then cleans up after itself (scoped deletes by created IDs — never wipes unrelated data):

```
=== MODULE 7 LIVE SMOKE: 33 passed, 0 failed ===
```

Highlight checks: standard document flow start(201)→submit→senior→super→APPROVED with 3-entry history and empty `actionsAllowed`; `getInstanceByEntity` exposure; EVIDENCE_FORENSIC auto-selection; forensic FORWARD → WAITING_APPROVAL step 3; duplicate-active 409; REJECT no-reason 400 / with-reason REJECTED; delegation list visibility; **in-scope** delegated approval (200, `delegatedFrom` recorded); **out-of-scope** entity + revoked delegation both 403; natural super completion; pending queue loads per role.

Runs with `cd backend && node smoke.workflow.js` (requires `MONGO_URI` in `backend/.env`, Atlas; no local mongod needed).

## 6. Verification Runbook

```bash
# Backend tests (all modules incl. workflow)
cd backend && npm test

# Workflow suite only
cd backend && npx jest __tests__/workflow.management.test.js

# Frontend build
cd frontend && CI=false npx react-scripts build

# Live HTTP smoke (Atlas MONGO_URI in backend/.env)
cd backend && node smoke.workflow.js
```

## 7. Operational Notes

- Definitions are edible at runtime via the API; edits version them and never retro-fit running instances (immutable snapshot).
- Delegations are soft-revokable, expiry-aware (`$expr` guards in `_findDelegation`), entity/action-scoped, and audited; list + revoke are owner/SUPER_ADMIN-only.
- The base action permission always applies even to delegates — a delegation covers step *assignment*, not the permission gate.
- History is append-only by design (`_serializeInstance` clones snapshots); sorting is deterministic (timestamp desc, insertion-index desc) for stable UIs.
- The in-process AI status lifecycle (Module 6) remains separate; AI signals only feed definition *resolution* as advisory context.