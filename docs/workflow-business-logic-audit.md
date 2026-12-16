# DETECTRA — Real-World Investigation Workflow Audit (PART 1 · Inspection Only)

**Status:** AUDIT COMPLETE (inspection only — **no code was changed**)
**Scope:** Case → Investigation → Documents/Evidence/Notes → AI advisory → Report → Review → Conditional specialist review → Conditional higher authorization → Final decision → RESOLVED → CLOSED → ARCHIVED
**Method:** static trace of backend services, workflow engine, RBAC constants, frontend dashboards/routes, seed/import scripts, and live DB state. Every claim cites `file:line`.

> Audit constraints honored: the 11 roles are *functional* roles, not sequential workflow steps; sensitivity controls access, not review routing; AI is advisory only; there is no `caseProved` boolean (confirmed: `backend/src/models/Case.js` has no proven/proved/guilt field); case status and workflow/task status are conceptually separate; no mock/fake business records were introduced.

---

## 1. Current workflow (as implemented)

### Case creation & ownership
- **Creator:** any user with `CASES_CREATE` → `INVESTIGATION_OFFICER` and `SUPER_ADMIN` only (`backend/src/utils/constants.js:96-98`, enforced at `backend/src/services/case.service.js:178`).
- **Owner/assignee:** `createdBy = user.id` is set at creation (`case.service.js:200`); access scope derived from `createdBy`/`investigators`/`assignedTeam`/`seniorOfficer`/`superOfficer`/`assignedOfficers` (`case.service.js:75-101` and `backend/src/utils/caseAccess.js:57-84`).
- **Case number:** `CASE-YYYY-000001` via a counter (`case.service.js:162-175`).

### Investigation work
- **Documents:** upload requires `DOCUMENTS_UPLOAD` + case access (`document.service.js:170-178`); IO/SENIOR/SUPER/FORENSIC/WOMEN hold it. MIME/extension/size/SHA-256 duplicate validation on every file (`document.service.js:64-87,104-114`).
- **Evidence:** register requires `EVIDENCE_CREATE` + case access + hash/duplicate checks (`evidence.service.js:357-365`); append-only hash-linked custody chain (`evidence.service.js:253-293,463-475`).
- **AI advisory:** AI processing is enqueued automatically on upload by the in-process queue (`backend/src/services/ai.service.js:43-69`, `backend/src/services/ai.queue.js`); results stored under `aiResults` (OCR / classification / verification / anomaly) — `ai.service.js:235-275`. Results are advisory; they appear in the engine context but nothing "proves" a case.
- **Case notes / timeline:** `CASES_NOTES` permission, append-only (`case.service.js:779-811`, `case.service.js:142-150`).

### Review (two *parallel, unlinked* mechanisms)
1. **Workflow instances** — per-entity (`CASE`/`DOCUMENT`/`EVIDENCE`), manually started (`workflow.service.js:429-528`); steps are ROLE-based approval chains from seeded definitions (`backend/src/workflows/seedDefinitions.js`); actions SUBMIT/FORWARD/APPROVE/REJECT/SEND_BACK/etc. map to permissions (`workflow.service.js:62-72`).
2. **Direct status mutations** — `updateCase` can change `Case.status` with `CASES_STATUS` + `AUTHORITY_TRANSITIONS` role gate (`case.service.js:513-553`, `constants.js:1026-1029`); `verifyDocument` sets document status VERIFIED/REJECTED/CORRECTION_REQUIRED (`document.service.js:669-742`). **Neither is gated on a workflow, and workflow completion does not touch either status.**

### Decision / closure / archive
- **APPROVED (case):** settable via status API by SENIOR/SUPER/SUPER_ADMIN only (`constants.js:1026-1029`).
- **CLOSED:** dedicated `closeCase` requires `CASES_CLOSE` (SENIOR/SUPER/SUPER_ADMIN; **not** INVESTIGATION_OFFICER) and a valid transition — `case.service.js:813-845`, `constants.js:951-982`. Closing summary is **optional**.
- **ARCHIVED:** `archiveCase` requires `CASES_ARCHIVE`, which **only SUPER_ADMIN holds** (`case.service.js:847-880`; not in any non-admin role at `constants.js:96-309`).
- **Reopen:** `reopenCase` needs `CASES_STATUS` (which INVESTIGATION_OFFICER holds) — `case.service.js:882-914`; an officer may reopen their own CLOSED/ARCHIVED/REJECTED/ON_HOLD case.

### Live data (state at audit)
- Cases: `CASE-2026-000001` ("images.jpeg"), `CASE-2026-000002` ("kkk.jpeg") — both DRAFT/NORMAL/MEDIUM, **both created by `superadmin`**.
- Workflow instances: 3 ACTIVE — `CASE_STANDARD NOT_STARTED` (CASE-000001), `CASE_STANDARD WAITING_APPROVAL` (CASE-000002), `DOCUMENT_AI_HIGH_RISK NOT_STARTED` (doc in CASE-000002).
- `investigation.officer` sees **0 cases / 0 workflow instances** (not assigned, and unable to act).

---

## 2. Target real-world workflow (spec)

```
INVESTIGATION_OFFICER
 ├─ creates case (normal ownership)
 ├─ investigates: upload documents, register evidence, add notes, maintain timeline
 ├─ AI advisory runs (never a decision / proof)
 ├─ compiles investigation report (document)
 └─ submits report/case FOR REVIEW
SENIOR_OFFICER — mandatory review (approve / send back / reject)
 ├─ conditional specialist review:
 │    FORENSIC only when forensic examination is genuinely required
 │    LEGAL only when a legal review is actually required
 │    COURT only for court-related proceedings
 ├─ conditional higher authorization: SUPER_OFFICER only when a higher
 │    authorization decision is required (not every case)
 └─ final authorized human decision → RESOLVED
CLOSED → ARCHIVED
```
- **AUDITOR** = parallel audit/security observer (read-only, never a step). **SUPER_ADMIN** = platform administration (not the normal investigator, not an automatic approver). **SAFETY_RESPONDER / WOMEN_USER** = separate safety-emergency workflow, outside this chain.
- **Case principles (binding):** (1) creation normally by INVESTIGATION_OFFICER; (2) SUPER_ADMIN must not auto-appear as investigator; (3) high sensitivity controls access — it must **not** by itself trigger legal/forensic review; (4) AI advisory only; (5) no `caseProved` boolean — outcome is supported by report+docs+evidence+notes+timeline+authorized human decision; (6) case status and workflow/task status conceptually separate but must still be coordinated by the backend; (7) separation of duties (investigator ≠ same-stage approver); (8) send-back/correction/rejection/resubmission supported; (9) do not force every case through every role; (10) no fake/mock business records.

---

## 3. Role responsibility matrix (current vs target)

| Role | Current (evidence) | Target |
|---|---|---|
| INVESTIGATION_OFFICER | create cases, upload docs, register evidence, notes, run/see AI advisory, start+submit own workflows, set DRAFT→OPEN→UNDER_INVESTIGATION→PENDING_REVIEW (`constants.js:96-123`) | The investigator of record — same, minus direct status shortcuts that bypass review |
| SENIOR_OFFICER | mandatory review step for every case/doc/evidence (`seedDefinitions.js:58,188,134`); `CASES_ASSIGN`/`CASES_CLOSE`/`DOCUMENTS_APPROVE` (`constants.js:125-170`) | Mandatory first review — same |
| SUPER_OFFICER | mandatory final approval on every case/doc/evidence (`seedDefinitions.js:59,189,135`) | Conditional higher authorization only |
| FORENSIC_OFFICER | FORWARD-only step on AI-high-risk docs / forensic-evidence (`seedDefinitions.js:97,151`) | Only when forensic required |
| LEGAL_OFFICER | approve step on HIGH_SENSITIVITY HIGHLY_CLASSIFIED and LEGAL_OR_COURT flows (`seedDefinitions.js:78-80,116,171-174,206-209`) | Only when legal required |
| COURT_USER | read-only court-ready statuses (`caseAccess.js:80-82`); COURT_REVIEW approve step only in DOCUMENT_LEGAL_OR_COURT (`seedDefinitions.js:118-120`) | Court workflow only |
| AUDITOR | view-only + audit (`constants.js:267-275`) | Parallel audit observer (correct) |
| SUPER_ADMIN | everything, incl. case creation and full approval bypass (`constants.js:94`, `engine.js:221`, `workflow.service.js:1258`) | Platform admin, not investigator |
| SAFETY_RESPONDER / WOMEN_USER | safety/emergency scope (`caseAccess.js:77-79`, `constants.js:277-301`) | Separate workflow (correct) |
| READ_ONLY_OFFICER | view-only (`constants.js:303-308`) | View-only (correct) |

---

## 4. Case lifecycle analysis + evidence trace (A–V)

| # | Question | Current behavior (evidence) | Verdict |
|---|---|---|---|
| A | Who can create a case? | `CASES_CREATE` → INVESTIGATION_OFFICER, SUPER_ADMIN (`constants.js:96-98,94`, `case.service.js:178`) | ✅ IO + admin; see F8 (admin-as-creator) |
| B | Who becomes owner/assignee? | `createdBy` = creator (`case.service.js:200`); senior/super/team assignment only via `CASES_ASSIGN` (SENIOR/SUPER) (`case.service.js:646-714`). Live cases owned by superadmin | ⚠️ F8 |
| C | Who can upload documents? | `DOCUMENTS_UPLOAD` → IO/SENIOR/SUPER/FORENSIC/WOMEN (`constants.js:96-309`, `document.service.js:170-178`) | ✅ broad by design |
| D | Who can register evidence? | `EVIDENCE_CREATE` → IO/SENIOR/SUPER/FORENSIC/SAFETY/WOMEN (`evidence.service.js:357-365`) | ✅ |
| E | Who can run AI analysis? | Auto-enqueued on upload (`ai.service.js:43-69`); reprocess not permission-gated in service (`ai.service.js:75-96`) but route gated; frontend `/ai-analysis` requires `documents.verify` (`frontend/src/routes/AppRoutes.jsx:90`) which IO does **not** hold (`constants.js:96-123`) | ⚠️ G1 (IO sees results on dashboards but cannot open AI page) |
| F | Who can create investigation notes? | `CASES_NOTES` → IO/SENIOR/SUPER (`case.service.js:779-811`) | ✅ |
| G | Who can submit report/case for review? | Workflow SUBMIT = creator (`workflow.service.js:989-1002`); case status PENDING_REVIEW settable by anyone with `CASES_STATUS` incl. IO via `updateCase` (`case.service.js:513-525`) | ⚠️ F11 (status, un-gated by content) |
| H | Who receives the review? | ROLE-assigned steps + queue (`workflow.service.js:639-706`); SENIOR sees all ≤ clearance (`caseAccess.js:75,114-115`) | ⚠️ queue, no explicit assignee on case status path |
| I | Who can approve? | Workflow: assigned ROLE only, no self/creator (`workflow.service.js:1045-1056,1255-1285`); Case status APPROVED: SENIOR/SUPER/admin (`constants.js:1026-1029`) | ⚠️ F11 dual path |
| J | Who can reject? | Workflow REJECT + reason required (`workflow.service.js:1058-1077,119-125`); status REJECTED by SENIOR/SUPER/admin (`constants.js:1026-1029`) | ✅ |
| K | Send back / correction? | SEND_BACK / REQUEST_CORRECTION → SENT_BACK / CORRECTION_REQUIRED; creator RESUBMIT (`workflow.service.js:1058-1088,1003-1022`) | ✅ |
| L | Forward to another role? | FORWARD on AI_REVIEW steps (`workflow.service.js:1033-1043`); no manual re-routing | ✅ limited |
| M | When forensic review? | Auto when `ai.overallRisk==HIGH` (docs, `seedDefinitions.js:85-101`) or evidence DEVICE_IMAGE/FORENSIC_IMAGE or anomaly (`engine.js:94-99`) | ⚠️ F4/F5 (AI alone triggers) |
| N | When legal review? | HIGHLY_CLASSIFIED (any entity, `engine.js:100-103` + `seedDefinitions.js:78-80,171-174,206-209`) or legal/court doc type (`seedDefinitions.js:110,116`) | ⚠️ F3 violation |
| O | When Super review? | Every case/doc/evidence (mandatory, `seedDefinitions.js:59,189,135`) | ⚠️ F2 |
| P | When Court access? | Court only in DOCUMENT_LEGAL_OR_COURT (`seedDefinitions.js:118-120`); COURT read-only approved/closed/archived (`caseAccess.js:80-82`) | ✅ |
| Q | Who can close a case? | `CASES_CLOSE` → SENIOR/SUPER (creator cannot) (`case.service.js:813-845`) | ⚠️ F10 (no workflow/decision gating) |
| R | Who can archive a case? | `CASES_ARCHIVE` → SUPER_ADMIN only (`case.service.js:847-880`, `constants.js`) | ⚠️ F12 single point |
| S | Can creator approve own case? | Creator blocked by SoD (non-admin) (`workflow.service.js:1263-1267`); IO lacks approve perms anyway (`constants.js`) | ✅ |
| T | Unauthorized cross-role access? | Per-record case access + sensitivity clearance on every module (case/evidence/document/workflow) (`caseAccess.js:69-98`, `evidence.service.js:224-249`, `document.service.js:144-165`, `workflow.service.js:399-414`) | ✅ no IDOR found |
| U | Frontend permission match? | Route guards use same permission strings (`AppRoutes.jsx:80-100`, `ProtectedRoute.jsx:26-31`); backend authoritative (always re-checks) | ⚠️ G1 minor |
| V | Dashboards real vs hardcoded? | All dashboards call real services (e.g. `InvestigationOfficerDashboard.jsx:9-10`, `AuditorDashboard.jsx:367-449`, `ForensicOfficerDashboard.jsx:264-279`, `ReadOnlyOfficerDashboard.jsx:352-433`); no mock business records | ✅ real data |

---

## 5. Workflow transition analysis

- Engine is definition-driven, versioned, and safe: conditions evaluated by whitelisted operators only (`backend/src/workflows/conditions.js`; `engine.js:125-144` selects by priority→version). **No arbitrary code from DB.**
- Instance lifecycle fully server-controlled via `WORKFLOW_STATUS_TRANSITIONS` (`backend/src/workflows/transitions.js`, `constants.js:1057-1091`) — client cannot set status. ✅
- Running instances snapshot definition version + steps (`engine.js:11-13`, `workflow.service.js:472-477`). ✅
- **Gap:** completion of the workflow does not advance the *case/document/evidence* object (see F1). The workflow is a decorative parallel record.

---

## 6. RBAC issues

- **F8 (MEDIUM)** — SUPER_ADMIN has every permission (`constants.js:94`), may create cases (`case.service.js:178`), bypasses SoD/self-approval entirely (`workflow.service.js:1258`, `engine.js:221`). Seed/import creates live cases as superadmin (`backend/import-real-cases.js:91-93`). Target: admin is not the default investigator.
- **F7 (MEDIUM)** — `assertCreateSensitivity` forces `HIGHLY_CLASSIFIED` to SUPER_ADMIN only and clearance 0 for IO (`case.service.js:117-125`, `constants.js:1011-1023`) → an INVESTIGATION_OFFICER can never create anything above NORMAL. Sensitivity elevation should be an approval action, not a creation privilege.
- **G1 (LOW)** — `/ai-analysis` requires `documents.verify` (`AppRoutes.jsx:90`); INVESTIGATION_OFFICER lacks it (`constants.js:96-123`) although the officer's own uploaded documents are AI-processed and AI results are advisory. Page gate is stricter than the feature intent.

---

## 7. Separation-of-duties issues

- **F9 (MEDIUM)** — `CASES_ASSIGN` is held only by SENIOR/SUPER/admin (`constants.js:125-170`), so an investigator cannot name their reviewers; review assignment is an open role-queue (`workflow.service.js:891-906`). Acceptable if intentional, but the *case-level* senior/super officer fields (set via `assignOfficers`, `case.service.js:646-714`) are never used by the workflow engine’s ROLE steps — two disjoint assignment concepts.
- **G2 (MEDIUM)** — SENIOR_OFFICER holds both `CASES_STATUS` and `CASES_CLOSE` (`constants.js:129,131`) and can move PENDING_REVIEW→APPROVED→CLOSED across multiple cases with no same-user/same-session guard (the workflow SoD does not cover status paths). The *case-level* approve/close are protected only by the role list (`constants.js:1026-1029`), not by user-level SoD (e.g., creator ≠ approver is not tracked on the Case object, unlike workflows).
- **Positive:** self-approval / creator approval / same-role sequential are enforced robustly in the workflow engine (`workflow.service.js:1255-1285`), and the investigator cannot approve/close (`constants.js:96-123`).

---

## 8. Conditional review issues (mandatory ↔ conditional)

- **F2 (HIGH)** — `CASE_STANDARD`/`DOCUMENT_STANDARD`/`EVIDENCE_STANDARD` apply to *all* entities (`seedDefinitions.js:42-46,25-32,34-40`) and always include Senior + **Super** (`seedDefinitions.js:56-60,132-136,186-190`). Target: Super only when higher authorization is required. Every case/document/evidence is forced through every high-level role → violates principle "don't force every case through every role."
- **F3 (HIGH)** — sensitivity drives legal review: `engine.js:100-103` sets `requiresLegalReview=true` when `sensitivityRank>=3`, and `DOCUMENT_HIGH_SENSITIVITY`/`EVIDENCE_HIGH_SENSITIVITY`/`CASE_HIGH_SENSITIVITY` insert a LEGAL step when HIGHLY_CLASSIFIED (`seedDefinitions.js:77-80,171-174,206-209`). This directly violates principle #3 (sensitivity controls *access*, not review routing).
- **F4 (HIGH)** — `DOCUMENT_AI_HIGH_RISK` (priority 80) selects whenever `ai.overallRisk==HIGH` (`seedDefinitions.js:88-93`) → every AI-labeled high-risk document is routed to a FORENSIC reviewer (`seedDefinitions.js:96-97`) on an *advisory* signal alone, with no human determination that forensic examination is required.
- **F5 (HIGH)** — priority overlap: for a HIGHLY_CLASSIFIED or legal/court document that is also AI-HIGH, `DOCUMENT_AI_HIGH_RISK` (80) wins over `DOCUMENT_LEGAL_OR_COURT` (70) and `DOCUMENT_HIGH_SENSITIVITY` (60) (`engine.js:134-139`), and its chain has **no legal step** — legal review is silently skipped. Conditions are not mutually exclusive and do not compose required reviews.
- **F6 (MEDIUM)** — there is no CASE-level definition carrying forensic/legal/court specialist steps; specialist reviews only exist for DOCUMENT/EVIDENCE. A case that genuinely needs specialist review has no case-level mechanism (`seedDefinitions.js:179-212`).

---

## 9. Case closure issues

- **F10 (MEDIUM)** — `closeCase` requires permission + a valid transition from the status map but does **not** require a completed final-decision workflow, a verified investigation report, or a mandatory closing summary (`case.service.js:813-845`; `constants.js:951-982` allows CLOSED from OPEN/UNDER_INVESTIGATION/PENDING_REVIEW/APPROVED). A case can be closed while "open" relative to its own review artifacts.
- **F1 adjunct (MEDIUM)** — because workflow completion never updates case status (`workflow.service.js` has no case-status mutation), "closing" and "workflow-approved" are independent; nothing forces the authoritative ordering Decide→Resolved→Closed.
- **F12 (LOW)** — `CASES_ARCHIVE` is not granted to any non-admin role (`constants.js:96-309`), so archiving is a SUPER_ADMIN-only single point; acceptable as "platform admin archives" but should be intentional and audited (audit logging exists, `case.service.js:870-877`).
- **Reopen (LOW)** — INVESTIGATION_OFFICER holds `CASES_STATUS` and can reopen their own CLOSED/ARCHIVED/REJECTED/ON_HOLD case to OPEN (`case.service.js:882-914, constants.js:96-100`), reopening the record without any senior authorization.

---

## 10. Security issues (IDOR / integrity / audit)

- **No IDOR found:** every sensitive read/write re-checks `canViewCase` + entity sensitivity + (court) status restrictions (`caseAccess.js:69-98` used by case/evidence/document/workflow; `evidence.service.js:224-249`; `document.service.js:144-165`; `workflow.service.js:399-414`). Unauthorized attempts are logged (`case.service.js:127-140`, `document.service.js:89-102`, `evidence.service.js:99-112`, `workflow.service.js:92-105`).
- **File integrity:** SHA-256 on upload + MIME allowlist + duplicate detection (`document.service.js:64-114`, `evidence.service.js:75-97`); hash-linked, append-only custody chain with full-chain verify (`evidence.service.js:253-353`).
- **Server-side state control:** client can never set status/aiStatus directly (transition maps `constants.js:732-778,793-808,838-881,951-1007,1057-1091`).
- **Break-glass & legal hold** exist and are SUPER_ADMIN-scoped with HIGH-severity audit (`case.service.js:1008-1112`).
- **G3 (LOW)** — frontend dashboards correctly reflect real data (see V) and route guards mirror backend permissions, but UI-only affordances (e.g. AI page off-limits to IO) differ from backend truth; backend remains the authoritative gate.

---

## 11. Recommended implementation sequence (PART 2+ — not implemented here)

> Deliberately **no code changed** in this phase. Proposed order for subsequent parts:

1. **PART 2 — Case Creation & Ownership**
   - Restore INVESTIGATION_OFFICER as the standard creator; remove superadmin-as-default-creator from import/seed paths; decide how HIGHLY_CLASSIFIED cases get created (elevation workflow vs senior approval), fixing F7/F8.
2. **PART 3 — Single authoritative decision flow**
   - Make workflow completion the authoritative final decision: on last APPROVE, workflow.service transitions the entity (CASE → APPROVED, doc/evidence verification → VERIFIED), resolving F1/F11; add transitional rules that close the status-update bypass while keeping backward compatibility.
3. **PART 4 — Conditional routing**
   - Fix F2 (Super conditional), F3 (legal only on real legal need, not sensitivity alone), F4 (forensic only under genuine requirement — AI advisory merely suggests), F5 (make definition conditions mutually exclusive or composed so legal review is never skipped), F6 (optional case-level specialist steps).
4. **PART 5 — Closure & archive policy**
   - Gate CLOSED on completed final-decision workflow + present investigation report + mandatory closing summary (F10); keep archive scoped + audited (F12); decide reopen policy (who may reopen closed/archived). Extend case-level SoD to the status/close path (G2).
5. **PART 6 — UI/permission polish**
   - Align AI access for the investigation officer (G1), unify assignment concepts (F9/G3), add any missing route guards, and confirm dashboards continue to render real data (V).

**Severity summary:** CRITICAL 0 · HIGH 5 (F1, F2, F3, F4, F5) · MEDIUM 7 (F6, F7, F8, F9, F10, F11, G2) · LOW 4 (F12, G1, G3, reopen).