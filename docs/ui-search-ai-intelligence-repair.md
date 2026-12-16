# Section 6 — Intelligence Search & AI Analysis (UI Functional Repair)

## Overview
Makes DETECTRA's intelligence surfaces fully functional end-to-end while reusing the existing
backend Search/RAG/AI pipeline and the Python AI service. Previously the Search page was an
unbranded stub, the AI Analysis page used a dialog-based stub whose DB indexes were empty, and
no AI-status honesty, source attribution or role-scoped filtering was surfaced in the UI.

## Scope
Only the Intelligence Search and AI Analysis module was repaired. Backend authorization, RBAC/ACL,
sensitivity scoping, audit and the engine/search/RAG service code were not rebuilt — only two real
integration gaps were fixed (empty SearchIndex, missing RAG conversation persistence) plus a
source-payload enrichment (`caseId`) so result links resolve to real routes. Cases, documents,
evidence, dashboards, audit, security, sharing and women-safety modules were not rebuilt.

## Root causes
1. **Empty SearchIndex** — the seed scripts created cases/documents/evidence through model-direct
   writes (`Document.create`/`Case.create`), bypassing the `searchService.index*` hooks that the
   AI/search engine reads. The `SearchIndex` collection held ~2 rows, so keyword/hybrid search
   returned nothing; the UI was therefore never exercised with real data.
2. **RAG conversation persistence gap** — `aiController.ragQuery` never called
   `searchService.addMessage`, so the conversations persisted no user/assistant messages (only the
   conversation row existed).
3. **Stub UI** — `AIDashboard.jsx` was a 4-line placeholder ("AI Analysis module coming soon") and
   the Search page rendered a minimal, unstyled input without results, filters, mode, status,
   empty states or sensitivity labels.
4. **Broken deep links** — result cards linked to `/documents/:id` and `/evidence/:id`, but no such
   routes exist (entity viewers live inside `/cases/:id`); those links 404'd.
5. **No honest AI-offline handling** — nothing probed the Python AI service; the tool implied
   intelligent analysis even when the service was down.

## Changes

### Backend
- `backend/src/services/search.service.js`
  - Result mapping now carries `caseId` for every chunk and passes `eventId` through from
    `metadata` (used by the Emergency result card).
- `backend/src/controllers/ai.controller.js`
  - `ragQuery` now persists the user question and the assistant answer (with their source list,
    each item now also carrying `caseId`) via `searchService.addMessage` when a `conversationId`
    is supplied.
- `backend/seed-search-index.js` (new, idempotent, safe)
  - Backfills the `SearchIndex` **through the real engine** (`searchService.indexCase /
    indexDocument / indexEvidence`), so embeddings/chunking/sourceId semantics are identical to the
    live pipeline.
  - Queries the `Case` model on `deleted.isDeleted !== true` (the model has no `isActive`).
  - Result: **11 CASE + 22 DOCUMENT + 21 EVIDENCE = 54 indexed chunks**; a re-run only upserts
    missing chunks (verified, no duplicates).

### Frontend
- `frontend/src/pages/SearchPage.jsx` — glass "Intelligence Search" hero with subtitle
  "Search authorized cases, documents, evidence, OCR records, timelines and investigation
  intelligence.", a search bar with clear + Search, a mode segmented control
  (HYBRID / KEYWORD / SEMANTIC), a Filters panel (Source Type, Case, From, To — only the
  parameters the backend supports), active-filter chips, quick suggestion chips, a skeleton while
  loading, exact empty state "No matching authorized results." and error state
  "Unable to load intelligence data." + Retry, a real results-summary line, pagination, and a
  footer disclaimer. All data comes from the live `/ai/search` endpoint — no fabricated counts.
- `frontend/src/components/ai/SearchResults.jsx` — rebuilt as authoring surface: `SOURCE_META`
  (CASE/DOCUMENT/EVIDENCE/EMERGENCY) with type badges and sensitivity pills
  (CONFIDENTIAL/SENSITIVE/HIGHLY_CLASSIFIED), a ResultCard with score, matched-by and snippet, and
  per-result deep links. **Document and Evidence results now link to their parent case
  (`/cases/:caseId`, falling back to the list route) because no `/documents/:id` or `/evidence/:id`
  route exists**; Emergency links resolve via `eventId`.
- `frontend/src/hooks/useAiServiceStatus.js` (new) — probes the Python AI service
  (`/health` + `/api/process/health`) and returns `unknown / online / degraded / offline`, surfaced
  honestly in the UI ("The AI service is currently unavailable." with a Recheck action).
- `frontend/src/components/ai/AIAssistant.jsx` — 3-pane workspace (conversations | chat | sources),
  "DETECTRA Intelligence Assistant", "Ask the Intelligence Assistant a question to begin." empty
  state, suggestion chips, per-answer **Sources (n)** jump-to-sources, a Sources & Citations panel
  showing cited authorized records with relevance scores, case-context header link, and an advisory
  footer ("AI-assisted advisory — requires human review.").
- `frontend/src/components/ai/AIDashboard.jsx` — rebuilt from the stub: AI Service status card
  (Available/Degraded/Unavailable + Recheck, driven by the real probe), the `AIAssistant` workspace,
  and a "Document AI Analysis" panel fed by the live `/documents` endpoint showing document number,
  sensitivity pill and real AI status; documents now link to their parent case instead of a
  non-existent `/documents/:id` route; exact empty state "No authorized intelligence records
  found."
- `frontend/src/pages/ai/AIAnalysisPage.jsx` — glass hero ("AI Analysis", "AI-assisted investigation
  intelligence workspace.") + `AIDashboard`. Route stays protected by `documents.verify` (no ACL
  weakening).
- `frontend/src/components/common/Sidebar.jsx` — "Search" → **"Intelligence Search"**.
- `frontend/src/components/documents/DocumentViewer.jsx` — unprocessed documents now show the exact
  message "AI analysis is not yet available for this document. Click Run AI Analysis to process it."
  instead of implying a result exists.

## Verified behavior
- **Search runs on real data** — SA search "fraud" returns the FIR, evidence and the Banking Fraud
  Ring case with per-result relevance and sensitivity labels; summary line shows the true bounded
  count.
- **Sensitivity/scope (security, verified live)**:
  - IO search "fraud" returns only NORMAL records from permitted cases (000001/000006/000008/
    000009); no CASE-2026-000002 leakage.
  - IO search filtered to the SENSITIVE case (CASE-2026-000004) → 0 results; the Case filter
    dropdown itself omits SENSITIVE/unauthorized cases.
  - IO `/ai/rag` scoped to unauthorized case 000002 → `contextFound:false`, 0 sources, and an
    honest fallback answer (no fabricated context).
- **Conversation persistence (real integration)** — after an assistant exchange, the conversation
  message list contains the user question and the assistant answer with its source citations
  (previously only the empty conversation row existed).
- **AI-status honesty** — with the Python service offline, both Search and AI Analysis report the
  true "Unavailable" state (no fake "AI verified"/"definitely authentic" wording); assistant still
  answers from real authorized records via the backend's local fallback and marks output advisory.
- **Empty/error states** — exact strings used; no fabricated fallback content.
- **Deep links** — CASE results open `/cases/:id`; DOCUMENT/EVIDENCE results open their parent case;
  zero `a[href^="/documents/"]` or `a[href^="/evidence/"]` links on the results page (those routes
  do not exist).
- **ACL (verified live)** — INVESTIGATION_OFFICER (no `documents.verify`) is correctly redirected
  to `/forbidden` on `/ai-analysis`; SA proceeds. No security weakening.
- **Backend tests: 492 passed / 492.** Build: `CI=true npm run build` green.
- **CDP smoke (headless Chrome, SA + IO — `/tmp/cdp-search-ai.mjs`)** — 28/28 checks pass:
  hero + subtitle, sidebar label, real search results + summary, honest AI-unavailable banner,
  deep-link navigation, AI Analysis hero/status/ACL message, assistant empty state, RAG answer from
  authorized records + advisory footer, IO case-filter scoping, IO forbidden ACL, and the
  no-orphan-links check — zero runtime exceptions.

## Notes / limitations
- The Python AI service at `:5001` is not installed in this environment (no ollama), so online
  embedding/summarization could not be exercised; the UI reports this honestly and the backend's
  local fallback keeps search/RAG functional. When a real service is deployed, the same UI surfaces
  it via the health probe without changes.
- `/ai-analysis` is intentionally limited to `documents.verify` holders; the assistant remains
  available in-case where the workflow permits.
- Fresh installs must run `seed-search-index.js` once (after the main seeds) to populate the index;
  the UI is fully functional from empty state without it.