# DETECTRA — Evidence Management & Chain of Custody UI Repair

Section 3 of the **UI Functional Repair** pass: make the **Evidence Management
& Chain of Custody** pages fully functional and professional with real,
role-scoped data — no blank/empty pages. Only the Evidence module was touched;
Case Management (Section 1) and Document Management (Section 2) are intact and
were not rebuilt.

## Problem
- `/evidence` rendered an empty table: the DETECTRA database held
  **0 evidence records** (evidence storage was empty, so the pre-built UI had
  nothing to show and no custody chains / integrity checks to display).
- The Evidence UI predated the DETECTRA glass design (ambient grid
  background, cyan accents, `detectra-glass-card`, `detectra-input`,
  `detectra-btn-primary`) — it used the old slate/grey styling unlike the
  SUPER_ADMIN dashboard and the repaired Sections 1–2 pages.

## Root Cause
Identical to Sections 1–2: no demo evidence existed in the database. The
entire evidence backend already existed and was correct (routes/controller/
service/models including tamper-evident `ChainOfCustody`);
`GET /evidence/dashboard` returns per-status `summary`, and the frontend API
client (`evidence.service.js`) already wrapped every endpoint. Only data was
missing.

## Changes

### Backend — demo data (`backend/seed-detectra-evidence.js`, new)
- New **idempotent evidence seeder**. Creates **22 realistic evidence items**
  across the existing demo cases (matched by case title).
- **Real binary files**: writes actual PDF/PNG bytes through the storage
  service so **download, SHA-256 hashing and integrity verification all work
  end-to-end** (verify returns `INTACT`, stored hash == calculated hash).
- Uses the `EvidenceCounter` sequence (`EVD-2026-NNNNNN`).
- Realistic lifecycle spread per dashboard:
  `total 22 · inCustody 6 · underExamination 5 · sealed 5 · released 2 ·
  returned 2 · archived 2 · registered 0`, 3 items seeded `INTACT`
  (integrity-checked), `integrityIssues 0`.
- **Tamper-evident custody chains on every item** (3–5 events each),
  e.g. `REGISTERED → TRANSFERRED → ACCEPTED → ARCHIVED`, recording
  from/to custodians + roles, performed-by, reason, notes, location,
  per-event SHA-256 integrity hash and linked `eventHash` /
  `previousEventHash`. Once events are stored, hash recomputation from the
  stored document must match the chain (`verify-chain` → `valid: true`).
- Source-document traceability: evidence linked to its source document where
  realistic (e.g. seized-phone summaries linked to the phone report PDF).
- **No fabricated AI content**: no AI fields touched.
- **No `deleteMany`**; cleanup was scoped only to records created by this
  seed (the evidence collection was verified empty before seeding).
- **Idempotent** — matched by (caseId + title); re-run creates 0, skips 22.

### Integrity / hash-chain correctness (seed timing bug fixed)
- First seed run produced custody `eventHash` values that failed the
  backend's canonical recomputation (`verify-chain` → `valid:false,
  brokenAt:0`). Root cause: the seed computed each event hash against
  `timestamp: undefined` (the stored timestamp was defaulted at insert time,
  so the stored doc no longer matched the hashed payload).
- Fixed by resolving `ev.timestamp` **before** hashing, then re-running the
  seed. `verify-chain` now returns `valid: true` over the whole chain, and
  stays valid after the service appends its own
  `EVIDENCE_INTEGRITY_CHECKED` custody event (e.g. `eventsChecked: 5,
  brokenAt: null`).

### Frontend — glass restyle (5 files, logic preserved)
- `frontend/src/pages/evidence/EvidencePage.jsx` — DETECTRA glass hero
  (`Evidence Management · SECURE EVIDENCE & CHAIN OF CUSTODY`) + 6 live
  stat tiles driven by `GET /evidence/dashboard` (Total / In Custody / Under
  Examination / Sealed / Integrity Checked / Integrity Issues) with an honest
  "Dashboard stats unavailable." fallback instead of a broken block.
- `frontend/src/components/evidence/EvidenceList.jsx` — glass stat strip
  (live, RBAC-scoped per-status counts), search / type / status / sensitivity
  filter bar, Register Evidence (gated `evidence.create`), `detectra-glass`
  results table with status / sensitivity / integrity pills, custodian, size
  and registered dates, pagination, empty state and a visible
  error + Retry banner (no silent blanks).
- `frontend/src/components/evidence/EvidenceDetail.jsx` — glass modal:
  Overview panels (Details / File & Custody / Integrity & Sealing /
  Traceability), SHA-256 shown, current custodian, source-document link,
  live **Verify Integrity** and **Verify Chain** banners (green INTACT/valid
  vs red mismatch with broken-at index), and RBAC-gated action buttons
  (Download / Edit / Transfer / Accept / Release / Return / Start or Complete
  Exam / Seal / Unseal / Archive / Delete) driven by the backend `access`
  flags; `SUPER_ADMIN`-only Delete.
- `frontend/src/components/evidence/ChainOfCustody.jsx` — glass vertical
  timeline of custody events with event-type pill, custodians, reason/notes/
  location, per-event integrity hash (fingerprint icon), and readable
  `eventHash` / `previousEventHash`.
- `frontend/src/components/evidence/EvidenceUpload.jsx` — glass multipart
  registration form (file, case, title, type, sensitivity, source, collection
  details, tags, description) with validation toasts.

## Verification (live, not mocked)
| Check | Result |
| --- | --- |
| `GET /evidence/dashboard` (SA) | `22` total; `6` inCustody; `5` underExam; `5` sealed; `2` released; `2` returned; `2` archived; `0` integrityIssues |
| `GET /evidence` (SA) | total 22, 8 pages |
| `POST /:id/verify-integrity` | `intact:true`, `storedHash === calculatedHash` (`cb5079…bd5c7`) |
| `POST /:id/verify-chain` | `valid:true`, `eventsChecked:5`, `brokenAt:null` (incl. service-appended integrity-check event) |
| `GET /evidence` (IO) | total `8` — only NORMAL items on IO's cases; CONFIDENTIAL/SENSITIVE hidden |
| `DELETE /evidence/:id` (IO) | `403 Insufficient role permissions.` |
| Seed re-run | `22 created → 0 created, 22 already existed` |
| Frontend build | `CI=true npm run build` — compiled successfully |
| Backend tests | `npm test -- --runInBand` — **492/492 passed** (unchanged baseline) |
| Headless Chrome (SA `/evidence`) | header, tiles, records render; detail modal shows number/SHA-256/actions; Chain tab shows hashes; **0 exceptions** |
| Headless Chrome (IO `/evidence`) | scoped rows render, confidential arson item hidden; **0 exceptions** |
| UI Verify Chain button | banner `Chain valid: true · Events checked … integrity chain verified end-to-end` |
| UI Verify Integrity button | banner `Integrity: INTACT · Stored SHA-256 matches computed hash` |

## Files Touched
- `backend/seed-detectra-evidence.js` (new) — idempotent demo evidence +
  custody-chain seeder.
- `frontend/src/pages/evidence/EvidencePage.jsx`
- `frontend/src/components/evidence/EvidenceList.jsx`
- `frontend/src/components/evidence/EvidenceDetail.jsx`
- `frontend/src/components/evidence/ChainOfCustody.jsx`
- `frontend/src/components/evidence/EvidenceUpload.jsx`

No backend service/route/model/permission changes were required — the
existing evidence API was already correct and is reused as-is.

## RBAC & Security Notes
- Rows and actions are fully driven by the backend `access` object
  (`canView/canDownload/canCheckIntegrity/canVerifyChain/canUpdate/…`) and
  the `evidence.*` permissions; the UI never hardcodes what a role may do.
- Integrity results come only from the backend's real SHA-256
  recomputation; nothing is fabricated in the UI.
- The `EvidenceDetail` modal is opened only when `access.canView !== false`;
  the backend independently enforces clearance on the detail endpoint.