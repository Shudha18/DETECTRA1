# PART 2 COMPLETE — Case Creation & Ownership

> DETECTRA · PART 2 of the Real-World Investigation Workflow corrections.
> Scope: **case creation + ownership + creation-sensitivity authorization only.**
> Parts 3+ (workflow/entity status sync, conditional routing, closure/archive policy, AI routing) are explicitly **NOT** implemented here.

---

## 1. Previous behavior

- **Creator:** only `INVESTIGATION_OFFICER` and `SUPER_ADMIN` hold `cases.create`, and the creator is recorded as `createdBy` — that part was already correct.
- **Ownership gap:** creating a case did **not** make the creator the *investigator of record*. A freshly created case had `investigators: []`. If the creator was `SUPER_ADMIN`, `createdBy` pointed at the admin but no investigator existed until an assignment action — and, in practice, the real-data importer always ran as the first `SUPER_ADMIN`, so **both live real cases (`CASE-2026-000001`, `CASE-2026-000002`) were owned by `superadmin`** with empty investigators.
- **Sensitivity creation gate (hard-coded role special case):** `assertCreateSensitivity` rejected **any** `HIGHLY_CLASSIFIED` creation unless `user.role === SUPER_ADMIN`, *before* the clearance check. This made high-sensitivity creation a role special-case ("Only SUPER_ADMIN can create highly classified cases") instead of an authorization that any sufficiently-cleared account could satisfy. Under the clearance matrix (`CLEARANCE_BY_ROLE`), only `SUPER_ADMIN` has clearance 3, so in practice it was superadmin-only; the flaw was the *mechanism* (role hard-code) not the clearance math — and the message wrongly implied the *role* mattered rather than the *clearance*.
- **Importer:** `backend/import-real-cases.js` hard-coded `User.findOne({ role: SUPER_ADMIN })` and ran the whole pipeline (case `createdBy` + document upload attribution) as `SUPER_ADMIN`.

## 2. Corrected behavior

1. **INDEPENDENCE / OWNERSHIP (BR1, BR2, BR5, BR6):**
   - `createCase` sets `createdBy` to the **actual authenticated user** (unchanged) and, when the creator is the operational `INVESTIGATION_OFFICER`, additionally records them as **investigator of record** (`investigators: [user.id]`).
   - An operational case author = `INVESTIGATION_OFFICER` → `createdBy` = investigator → enters the investigation stage immediately accessible to them.
   - `SUPER_ADMIN` creating a case (legitimate administrative path) is **not** auto-added to `investigators` — the admin never becomes the automatic investigator/owner. An investigator is attached later through the normal, audited `cases.assign` flow. Reviewer roles are never seeded as owners at creation.
   - No new ownership architecture: the existing `createdBy` / `investigators` / `assignedOfficers` / `seniorOfficer` / `superOfficer` fields are reused as-is.
   - No RBAC permissions were removed/changed: `SUPER_ADMIN` retains every legitimate administrative permission.

2. **SENSITIVITY AUTHORIZATION (BR3):**
   - `assertCreateSensitivity` is now **purely clearance-based**: denied unless `CLEARANCE_BY_ROLE[role] >= SENSITIVITY_RANK[level]`. The hard-coded `SUPER_ADMIN`-only branch is gone.
   - Security requirements are **not reduced**: clearance ranks and the clearance matrix are untouched. An `INVESTIGATION_OFFICER` (clearance 0) still cannot create `CONFIDENTIAL`/`SENSITIVE`/`HIGHLY_CLASSIFIED`; `HIGHLY_CLASSIFIED` still requires clearance 3 (only `SUPER_ADMIN`).
   - The message now states the real reason ("Insufficient clearance…") rather than a role exemption.
   - **Elevation** for a case that must become `HIGHLY_CLASSIFIED` uses the **existing, audited mechanism**: the case is created at the creator's cleared level and escalated via the `cases.sensitivity` path (`updateCase`), which requires senior+ authority/super admin and writes `CASE_SENSITIVITY_CHANGED` to audit + timeline. No new elevation component was built because the existing one is clean and consistent with RBAC.
   - Principle encoded: *sensitivity controls who may create/access a case — it does not determine specialist routing.* (Workflow routing is Part 4, untouched.)

3. **REAL-DATA IMPORT (BR4, BR7):**
   - `backend/import-real-cases.js` no longer defaults to the first `SUPER_ADMIN`. It **requires** `--investigator <email>` (or `DETECTRA_IMPORT_INVESTIGATOR`), resolved deterministically by exact email to an active `INVESTIGATION_OFFICER` (no fabricated investigator). New real cases are created through the real `createCase` pipeline with that officer as `createdBy` + investigator of record.
   - **Idempotent + safe:** SHA-256 document gate (byte-level skip), exact-title case reuse, integrity re-verification, **no** `deleteMany`, **no** collection drop, **no** modification of files in `caseRowFolder/`.
   - **Existing real cases preserved:** because the earlier migration imported them as `SUPER_ADMIN`, a re-run **does not silently reassign** them. The importer logs an explicit warning and leaves ownership untouched; a deliberate transfer is an administrative `cases.assign` action and is audited separately (`CASE_ASSIGNED`/`CASE_REASSIGNED` with actor, case, previous/new owner info through the normal assignment + audit path).
   - Verified live: running `node import-real-cases.js --investigator investigation.officer@detectra.com` skipped both files (already imported), confirmed stored↔source SHA-256 integrity, created nothing, changed no ownership. Running without `--investigator` fails fast.

## 3. Business rules implemented

| Rule | Status | Where |
|---|---|---|
| BR1 — IO is the normal operational case creator; SUPER_ADMIN is not the default investigator | ✅ | `case.service.js createCase` (investigator-of-record only for IO; admin creators excluded) |
| BR2 — Ownership derived from authenticated user; access for the investigator; reviewers stay separate | ✅ | `createdBy` + `investigators` reuse; `isOnCase`/`canViewCase`/`buildAccessQuery` already grant the creator access |
| BR3 — Sensitivity = access control, not review routing; creation authorized by clearance; elevation stays clean/existing | ✅ | `assertCreateSensitivity` clearance-only; no `SUPER_ADMIN`-role special case; escalation via audited `cases.sensitivity` |
| BR4 — Importer deterministic, idempotent, explicit investigator selection, no fabricated investigator, no deletes/drops | ✅ | `import-real-cases.js` (explicit `--investigator`, exact-email resolution, hash gate, reuse, integrity recheck) |
| BR5 — Admin vs investigator separation maintained | ✅ | `SUPER_ADMIN` permissions untouched; admin never auto-investigator |
| BR6 — Separation of duties intact | ✅ | No change to `workflow.service._assertNoSelfApproval` or approval rules; creator-approver separation unchanged |
| BR7 — Existing real data preserved | ✅ | Two live real cases untouched (ownership preserved, no silent reassignment); files/hashes unchanged |

## 4. Files changed

| File | Change |
|---|---|
| `backend/src/services/case.service.js` | `assertCreateSensitivity` → clearance-based (removed SUPER_ADMIN role special-case); `createCase` → creator as investigator of record when `INVESTIGATION_OFFICER`; richer `CASE_CREATED` timeline + audit metadata (creatorRole, investigators) |
| `backend/import-real-cases.js` | Explicit `--investigator`/env selection of an active `INVESTIGATION_OFFICER`; no superadmin default; owner-aware case reuse with preserved-ownership warning; docs/headers updated |
| `frontend/src/components/cases/CaseForm.jsx` | Create-mode helper text clarifying the authenticated user becomes creator + investigator of record; reviewer/specialist roles assigned separately |
| `backend/__tests__/case.management.test.js` | +5 tests: IO becomes investigator of record; SUPER_ADMIN creating does not auto-join investigators; clearance-level creation rejection; senior cannot create operational cases; created case immediately accessible to creator |

**No other files changed** — the workflow engine, document/evidence services, RBAC constants, sensors, routes, and controllers are untouched.

## 5. Tests performed

- Baseline before changes: `case.management` + `rbac.integration` (58 tests) — PASS.
- After changes: full backend suite **14 suites / 514 tests PASS** (509 baseline + 5 new). Includes workflow (`workflow.management`, `workflow.page.regression`), document, evidence, AI, security/audit, emergency, user, rbac, constants — nothing regressed.
- Frontend production build: **PASS** (`npm run build`).
- Importer live verification: skip/idempotency + SHA-256 integrity for both real files; fail-fast without `--investigator`.

Security scenarios verified (service-level, mocked models — **no fake business records written to the live DB**):
- `INVESTIGATION_OFFICER` can create a case ✅
- `createdBy` == authenticated officer; officer becomes investigator of record ✅
- Creator can immediately access the case ✅
- Unauthorized investigator cannot access another officer's case (IDOR blocked + audited, existing test) ✅
- `SUPER_ADMIN` retains administrative access (view everything, create `HIGHLY_CLASSIFIED`) ✅
- Reviewer roles do not become owner (senior lacks `cases.create`; superadmin not auto-investigator) ✅
- Sensitivity access control remains enforced (IO blocked above clearance; admin allowed at max) ✅

## 6. Limitations / notes

- The two existing real cases (`CASE-2026-000001`, `CASE-2026-000002`) remain owned by `SUPER_ADMIN` by design (BR7 — no silent reassignment). A deliberate transfer must use the assignment API by a user with `cases.assign`.
- `HIGHLY_CLASSIFIED` creation still requires clearance 3 (only `SUPER_ADMIN` today). This is the intended security posture; escalation to `HIGHLY_CLASSIFIED` at the *case level* goes through the audited `cases.sensitivity` path, which is the designed elevation route.
- The demo seeders (`seed-detectra-demo.js` etc.) still create their labeled demo cases directly; they are explicitly demo data and out of scope for real-case ownership. Only `import-real-cases.js` (real data) was corrected.
- Workflow/status synchronization (F1), conditional routing (F2–F5), case-level specialist workflow (F6), closure gating (F10), and archive policy (F12) remain for later parts and were intentionally not touched.
`