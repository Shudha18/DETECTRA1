# Module 5 — Evidence Management & Chain of Custody

**Status: COMPLETE** — backend green (232/232 tests), frontend clean build, live API smoke test fully verified (35/35 checks).

## 1. Scope

Module 5 delivers a tamper-evident evidence management subsystem for the investigative platform:

- Register evidence against an existing case with validated file intake (SHA-256 fingerprinted, stored in secure storage).
- Full chain-of-custody lifecycle: register → transfer → accept → examine → seal/unseal → release/return → archive.
- Cryptographic chain hashing (`previousEventHash` → `eventHash`) so any tampering is detectable by recomputation.
- Integrity verification of the stored artifact and verification of the chain of custody.
- Deduplication via file content hash (reject duplicate uploads with HTTP 409).
- RBAC enforced on every action; case ACL (assigned officer / senior / super admin) enforced via the existing `caseAccess` helper; sensitivity-to-clearance checks.
- Full audit trail integrated with the existing audit-logging service.

## 2. Backend Implementation

### 2.1 Files created/modified

| File | Purpose |
| --- | --- |
| `backend/src/models/Evidence.js` | Evidence document schema + indexes |
| `backend/src/models/ChainOfCustody.js` | Immutable custody event log |
| `backend/src/models/EvidenceCounter.js` | Atomic sequence for `EVD-YYYY-NNNNNN` |
| `backend/src/services/evidence.service.js` | Core business logic (1500 lines) |
| `backend/src/controllers/evidence.controller.js` | 21 HTTP handlers |
| `backend/src/routes/evidence.routes.js` | Route wiring + permission middleware |
| `backend/src/utils/evidenceType.js` | Shared type/status/custody metadata re-exports |
| `backend/src/utils/constants.js` | Evidence permissions, statuses, transitions, custody events, audit events |
| `backend/__tests__/evidence.management.test.js` | 76-test suite (75 test cases) |

### 2.2 Data model

**Evidence** carries identifying metadata (`evidenceNumber`, `evidenceId` UUID), origin (case, collector, time, location, method), the sealed file facts (`mimeType`, `fileSize`, immutable `fileHash {algorithm:SHA-256, hash, timestamp, computedBy}`), lifecycle state (`status`, `currentCustodian`/`currentCustodianRole`, `integrityStatus`, `sealedAt`/`sealedBy`), examination record, parent/root links for derived evidence and source-document links, plus `isActive` for soft deletion. No secrets leak: `storageReference`/`storedFileName` are stored but never serialized out of the API.

**ChainOfCustody** is an append-only log of events (`EVIDENCE_REGISTERED`, `EVIDENCE_RECEIVED`, `EVIDENCE_TRANSFERRED`, `EVIDENCE_ACCEPTED`, `EVIDENCE_RELEASED`, `EVIDENCE_RETURNED`, `EVIDENCE_SEALED`, `EVIDENCE_UNSEALED`, `EVIDENCE_EXAMINATION_STARTED`, `EVIDENCE_EXAMINATION_COMPLETED`, `EVIDENCE_ARCHIVED`, `EVIDENCE_INTEGRITY_CHECKED`). Every event records from/to custodian (+role), performer, timestamp, reason, the current content hash, and a tamper-evident link:

```
eventHash         = sha256(previousEventHash | evidenceId | eventType | from | to | integrityHash | timestamp | reason)
previousEventHash = hash of the prior event for the same evidence
```

`verifyChain(evidenceId)` recomputes the chain and returns `{ valid, eventsChecked, brokenAt }`, and logs `EVIDENCE_CHAIN_VERIFIED` on success or `EVIDENCE_CHAIN_INTEGRITY_FAILURE` on a break.

### 2.3 Numbering

Evidence numbers are generated atomically (`EvidenceCounter` findOneAndUpdate with `$inc`): `EVD-2026-000007` format, per-year sequence, guaranteed unique.

### 2.4 Lifecycle state machine

Statuses: `REGISTERED`, `IN_CUSTODY`, `UNDER_EXAMINATION`, `TRANSFERRED`, `RETURNED`, `SEALED`, `RELEASED`, `ARCHIVED`. Transitions are whitelisted in `EVIDENCE_STATUS_TRANSITIONS` (backend-enforced; the UI cannot force an illegal move). Key semantics:

- **Registration** creates an `EVIDENCE_RECEIVED` custody event and sets the current custodian to the uploader.
- **Transfer** records the intended recipient in an `EVIDENCE_TRANSFERRED` event but **does not change the current custodian** — custody remains with the current holder until the recipient accepts. Only the recorded recipient (or SUPER_ADMIN) may accept, so a third party cannot hijack custody.
- **Acceptance** moves status to `IN_CUSTODY`, custodian to the recipient, and writes `EVIDENCE_ACCEPTED`.
- **Examination** (`start`/`complete`) tracks purpose, notes, and result reference.
- **Sealing** freezes the artifact for court/manner submission; unsealing requires the sealer or SUPER_ADMIN. Sealed download is gated only at the UI level (`_accessFlags`), preferring availability over a hard API block (documented in `_requireUnsealed`).
- **Archive** is terminal; **soft delete** is reserved for SUPER_ADMIN (`DELETE /evidence/:id` guarded by `requireRole(SUPER_ADMIN)`).

### 2.5 File intake & integrity

- `multer` memory storage → SHA-256 computed → buffer written to the secure storage layer; files never land in a public/temp directory.
- Accepted MIME types come from the shared `MIME_ALLOWLIST`; max file size 50 MB (`MAX_FILE_SIZE`); disallowed type/file-too-large → 400.
- Dedup: an active Evidence whose `fileHash.hash` matches is reported as a duplicate → **409**; the server logs `EVIDENCE_DUPLICATE_DETECTED`.
- `POST /evidence/:id/verify-integrity` recomputes the stored file's hash via streaming and compares it to the immutable hash → `{ intact, storedHash, calculatedHash, checkedAt }` (or `{ missingFile: true }`). Mismatches/missing files set `integrityStatus` to `MISMATCH`/`FILE_MISSING`, flag `tamperFlaggedAt/By`, append an `EVIDENCE_INTEGRITY_CHECKED` event, and log `EVIDENCE_INTEGRITY_MISMATCH`. A mismatch triggers an immediate custody event to preserve evidence history.

### 2.6 Access control

- Every evidence action is guarded by route-level `requirePermission(...)` (13 evidence permissions) plus service-level checks.
- `_assertCanAccess` combines the evidence's case ACL (`caseAccess.canViewCase`) with permission checks; non-authorized teams get 403.
- **Sensitivity check**: a case's evidence cannot be more sensitive than the case (`SENSITIVITY_RANK[evidence.sensitivity] <= SENSITIVITY_RANK[case.sensitivity]`, else 400).
- **Clearance check on transfer**: recipient clearance must be ≥ evidence sensitivity (unless SUPER_ADMIN), else 403.
- SUPER_ADMIN may always access; AUDITOR gets view/download/intact-checks but no mutating evidence powers.

### 2.7 RBAC matrix (final, per `constants.js`)

| Permission | SUPER_ADMIN | SUPER_OFFICER | SENIOR_OFFICER | INVESTIGATION_OFFICER | FORENSIC_OFFICER | LEGAL_OFFICER | AUDITOR |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| evidence.view / create / update / download | ✓ | ✓ | ✓ | ✓ | ✓ | view only | view + verify |
| evidence.transfer | ✓ | ✓ | — | — | ✓ | — | — |
| evidence.accept / release / examine | ✓ | ✓ | ✓ | ✓ | ✓ | — | — |
| evidence.seal / unseal / archive | ✓ | ✓ | ✓ | — | — | — | — |
| evidence.verify_integrity / verify_chain | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ |
| Soft delete (`DELETE /evidence/:id`) | ✓ (requireRole) | — | — | — | — | — | — |

Conforms to the pre-existing `rbac.integration.test.js` contract (transfer is exclusive to SUPER_OFFICER and FORENSIC_OFFICER among non-super-admins).

### 2.8 API surface (`backend/src/routes/evidence.routes.js`, mounted at `/evidence`)

```
GET    /dashboard                        evidence view    -> summary counts
GET    /                                 evidence view    -> paginated/searchable list
POST   /                                 evidence create  -> register (multipart)
GET    /:id                              evidence view    -> detail + custody + activity
GET    /:id/custody                      evidence view    -> custody chain
GET    /:id/activity                     evidence view    -> recent activity
GET    /:id/download                     evidence download
GET    /:id/preview                      evidence view
PUT    /:id                              evidence update
POST   /:id/transfer                     evidence transfer
POST   /:id/accept                       evidence accept
POST   /:id/release                      evidence release
POST   /:id/return                       evidence release
POST   /:id/examination/start            evidence examine
POST   /:id/examination/complete         evidence examine
POST   /:id/seal                         evidence seal
POST   /:id/unseal                       evidence unseal
POST   /:id/verify-integrity             evidence verify_integrity
POST   /:id/verify-chain                 evidence verify_chain
POST   /:id/archive                      evidence archive
DELETE /:id                              requireRole(SUPER_ADMIN) -> soft delete
```

All responses use the standard `{ success, message, data }` envelope; auth errors -> 401, forbidden -> 403, validation -> 400, not found/inactive -> 404.

### 2.9 Audit events

Every action logs to the existing audit service: `EVIDENCE_REGISTERED`, `EVIDENCE_VIEWED`, `EVIDENCE_DOWNLOADED`, `EVIDENCE_UPDATED`, `EVIDENCE_SENSITIVITY_CHANGED`, `EVIDENCE_DUPLICATE_DETECTED`, `EVIDENCE_TRANSFERRED`, `EVIDENCE_ACCEPTED`, `EVIDENCE_RELEASED`, `EVIDENCE_RETURNED`, `EVIDENCE_EXAMINATION_STARTED/COMPLETED`, `EVIDENCE_SEALED`, `EVIDENCE_UNSEALED`, `EVIDENCE_ARCHIVED`, `EVIDENCE_INTEGRITY_CHECKED/MISMATCH`, `EVIDENCE_CHAIN_VERIFIED/INTEGRITY_FAILURE`, `EVIDENCE_DELETED`, `EVIDENCE_UNAUTHORIZED_ACCESS_ATTEMPT`, `EVIDENCE_REPORT`.

## 3. Frontend Implementation

- `frontend/src/services/evidence.service.js` — typed client for the full API surface (including multipart register and streamed download).
- `frontend/src/utils/evidenceOptions.js` — type/status/custody-event option lists, status and integrity color maps, label helpers.
- `frontend/src/utils/constants.js` — mirrors the 13 evidence permissions.
- `frontend/src/components/evidence/EvidenceUpload.jsx` — registration form (case, type, sensitivity, category, source, collection method/location, description, file) with `fixedCaseId` support for in-case registration.
- `frontend/src/components/evidence/EvidenceList.jsx` — dashboard table with type/status/search filters, pagination, and a Register Evidence modal.
- `frontend/src/components/evidence/EvidenceDetail.jsx` — overview + chain-of-custody tabs, integrity & chain verification, download, and every lifecycle action (transfer/accept/release/return/examination start·complete/seal/unseal/archive/delete/edit) gated by the user's `_accessFlags`.
- `frontend/src/components/evidence/ChainOfCustody.jsx` — timeline rendering of events incl. hashes.
- `frontend/src/pages/evidence/EvidencePage.jsx` — summary cards (total / in custody / under examination / sealed / integrity issues) + `<EvidenceList />`.
- `frontend/src/components/cases/CaseDetail.jsx` — Evidence tab wired in via `renderEvidence` (`case === 'evidence'`).

Production build verified clean: `Compiled successfully`.

## 4. Test Results

### 4.1 Unit/integration (Jest, in-memory Mongo)

```
Test Suites: 7 passed, 7 total
Tests:       232 passed, 232 total   (Time: ~1.1s)
```

Including:
- `evidence.management.test.js` — 75 tests covering registration, dedupe 409, number generation, RBAC, case ACL, custody events & hashing, transfer/accept semantics, examination, seal/unseal, release/return, archive, soft delete, integrity (intact / mismatch / missing), chain verification, sensitivity/clearance guards, serialization safety.
- `rbac.integration.test.js` — the pre-existing static contract that forced the transfer-permission alignment (all green).

Notable correctness fixes surfaced by tests:
- `_latestCustodyEvent` now selects `toCustodian toCustodianRole`, fixing a production bug where the intended recipient was always undefined.
- Seeded custody events were future-dated relative to new events, so a seed ACCEPTED event could outrank a new TRANSFERRED event as "latest"; fixtures now use past-dated timestamps.
- Chain `findOne().select()` mock projects the custodian fields.

### 4.2 Live API smoke test (real backend on :5005, real Mongo)

Automated script exercising admin login, temp officer creation + case assignment, evidence registration (multipart), duplicate 409, detail/custody/activity, download byte-verify, integrity verify, chain verify, transfer (custodian unchanged until accept), recipient login + accept, examination start/complete, seal/unseal, archive, all error paths, super-admin soft delete, and cleanup.

**Result: 35 passed, 0 failed.**

The smoke run also validated operational behavior of the shared middleware (401 without token, rate limiter at 100 req/15 min per IP) and the case-assignment prerequisite for transfer acceptance.

## 5. Verification Runbook

```bash
# Backend tests
cd backend && npx jest --forceExit

# Evidence suite only
cd backend && npx jest __tests__/evidence.management.test.js

# Frontend build
cd frontend && CI=false npx react-scripts build

# Restart backend, then live smoke (script kept at /tmp/mod5_smoke.js, run from backend dir)
kill $(lsof -tiTCP:5005); nohup zsh /tmp/start_be.sh > /tmp/be5.log 2>&1 &
```

## 6. Notes / Operational Findings

- The global rate limiter (`rateLimiter.js`) persists counts in-process (100 req / 15 min / IP); repeated local smoke runs can trip 429s — restart the backend to reset, or re-run the smoke after the window.
- Soft-deleted users and evidence retain their unique email / hash keys; smoke scripts should use unique payloads per run (the shipped script does).
- Sealed evidence download is deliberately allowed by the API and disabled in the UI via `canAccess('download')`; the seal merely flags the status, it does not hard-block reading.