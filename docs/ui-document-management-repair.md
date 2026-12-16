# DETECTRA — Document Management UI Repair

Section 2 of the **UI Functional Repair** pass: make the **Document Management
& Secure Upload** pages fully functional and professional with real,
role-scoped data — no blank/empty pages. Only the Document module was touched;
other modules and dashboards are untouched (Case Management from Section 1 is
intact and was not rebuilt).

## Problem
- `/documents` rendered an empty table: the DETECTRA database held
  **0 documents** (upload storage was empty and no document records existed),
  so the pre-built UI had nothing to show.
- The Documents UI predated the DETECTRA glass design used by the
  SUPER_ADMIN dashboard (ambient grid background, cyan accents,
  `detectra-glass-card`, `detectra-input`, `detectra-btn-primary`).
- No document stats existed for the page header tiles.

## Changes

### Backend — demo data (`backend/seed-detectra-documents.js`, new)
- New idempotent document seeder. Links **22 realistic demo documents** to the
  existing demo cases (matched by case title).
- **Real binary files**: writes actual PDF/PNG bytes through the storage
  service (`storage.save`) so **preview, download and SHA-256 integrity
  verification all work end-to-end** (integrity check returns `INTACT`).
- Uses the `DocumentCounter` sequence (`DOC-YYYY-NNNNNN`).
- Realistic lifecycle spread: `VERIFIED` (7), `PENDING_REVIEW` (6),
  `UPLOADED` (4), `CORRECTION_REQUIRED` (2), `REJECTED` (1),
  `ARCHIVED` (1), `AI_PROCESSED` (1, part of a version chain).
- **Versioning demo**: *Chop-shop search memo* (v1, current=false) and
  *Chop-shop search memo (corrected)* (v2, current=true, parentDocumentId=v1);
  the viewer's Versions panel lists both.
- Verification history, verification statuses and reasons, tags, categories,
  and sensitivity levels populated for realism.
- **No fabricated AI content**: `aiResults` stays `null`; only `aiStatus`
  status enums are set (`NOT_STARTED` / `COMPLETED` / `FAILED` matching the
  stored lifecycle). The AI panel in the viewer still shows its honest
  "No AI results yet" state because the AI service is offline.
- **Idempotent** — matched by (caseId + title) on re-run; skips existing docs.
  No `deleteMany`. Verified: re-run creates 0, skips 22.
- Files are attached only to active/non-archived cases; the archived arson
  case carries one archived COURT_DOCUMENT for the Archive status.

### Frontend — DETECTRA glass restyle
- **`pages/documents/DocumentListPage.jsx`** — ambient grid + midnight-gradient
  backdrop, "Document Vault / SECURE STORAGE" header, same pattern as Cases.
- **`components/documents/DocumentList.jsx`** — glass stat tiles (Total,
  Verified, Pending Review, AI Processed, Rejected, Archived), glass filter
  bar (search with magnifier, type / status / sensitivity selects that
  auto-apply and reset to page 1, cyan Search button), `detectra-btn-primary`
  **Upload Document** gated on `documents.upload`, glass results table with
  cyan title link, glass status/sensitivity pills, icon actions
  (View / Download / Archive gated by `access.canDownload` /
  `access.canArchive`), **error banner with Retry**, styled empty state,
  pagination, live "N total" counter, and a "case scope" marker when embedded
  in a case.
- **Stat tiles are real, RBAC-scoped data**: each bucket is a lightweight
  `limit:1` list query (`Promise.allSettled`, non-blocking), so numbers reflect
  exactly what the logged-in user is cleared to see (SA sees 22 total; the
  Investigation Officer sees 7). No hard-coded numbers and no fabricated data.
- **`components/documents/DocumentUpload.jsx`** — glass inputs/selects,
  file-picker surface with paperclip icon and inline selected-file meta
  (size, 50 MB limit note), glass submit (gradient) and cancel buttons.
  All existing validation and logic retained; multipart fields unchanged.
- **`pages/documents/DocumentUploadPage.jsx`** — glass wrapper page for the
  standalone `/documents/upload` route.
- **`components/documents/DocumentViewer.jsx`** — swappped card containers to
  dark glass panels, glass pills (status/sensitivity), cyan links, glass
  buttons/inputs/modals; all logic, access-flag checks, versioning, integrity,
  verification, workflow panel and AI-advisory panel untouched.

### Shared components
- None modified. The shared `Table`, `StatusBadge`, `Modal`, `LoadingSpinner`
  used by other modules were left untouched.

## Verification
- `backend/seed-detectra-documents.js` — 22 created; re-run idempotent (0 new).
- `GET /documents` (SUPER_ADMIN) → `total: 22`, `pages: 8`.
- `GET /documents` (INVESTIGATION_OFFICER) → `total: 7` (NORMAL clearance +
  accessible cases only) — RBAC respected.
- Preview returns a real `application/pdf` stream (200); SHA-256 integrity
  check returns `INTACT` against the stored hash.
- Live upload via the multipart endpoint (IO role) → `DOC-2026-000028` created;
  same-file re-upload → 409 "Duplicate document detected". Smoke doc
  soft-deleted as SUPER_ADMIN (IO delete rejected with 403), demo set back to
  exactly 22.
- Version chain lists v1 (current=false) + v2 (current=true).
- Frontend: `CI=true npm run build` **GREEN**.
- Backend: **492/492** tests pass (14 suites).
- Headless Chrome (CDP) smoke:
  - SUPER_ADMIN `/documents` — stats 22 / 7 / 6 / 1 / 1 / 1 (match seeded
    data), 10 rows rendered, viewer modal opens with full detail, **0
    exceptions**.
  - INVESTIGATION_OFFICER `/documents` — 7 scoped rows, stats 7 / 3 / …,
    viewer opens, **0 exceptions**.
  - Case Detail → Documents tab (`/cases/:id`) — 3 case-scoped docs with
    scoped stats and "case scope" tag, **0 exceptions**.

## Known notes
- Document stat tiles use small RBAC-scoped list queries (no dedicated stats
  endpoint exists in the backend); a failed tile never blocks the page.
- AI analysis is shown only when the AI service is online; the viewer honestly
  reports "No AI results yet" otherwise (no fabricated results).