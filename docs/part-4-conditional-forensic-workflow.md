# PART 4 COMPLETE — Conditional Forensic Workflow

> DETECTRA · PART 4 of the Real-World Investigation Workflow corrections.
> Scope: **a human-initiated, case-scoped forensic examination request** (an authorized investigator requests forensic examination; a FORENSIC_OFFICER examines; technical findings are recorded; the review is completed). Conditional by design — **never mandatory and never auto-triggered by AI.**
> Part 5 (Senior/Legal/Super/Court approval, closure/archive policy, AI routing, workflow/entity status sync) is explicitly **NOT** implemented here.

---

## 1. Previous behavior

- Forensic activity existed **only at the document/evidence level** (`Documents.verify`/`Documents.integrity`, `Evidence.verify_integrity`/`verify_chain`/`examination`). There was **no case-level notion of a forensic examination request**: an IO could not raise a request for a case, nothing tracked assignment/status, and there was no structured technical-findings record tied to a case.
- The workflow engine had legacy `DOCUMENT_AI_HIGH_RISK`/`EVIDENCE_FORENSIC` definitions whose `engine.buildContext` **auto-computes `requiresForensicReview`** from AI HIGH-RISK / anomaly / evidence-type signals and auto-selects a definition — i.e. AI could route a case toward a forensic step without a human decision (identified as **F4 defect**). Workflow instances did **not** carry structured forensic findings.
- `Evidence.examination` was free text on a single evidence item — not a case-scoped, findings-reviewed workflow.

## 2. Corrected behavior

1. **CONDITIONAL, HUMAN-INITIATED REQUESTS:** an authenticated IO/SENIOR/SUPER (**`FORENSIC_REQUEST_CREATE`**) creates a `ForensicExaminationRequest` on a case they may modify (`canModifyCase`). A **non-empty `reason` is required** — there is no default, no blanket auto-create. **AI HIGH-RISK signals alone never create a request** (advisory only; verified by test). A request is only ever created when an authorized investigator explicitly asks.

2. **MINIMAL CASE-SCOPED LIFECYCLE (new model `ForensicExaminationRequest`):**
   `REQUESTED → ASSIGNED → IN_EXAMINATION → FINDINGS_RECORDED → COMPLETED`.
   - Transitions: REQUESTED→[ASSIGNED], ASSIGNED→[IN_EXAMINATION], IN_EXAMINATION→[FINDINGS_RECORDED], FINDINGS_RECORDED→[IN_EXAMINATION, COMPLETED], COMPLETED→[]. No CANCELLED/REJECTED/SENT_BACK — deliberately minimal (real-world next steps live in Part 5).
   - Request fields: `forensicRequestId` (uuid), `requestNumber` (`FOR-YYYY-######` via new `ForensicRequestCounter` mirror), `caseId` (immutable), `requestedBy`/`requestedAt` (immutable), `assignedTo`/`assignedAt`/`assignedBy`, `requestedEvidence[]`/`requestedDocuments[]` (**case-scoped refs**, IDOR-safe), `reason` (required, ≤2000), `examinationScope`, `status`, `findings[]` (`description`/`evidenceId`/`documentId`/`toolOrMethod`/`recordedBy`/`recordedAt`), `limitations[]`, `conclusion`, `artifacts[]` (derived examination artifacts — refs to this case's `Document`s, **distinct from the original evidence**), `completedAt`/`completedBy`.

3. **SERVER-SIDE AUTHORIZATION on every operation (no IDOR, no client trust):**
   - **Create/assign:** IO/SENIOR/SUPER/SA with permission **and** `canModifyCase` + `canViewCase` on the case.
   - **View/list:** anyone with `FORENSIC_REQUEST_VIEW` (IO/SENIOR/SUPER/FORENSIC/AUDITOR) but **scoped to the cases they can view** (list reuses `buildCaseAccessQuery`; detail re-checks `canViewCase`). An unrelated officer is denied with an audited `FORENSIC_REQUEST_UNAUTHORIZED_ATTEMPT`.
   - **Assignment/claim:** only a FORENSIC_OFFICER who `canViewCase(case)` (e.g. already a case-team member) can be assigned or self-claim; a forensic officer not authorized on the case is rejected. Self-assignment by non-SA is blocked.
   - **Work (start/record/complete):** only **the assigned FORENSIC_OFFICER** (**`FORENSIC_REQUEST_WORK`**), or SA override. Requires case access. **Separation of duties:** an IO can create/assign but **cannot start, record findings, or complete**; a forensic officer **cannot modify the case status** (completion never calls case status).

4. **EVIDENCE INTEGRITY & CHAIN-OF-CUSTODY PRESERVED:** the module only *references* evidence (`requestedEvidence[]`, `findings[].evidenceId`, `artifacts[]`). It **never rewrites** `Evidence.fileHash`/`Documents` hash fields or custody events; tests assert no `updateMany`/`findById` write calls during a full lifecycle and the file hash stays constant. Tamper-detection and the existing chain remain the single source of truth; forensic findings are technical observations recorded alongside, never over-riding the evidence ledger.

5. **NEW AUDIT EVENTS (only additive; existing events untouched)** — each with actor/target/metadata through the existing `auditService.log`:
   `FORENSIC_REQUEST_CREATED`, `FORENSIC_REQUEST_ASSIGNED`, `FORENSIC_REQUEST_ACCEPTED`, `FORENSIC_REQUEST_EXAMINATION_STARTED`, `FORENSIC_REQUEST_FINDINGS_UPDATED`, `FORENSIC_REQUEST_COMPLETED`, `FORENSIC_REQUEST_UNAUTHORIZED_ATTEMPT`.
   All mappings added to `CATEGORY_BY_EVENT` (WORKFLOW_MANAGEMENT for actions, AUTHORIZATION for unauthorized) and `SEVERITY_BY_EVENT` (UNAUTHORIZED → HIGH). The tamper-evident audit chain is reused as-is.

6. **NEW PERMISSIONS (namespaced dot-notation, applied to roles + SUPER_ADMIN full grant):**
   - `FORENSIC_REQUEST_CREATE` (`forensic.request.create`) — INVESTIGATION_OFFICER, SENIOR_OFFICER, SUPER_OFFICER, SUPER_ADMIN
   - `FORENSIC_REQUEST_VIEW` (`forensic.request.view`) — those + FORENSIC_OFFICER, AUDITOR, SUPER_ADMIN
   - `FORENSIC_REQUEST_ASSIGN` (`forensic.request.assign`) — INVESTIGATION_OFFICER, SENIOR_OFFICER, SUPER_OFFICER, SUPER_ADMIN
   - `FORENSIC_REQUEST_WORK` (`forensic.request.work`) — FORENSIC_OFFICER, SUPER_ADMIN
   - The existing `constants.test.js` dot-notation contract was broadened from `/^[a-z]+\.[a-z_]+$/` to `/^[a-z]+(?:\.[a-z_]+)+$/` to legally admit namespaced segments.

7. **ROUTES (all `authenticate` + permission-gated, validated):**
   - `GET /forensic-requests` (VIEW), `GET /forensic-requests/:id` (VIEW)
   - `POST /forensic-requests/case/:caseId` (CREATE)
   - `POST /forensic-requests/:id/assign` (ASSIGN), `/accept` (WORK), `/start` (WORK)
   - `PUT /forensic-requests/:id/findings` (WORK)
   - `POST /forensic-requests/:id/complete` (WORK)
   - Mounted in `routes/index.js`; required MongoIds validated by new validators.

8. **FORBIDDEN LANGUAGE / SEMANTICS:** findings and conclusion are **technical examination observations** — the module has no "proven", "guilty", "definitely authentic", "definitely fraudulent" or "AI proved" fields/values. `conclusion` is a forensic assessment of the examined material only. Completion **never closes the case** (verified: case stays `UNDER_INVESTIGATION`) and never confers legal meaning.

9. **FRONTEND:**
   - New **"Forensic Review"** tab on the case detail page (`ForensicRequestPanel.jsx`): real request list for the case (status/requestedBy/assignedTo/reason/evidence/docs refs), "Request Forensic Review" form (reason + scope + case-scoped evidence/document pickers), forensic actions **Accept** (self-claim) / **Start Examination** / **Record Findings** (findings rows with evidence/document/tool-method pickers, limitations, derived-artifact document picker, conclusion) / **Complete Review** — each gated by backend-permission + assignment so the UI mirrors the server rules. Assign uses the case's own FORENSIC team (no `users.view` dependency); IO/SENIOR/SUPER see Assign, FORENSIC sees work actions.
   - New **"Forensic Review Requests"** section on the `ForensicOfficerDashboard` ("Awaiting Your Action" badges + request table, link through to the case page).
   - Copied the four permission strings into `frontend/src/utils/constants.js` so `useAuth().hasPermission` gates tabs/actions.
   - **No fabricated/placeholder material** — all pickers use real case-scoped documents/evidence; empty states are real.

10. **LEGACY F4 LIMITATION DOCUMENTED (not extended, not fixed):** `workflow.service` definitions `DOCUMENT_AI_HIGH_RISK`/`EVIDENCE_FORENSIC` and the `engine.buildContext` auto-`requiresForensicReview` stay **untouched** and are recorded as a known legacy limitation for a later part. The new conditional-request module is deliberately **independent** of that engine so the defect cannot auto-route anything to it.

## 3. Business rules implemented

| Rule | Status | Where |
|---|---|---|
| BR-A — Forensic review is CONDITIONAL, not mandatory for every case | ✅ | Request only via explicit `createForensicRequest`; no lifecycle auto-create |
| BR-B — AI HIGH-RISK signal does NOT auto-route to forensic | ✅ | No auto-create path; test asserts `create` not called for a HIGH_RISK status payload (reason still required) |
| BR-C — Request is case-scoped and refs are IDOR-safe | ✅ | `refsBelongToCase()` rejects cross-case evidence/documents (400) |
| BR-D — Server-side authorization + assignment-only work | ✅ | `canModifyCase`/`canViewCase`/`hasPermission`/assignee checks on every method |
| BR-E — Separation of duties (IO creates ≠ forensic completes; forensic ≠ case-status writer) | ✅ | IO cannot start/record/complete (403); completion never touches `Case.status` |
| BR-F — Evidence integrity & chain-of-custody preserved | ✅ | read-only references; test asserts no write calls; SHA-256 hash/chain untouched |
| BR-G — Forensic findings are technical, never legal (no guilt/proof language) | ✅ | no such fields; conclusion is a technical assessment |
| BR-H — Forensic completion does not close the case | ✅ | `COMPLETED` only sets request state; case stays `UNDER_INVESTIGATION` |
| BR-I — New audit events extend (not overload) the chain | ✅ | 6 action + 1 unauthorized events; categories + severities mapped |
| BR-J — SUPER_ADMIN administrative override preserved | ✅ | SA bypasses permission/assignee checks (existing pattern) |

## 4. Files changed

| File | Change |
|---|---|
| `backend/src/utils/constants.js` | +4 `PERMISSIONS` (`forensic.request.*`), role grants (IO/SENIOR/SUPER CREATE+VIEW+ASSIGN, FORENSIC VIEW+WORK, AUDITOR VIEW), `FORENSIC_REQUEST_STATUSES` + `FORENSIC_REQUEST_STATUS_TRANSITIONS`, `AUDIT_EVENTS` ×7, `CATEGORY_BY_EVENT` + `SEVERITY_BY_EVENT` mappings, exports |
| `backend/__tests__/constants.test.js` | Dot-notation regex broadened to allow namespaced segments |
| `backend/src/models/ForensicExaminationRequest.js` | **New** model (case-scoped request lifecycle with findings/limitations/conclusion/artifacts) |
| `backend/src/models/ForensicRequestCounter.js` | **New** counter (`FOR-YYYY-######`) mirroring `EvidenceCounter` |
| `backend/src/services/forensic.service.js` | **New** service (`list/create/get/assign/accept/start/recordFindings/complete`, `refsBelongToCase`, audit + unauthorized logging, serializers) |
| `backend/src/controllers/forensic.controller.js` | **New** controller |
| `backend/src/routes/forensic.routes.js` | **New** routes (mounted at `/forensic-requests`), all permission-gated |
| `backend/src/routes/index.js` | Mounted `forensicRoutes` |
| `backend/src/utils/validators.js` | `forensicRequestCreateSchema`, `forensicRequestIdParamSchema`, `forensicRequestAssignSchema`, `forensicRequestFindingsSchema`, `forensicRequestListSchema` |
| `backend/__tests__/forensic.request.test.js` | **New** suite (23 tests, mocked models — no fake business records in the live DB) |
| `frontend/src/services/forensic.service.js` | **New** service (`list/create/assign/accept/start/recordFindings/complete`) |
| `frontend/src/utils/constants.js` | +4 `PERMISSIONS` strings |
| `frontend/src/components/cases/ForensicRequestPanel.jsx` | **New** Forensic Review tab (request + work UI; real case-scoped data only) |
| `frontend/src/components/cases/CaseDetail.jsx` | Added Forensic Review tab (permission-gated) |
| `frontend/src/pages/dashboards/ForensicOfficerDashboard.jsx` | Forensic Review Requests section + attention item + loader (no skeleton change) |

**Not touched:** workflow engine (`workflow.service`, `engine.buildContext`, legacy `DOCUMENT_AI_HIGH_RISK`/`EVIDENCE_FORENSIC`), `canViewCase`/`buildCaseAccessQuery`/`isOnCase` (no changes), evidence/document services, `Case` model (no status changes), importer, seeders, sensors, `caseRowFolder/`, the two real cases, existing permissions/audit events.

## 5. Tests performed

- Baseline before changes: backend full suite **15 suites / 535 tests PASS**.
- After changes: backend full suite **15 suites / 558 tests PASS** (535 + 23 new in `forensic.request.test.js`, 0 regressions).
- Frontend production build: **PASS** (`npm run build`).

New scenarios (service-level, mocked models — **no fake business records written to the live DB**):

| Scenario | Verdict |
|---|---|
| SUPER_ADMIN has every forensic permission | ✅ |
| IO/SENIOR/SUPER = create/view/assign; FORENSIC = view/work; AUDITOR = view | ✅ |
| IO creates a request on their case → `REQUESTED`, `FOR-YYYY-NNNNNN`, audit `FORENSIC_REQUEST_CREATED` | ✅ |
| A reason is required (no blanket/auto creation) | ✅ |
| COURT_USER (no permission) → 403 | ✅ |
| AUDITOR (view only) cannot create → 403 | ✅ |
| IO not assigned to the case cannot request on it → 403 | ✅ |
| Cross-case evidence/document refs → 400 (IDOR-safe case scoping) | ✅ |
| Case-member IO + case-member forensic can view; unrelated IO → 403 + `UNAUTHORIZED_ATTEMPT` audit | ✅ |
| Unrelated FORENSIC (not on case) cannot view or accept → 403 | ✅ |
| IO assigns a case-authorized FORENSIC → `ASSIGNED` + audit | ✅ |
| Assign validates assignee role (must be FORENSIC) and case authorization | ✅ |
| Case-authorized FORENSIC self-claims → `ASSIGNED` + `ACCEPTED` audit | ✅ |
| Only the assigned FORENSIC can start (others 403) | ✅ |
| Assigned FORENSIC records findings/limitations/conclusion → `FINDINGS_RECORDED` + audit | ✅ |
| Findings cannot be recorded before examination starts → 400 | ✅ |
| **SoD:** IO cannot start/record/complete (403); forensic cannot alter case status | ✅ |
| Original references and case-scoped refs are preserved in full lifecycle | ✅ |
| FORENSIC completes → `COMPLETED`; case stays `UNDER_INVESTIGATION` (never closed) | ✅ |
| Complete without findings/conclusion → 400 | ✅ |
| Evidence integrity end-to-end: no hash/custody writes, hash unchanged | ✅ |
| **AI HIGH-RISK alone never auto-creates** a request (conditional by design) | ✅ |
| List respects case access (IO sees only their cases) + status filter | ✅ |

## 6. Limitations / notes

- Approval of completed case status, Senior/Legal/Super/Court review routing, and closure/archive policy are **Part 5 and not implemented here**. `COMPLETED` forensic review leaves the case status untouched.
- The legacy `DOCUMENT_AI_HIGH_RISK`/`EVIDENCE_FORENSIC` workflow definitions and the F4 auto-`requiresForensicReview` defect are **not modified** — recorded as a known limitation to be addressed separately. The new module is independent of that engine.
- The assign picker in the forensic tab derives candidates from the **case's own FORENSIC team** (FORENSIC officers can also self-claim). No general user-listing was added (only `SUPER_ADMIN` holds `users.view`), keeping the existing permission surface unchanged.
- Request models, counters, and services are compile/smoke-checked and covered by service-level tests with mocked models — no live-DB fake records were written, and the two real cases remain untouched.
- A worker force-exit warning in the Jest run originates from a pre-existing integration test teardown; all suites and tests pass.

---

### Terminal summary

```
PART 4 COMPLETE — Conditional Forensic Workflow

Backend (15 suites / 558 tests PASS — 23 new, 0 regressions)
  + ForensicExaminationRequest: human-initiated, case-scoped forensic request
    REQUESTED → ASSIGNED → IN_EXAMINATION → FINDINGS_RECORDED → COMPLETED
  + ForensicRequestCounter        → FOR-YYYY-######
  + GET  /forensic-requests            (VIEW)
  + GET  /forensic-requests/:id        (VIEW)
  + POST /forensic-requests/case/:caseId   (CREATE)
  + POST /forensic-requests/:id/{assign,accept,start,complete}  (ASSIGN/WORK)
  + PUT  /forensic-requests/:id/findings   (WORK)
  + permissions forensic.request.* (create/view/assign/work) + role grants
  + server-side authorization: canModifyCase/canViewCase/assignee-only work, IDOR-safe case refs
  + audit: FORENSIC_REQUEST_CREATED/ASSIGNED/ACCEPTED/EXAMINATION_STARTED/
    FINDINGS_UPDATED/COMPLETED + UNAUTHORIZED_ATTEMPT (categories + severities mapped)
  + separation of duties: IO≠completer; completion never closes the case

Frontend
  + ForensicReviewPanel (request form + work UI; real case-scoped data; no fakes)
    mounted as CaseDetail "Forensic Review" tab (permission-gated)
  + ForensicOfficerDashboard "Forensic Review Requests" section + attention item
  + production build PASS

Scope guards honored
  conditional only — never mandatory · AI never auto-creates (no auto-routing)
  no Senior/Legal/Super/Court approval · no closure/archive changes
  evidence SHA-256/chain-of-custody untouched · no guilt/proof/legal verdicts
  no fake records · caseRowFolder/ and the two real cases untouched
  legacy F4 workflow auto-routing untouched (documented limitation)
  Part 5 NOT started
```

---

**Note for the next session (Part 5):** pick up from **Senior/Legal/Super/Court approval, closure/archive policy, AI routing, and workflow/entity status sync**. The F4 auto-`requiresForensicReview` defect in `workflow.service`/`engine.buildContext` remains open and must NOT be "fixed" by adding auto-routing to the conditional-request module. `ForensicExaminationRequest` is intentionally isolated so a future approval layer can act on its completed requests without coupling to the legacy engine.