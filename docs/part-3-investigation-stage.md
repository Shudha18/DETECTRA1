# PART 3 COMPLETE — Investigation Stage & Investigation Report

> DETECTRA · PART 3 of the Real-World Investigation Workflow corrections.
> Scope: **the investigation stage record — a structured investigation report an investigating officer completes before a case is submitted for review.**
> Parts 4+ (workflow/entity status sync, conditional routing, closure/archive policy, AI routing, Senior/Super approval, legal/forensic/court routing) are explicitly **NOT** implemented here.

---

## 1. Previous behavior

- A case reached `UNDER_INVESTIGATION` (and could be moved to `PENDING_REVIEW` via a plain status transition) with **no structured record of the investigation**: no summary, no activities/findings, no linked supporting documents or evidence, no identification of who performed the investigation or when it was submitted for review.
- `PENDING_REVIEW` could be set by any `CASES_UPDATE` user through `updateCase` with **zero completion gating** — a case could be "submitted for review" while completely empty.
- Nothing in the case payload carried investigator conclusions, outstanding issues, or a recommendation, so reviewers had to piece the investigation together from ad-hoc notes and raw document/evidence lists.
- There was **no notion of "investigation report"** anywhere (no field, endpoint, schema, or UI).

## 2. Corrected behavior

1. **STRUCTURED INVESTIGATION REPORT (subdocument on `Case`):**
   - New `Case.investigationReport` subdocument capturing: `summary`, `activities[]` (`description`/`date`/`performedBy`), `findings[]` (`description`/`severity`), `recommendation`, `outstandingIssues[]`, `aiAdvisoryNotes`, `supportingDocuments[]` (ref to this case's `Document`s), `supportingEvidence[]` (ref to this case's `Evidence`), `version`, and `updatedBy`/`updatedAt`/`submittedBy`/`submittedAt`.
   - **Versioning:** every save increments `version`; fields are deep-merged (a partial update preserves fields not resent), so edits read like a real working record.
   - **Supporting material is validated to belong to the case:** `reportRefsBelongToCase()` rejects any document/evidence referenced from a different case (400), preventing cross-case leakage/IDOR at the reference level. Serialization populates the refs so the UI shows title/number.
   - Recorded **who** authored the report (`updatedBy`) and **who/when** submitted it (`submittedBy`/`submittedAt`).
   - Explicitly excluded by design (scope guard): no `caseProved`, `isGuilty`/`isProven`, `aiProved` fields, no AI-decides-anything, no auto-conversion of documents into evidence.

2. **REPORT ENDPOINTS (both require `CASES_UPDATE` + case write-access, no IDOR):**
   - `PUT /api/cases/:id/investigation-report` — save/create the report (validated by `caseInvestigationReportSchema`; writes `INVESTIGATION_REPORT_UPDATED` to audit + timeline).
   - `POST /api/cases/:id/investigation-report/submit` — submit the completed investigation for review. Requires a **non-empty report summary**, validates the status transition, sets status `UNDER_INVESTIGATION → PENDING_REVIEW`, stamps `submittedBy`/`submittedAt`, writes `INVESTIGATION_REPORT_SUBMITTED` to audit + timeline.

3. **SUBMIT-AHEAD-OF-REPORT PREVENTION in the general status path:**
   - `updateCase` now refuses a **non-`SUPER_ADMIN`** to set `PENDING_REVIEW` while the case has no report summary (400). This plugs the "empty case submitted for review" hole at the general transition level too.
   - `SUPER_ADMIN` retains an audited administrative override (can set `PENDING_REVIEW` for genuinely administrative reasons) — consistent with existing admin overrides and with how the two real cases are held today.
   - An already-`PENDING_REVIEW` (or later-status) case cannot be submitted again (400).

4. **AUDIT (only additive, existing events untouched):** new events `INVESTIGATION_REPORT_UPDATED` and `INVESTIGATION_REPORT_SUBMITTED` — both recorded with actor, target case, and relevant metadata through the existing audited `caseService._recordAudit`/`_addTimeline` helpers.

5. **FRONTEND — `Investigation` tab on the case detail page:** new `InvestigationReportPanel.jsx` renders the real report from `caseService.getById` and real case-scoped `documentService`/`evidenceService` lists. It supports editing (summary, activities, findings, recommendation, outstanding issues, AI advisory notes, checkboxes to attach documents/evidence belonging to the case) and two actions: **Save Draft** and **Submit for Review** (disabled until a summary exists; submit is deliberately a separate, confirming action). Read-only once `PENDING_REVIEW`/`CLOSED`/`ARCHIVED`, or for users without `CASES_UPDATE`; shows version/updated-echo and the submitted-echo banner. **No fabricated/placeholder material** — if a case has no documents/evidence, the pickers show real empty states.

6. **SEPARATION OF DUTIES PRESERVED:** the IO that submits for review gains **no** approval authority — existing `_assertNoSelfApproval`/authority transitions are untouched, and a test asserts the IO cannot approve the case after submitting.

## 3. Business rules implemented

| Rule | Status | Where |
|---|---|---|
| BR-A — IO performs and records the investigation (summary, activities, findings, recommendation) | ✅ | `Case.investigationReport` subdocument; `upsertInvestigationReport` |
| BR-B — Verification/independent review only after the investigation is documented and submitted | ✅ | `submitInvestigation` requires non-empty summary + `→ PENDING_REVIEW` transition; `updateCase` non-admin `PENDING_REVIEW` gate |
| BR-C — Investigator's work is attributed (who wrote/submitted it, when) | ✅ | `updatedBy`/`updatedAt`, `submittedBy`/`submittedAt` |
| BR-D — Supporting material is scoped to the case (no cross-case references) | ✅ | `reportRefsBelongToCase()` (400 on foreign docs/evidence) |
| BR-E — Audit trail extended, not reused/overloaded | ✅ | additive `INVESTIGATION_REPORT_UPDATED`/`SUBMITTED` events |
| BR-F — Separation of duties intact (submitting ≠ approving) | ✅ | no change to `_assertNoSelfApproval`/approval rules; uploader/approver split unchanged |
| BR-G — No AI decisioning, no guilt/proof verdicts in the report | ✅ | no such fields/endpoints; AI notes are advisory text only |
| BR-H — SUPER_ADMIN administrative override preserved (auditable, existing pattern) | ✅ | `updateCase` bypass for `SUPER_ADMIN`, unchanged administrative permissions |

## 4. Files changed

| File | Change |
|---|---|
| `backend/src/utils/constants.js` | Added `AUDIT_EVENTS.INVESTIGATION_REPORT_UPDATED` + `INVESTIGATION_REPORT_SUBMITTED` (existing events untouched) |
| `backend/src/models/Case.js` | New `InvestigationActivitySchema`/`InvestigationFindingSchema`/`InvestigationReportSchema` (`_id:false`) + `investigationReport` field (default null) |
| `backend/src/services/case.service.js` | New `reportRefsBelongToCase()`/`cleanString()`/`cleanStringArray()` helpers; `upsertInvestigationReport()`; `submitInvestigation()`; non-admin `PENDING_REVIEW` report gate in `updateCase`; `getCaseById` populates report refs + serializes `investigationReport` |
| `backend/src/utils/validators.js` | New exported `caseInvestigationReportSchema` (all fields optional, bounded lengths, MongoId refs, ISO8601 dates) |
| `backend/src/controllers/case.controller.js` | New `upsertInvestigationReport`/`submitInvestigation` handlers |
| `backend/src/routes/case.routes.js` | `PUT /:id/investigation-report`, `POST /:id/investigation-report/submit` (both `PERMISSIONS.CASES_UPDATE`) |
| `backend/__tests__/case.management.test.js` | +21 tests (see §5); Document/Evidence jest mocks enabling DB-free case-scoped validation |
| `frontend/src/services/case.service.js` | `saveInvestigationReport(id, data)`, `submitInvestigationReport(id)` |
| `frontend/src/components/cases/InvestigationReportPanel.jsx` | **New** Investigation tab (edit/save/submit + read-only view; real case data only) |
| `frontend/src/components/cases/CaseDetail.jsx` | Added `Investigation` tab |

**Not touched:** workflow engine (`workflow.service`, routing/conditionals, approvals, `_assertNoSelfApproval`), document/evidence services, RBAC constants/permissions, importer, seeders, sensors, `caseRowFolder/`, the two real cases.

## 5. Tests performed

- Baseline before changes: backend full suite **14 suites / 514 tests PASS**.
- After changes: backend full suite **14 suites / 535 tests PASS** (514 + 21 new in `case.management.test.js`).
- Frontend production build: **PASS** (`npm run build`).

New scenarios (service-level, mocked models — **no fake business records written to the live DB**):

| Scenario | Verdict |
|---|---|
| IO upserts report on own case (summary/activities/findings/recommendation persist; version 1; timeline + audit `INVESTIGATION_REPORT_UPDATED`) | ✅ |
| Partial second save increments version and preserves fields not resent | ✅ |
| Supporting documents/evidence from **the same case** accepted | ✅ |
| Supporting doc/evidence from another case → 400 | ✅ |
| Unrelated officer upsert → 403 (IDOR) | ✅ |
| Auditor (read-only on cases) upsert → 403 | ✅ |
| Upsert on `CLOSED` case → 403 | ✅ |
| Submit moves `UNDER_INVESTIGATION → PENDING_REVIEW`, stamps submittedBy/At, timeline + audit `INVESTIGATION_REPORT_SUBMITTED` | ✅ |
| Submit without a report / empty summary → 400 | ✅ |
| Submit from `DRAFT` → 400 (invalid transition) | ✅ |
| Re-submit after already `PENDING_REVIEW` → 400 | ✅ |
| Unrelated officer submit → 403 | ✅ |
| Direct `updateCase` to `PENDING_REVIEW` without report → 400 (IO) | ✅ |
| Direct `updateCase` to `PENDING_REVIEW` with report → OK | ✅ |
| `SUPER_ADMIN` can set `PENDING_REVIEW` without report (override) | ✅ |
| IO cannot approve the case after submitting (no approval authority) | ✅ |
| `getCaseById` includes report; null when none | ✅ |
| Report has **no** `caseProved`/`isGuilty`/`isProven`/`aiProved` fields | ✅ |

## 6. Limitations / notes

- Approval of a `PENDING_REVIEW` case (Senior/Super review, legal/forensic/court routing, SLA/failure timers) is **Part 4+ and not implemented here** — `PENDING_REVIEW` remains reachable only via the report-submission path (or `SUPER_ADMIN` override), and no approval UI/backend was added.
- The report actively stores **whose case it is and who did the work**; it intentionally does **not** decide guilt or machine-prove anything. AI input is limited to a free-text advisory note.
- The two real cases remain untouched (no report, no status change) — this part only makes the mechanism available; nothing was migrated or auto-modified.
- `updateCase` gating applies to status writes (`status: PENDING_REVIEW`); the dedicated submit endpoint is the designed happy path. Other status transitions are unchanged and re-verified by the existing 535-test suite (workflow/page/emergency/document/evidence/etc.).

---

### Terminal summary

```
PART 3 COMPLETE — Investigation Stage & Investigation Report

Backend (14 suites / 535 tests PASS — 21 new, 0 regressions)
  + Case.investigationReport subdocument (summary, activities[], findings[],
    recommendation, outstandingIssues[], aiAdvisoryNotes, supportingDocuments[],
    supportingEvidence[], version, updatedBy/At, submittedBy/At)
  + PUT  /cases/:id/investigation-report          (CASES_UPDATE)
  + POST /cases/:id/investigation-report/submit   (CASES_UPDATE → PENDING_REVIEW)
  + updateCase: non-super-admin cannot set PENDING_REVIEW without a report summary
  + cross-case supporting refs rejected (case-scoped, IDOR-safe)
  + audit events: INVESTIGATION_REPORT_UPDATED, INVESTIGATION_REPORT_SUBMITTED

Frontend
  + InvestigationReportPanel (real case data; save draft / submit for review;
    read-only after PENDING_REVIEW; no fake material) — mounted as a CaseDetail tab
  + production build PASS

Scope guards honored
  no approval workflow · no caseProved/guilt/AI verdicts · no doc→evidence auto-conversion
  no fake records · caseRowFolder/ and the two real cases untouched
  separation of duties preserved (submitter ≠ approver) · Part 4+ NOT started
```