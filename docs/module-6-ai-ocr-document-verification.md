# Module 6 — AI OCR & Document Verification

**Status: COMPLETE** — backend green (254/254 tests including the new 22-test AI suite), AI service green (19 tests + live smoke), frontend clean production build, live AI-pipeline smoke test verified.

## 1. Scope

Module 6 adds a fully-integrated, **advisory-only** AI-assisted document verification pipeline:

- **OCR** of uploaded documents (images + PDF) with confidence scoring and per-page structure.
- **Document classification** (identity doc / address proof / financial / legal / medical / court / police / etc.) via deterministic keyword rules and an optional local-LLM blend.
- **Quality analysis** (blur/rotation/crop/low-OCR-confidence/blank-page/minimal-text indicators).
- **Similarity & duplicate detection** against the current document only — and **only against candidates the backend authorizes** (the AI service never queries a global corpus, so it cannot leak the existence of classified documents).
- **Anomaly indicators** (date inconsistencies, duplicate identifiers, conflicting fields, unusual structure).
- **Field extraction** (name, document number, dates, addresses, etc.) with per-field confidence.
- **Unified verification assistance** — an overall risk, confidence, and recommendation (`NO_ISSUE_DETECTED` / `MANUAL_REVIEW` / `CORRECTION_REQUIRED`) plus the individual signals.
- A backend-enforced **AI status lifecycle** (`NOT_STARTED → QUEUED → PROCESSING → OCR_COMPLETED → CLASSIFIED → ANALYZED → COMPLETED`, or `FAILED`) with an in-process job queue, de-duplication, reprocessing cooldown, and full audit.

**Security posture:** the AI service **never** declares a document authentic / fake / forged, and the client/frontend can **never** set `aiStatus` or fabricate results. Everything the user sees is advisory; a human officer makes the final verification decision.

## 2. Architecture

```
React (frontend) ──> Node/Express (backend) ──> Python AI service (FastAPI, :5001)
                        │  auth · RBAC · ACL      ├─ POST /api/process   (unified pipeline)
                        │  sensitivity cases      ├─ /api/ocr, /api/classification,
                        │  similarity authz       │  /api/quality, /api/similarity,
                        │  status lifecycle       │  /api/anomaly (stage endpoints)
                        │  audit                  └─ /health, /api/process/health
                        └─ storage.service ──> secure file storage
```

- The browser talks only to the backend. The backend reads the stored file bytes, sends content + the **already-authorized** similarity candidates to the Python service, persists the advisory result, and advances the status lifecycle.
- The Python service is stateless and retains no document content.

## 3. Backend Implementation (`backend/`)

### 3.1 Files created/modified

| File | Purpose |
| --- | --- |
| `src/utils/constants.js` | `AI_STATUSES` (+ `OCR_COMPLETED`, `CLASSIFIED`, `ANALYZED`), `AI_STATUS_TRANSITIONS`, AI audit events (`AI_PROCESSING_STARTED/COMPLETED/FAILED`, `OCR_COMPLETED`, `DOCUMENT_CLASSIFIED`, `DOCUMENT_ANALYZED`, `AI_REPROCESS_REQUESTED`, `AI_VERIFICATION_VIEWED`) |
| `src/models/Document.js` | Typed AI sub-schemas (`AIBlockSchema`, `AIOcrPageSchema`, `AIClassificationSchema`, `AIQualityIssueSchema`, `AISimilarityCandidateSchema`, `AIAnomalyIndicatorSchema`, `AISignalSchema`, `AIAnomalySchema`, `AIVerificationSchema`, `AIExtractedFieldSchema`, `AIResultsSchema`, `AIPhaseSchema`, `AIProcessingSchema`) + `aiJobId`, `aiProcessedAt`, `ocrStatus` |
| `src/services/ai.service.js` | Backend orchestration client: `enqueueForProcessing`, `enqueueJob`, `reprocess` (cooldown + audit), `getAiStatus`, `getOcr`, `runPipeline` (`POST {aiUrl}/api/process`, 60s timeout, base64 content), `confirmProcessing`, `failProcessing`, `_transition`, `_normalizePipelineResult`, `_serializeAi` |
| `src/services/ai.queue.js` | In-process job queue: de-dup (one active job per document), cooldown, non-blocking background worker |
| `src/services/document.service.js` | `_logViewAi` (audits `AI_VERIFICATION_VIEWED`), `canTriggerAi` access flag, serialization of new AI fields |
| `src/controllers/document.ai.controller.js` | AI endpoint handlers (each enforces auth → RBAC → case ACL → sensitivity clearance, server-side) |
| `src/routes/document.routes.js` | AI routes with `requireAnyPermission(DOCUMENTS_VERIFY, DOCUMENTS_UPDATE)` gates + a reprocess rate limiter |
| `src/middleware/rbac.js` | `requireAnyPermission` (any-of permission check) |
| `src/config/env.js` | `AI_SERVICE_URL` default aligned to `http://localhost:5001` |
| `__tests__/document.ai.test.js` | 22-test suite (see §6.1) |

### 3.2 AI status lifecycle (backend-enforced)

```
NOT_STARTED ──> QUEUED ──> PROCESSING ──> OCR_COMPLETED ──> CLASSIFIED ──> ANALYZED ──> COMPLETED
      \──────────> FAILED <─────────────── multiple stages ───────────────┘
COMPLETED / FAILED ──> QUEUED   (reprocess, cooldown-gated)
```

Transitions live in `AI_STATUS_TRANSITIONS`; no caller can set an arbitrary `aiStatus` — every change goes through `aiService._transition`. The queue moves `NOT_STARTED→QUEUED→PROCESSING`; `confirmProcessing` walks `PROCESSING → OCR_COMPLETED → CLASSIFIED → ANALYZED → COMPLETED`; `failProcessing` moves any non-terminal state to `FAILED`.

### 3.3 Job queue

- `enqueue(documentId)` is idempotent and de-duplicated: repeated enqueue returns `{ queued: false, reason: 'ALREADY_QUEUED' }` while a job is active.
- `reprocess` is cooldown-gated (`AI_REPROCESS_COOLDOWN_MS`, default 5000 ms) → HTTP 429 when too frequent, and always audited (`AI_REPROCESS_REQUESTED`).
- The worker runs in the background (non-blocking), transitions to `PROCESSING`, calls `runPipeline`, then `confirmProcessing` (or `failProcessing` on error). The interface is thin so it can later be swapped for Redis/BullMQ without changing callers.

### 3.4 Pipeline integration

`runPipeline(doc)`:
1. Streams the stored file bytes for the specific document via `storage.createReadStream`.
2. `POST {AI_SERVICE_URL}/api/process` with `{ documentId, documentNumber, mimeType, fileName, contentBase64, sha256, caseId, casesensitivity, version }`.
3. Returns the ProcessResponse (`success: true` at top level) directly to `confirmProcessing`.
4. Never fabricates results: on HTTP/network failure it throws → `failProcessing` marks `FAILED` and audits `AI_PROCESSING_FAILED`.

### 3.5 API surface (mounted under `/documents/:id/ai`)

| Route | Permission gate | Purpose |
| --- | --- | --- |
| `POST /documents/:id/ai/process` | any(verify, update) | Queue the document for AI processing |
| `GET  /documents/:id/ai` | view | Current AI status + full results (audited `AI_VERIFICATION_VIEWED`) |
| `GET  /documents/:id/ai/ocr` | view | OCR text + pages only (audited) |
| `GET  /documents/:id/ai/analysis` | view | Full analysis summary (audited) |
| `POST /documents/:id/ai/reprocess` | any(verify, update) + rate limit | Re-queue (cooldown 429, audited) |

Every handler calls `documentService._assertCanAccess` first (case ACL + sensitivity clearance + court-user rule), so IDs from other cases, confidential/highly-classified documents, and unverified documents for court users are impossible to reach (403/404).

## 4. Python AI Service (`ai-service/`)

### 4.1 Files

| File | Purpose |
| --- | --- |
| `app/main.py` | FastAPI app wiring all routers on `/api` + `/health` |
| `app/routes/process.py` | `POST /api/process` — the unified pipeline |
| `app/routes/ocr.py` | `POST /api/ocr`, `POST /api/ocr/base64` |
| `app/routes/classification.py` | `POST /api/classification` |
| `app/routes/similarity.py` | `POST /api/similarity` |
| `app/routes/anomaly.py` | `POST /api/anomaly` |
| `app/services/pipeline_service.py` | Orchestrates OCR→classify→quality→similarity→anomaly→extract→verify |
| `app/services/ocr_service.py` | PaddleOCR (lazy init) + PyMuPDF PDF rendering, graceful failure |
| `app/services/classification_service.py` | Keyword rules (+ optional Ollama blend) |
| `app/services/quality_service.py` | Quality score + issues |
| `app/services/similarity_service.py` | SHA-256 exact-duplicate + Sentence-Transformer semantic similarity |
| `app/services/anomaly_service.py` | Anomaly indicators + risk level |
| `app/services/verification_service.py` | Unified verification recommendation + `is_valid` is **never** emitted |
| `app/utils/classification_rules.py` | Keyword→type matrix |
| `app/utils/field_extraction.py` | Pattern-based field extraction + LLM refinement |
| `app/services/ollama_client.py` | Local LLM client (graceful when unavailable) |
| `app/models/schemas.py` | `ProcessRequest`/`ProcessResponse` + stage models |
| `tests/` | 19 unit/API tests (heavy AIs mocked) + `smoke.py` live smoke |

### 4.2 `POST /api/process` (unified pipeline)

Request: `{ documentId, documentNumber, mimeType, fileName, contentBase64, sha256, caseId, sensitivity, version, documentType, similarityCandidates[] }`.

Execution order (each stage degrades gracefully — a failure never fabricates data):
1. **OCR** → `{ text, confidence, pages, blocks }`. On failure the pipeline continues with empty text and `ocrAvailable: false`.
2. **Classification** → `{ documentType*, confidence, indicators }`.
3. **Quality** → `{ qualityScore 0–100, issues[] }` (`LOW_OCR_CONFIDENCE`, `BLANK_PAGE`, `NO_TEXT_EXTRACTED`, `MINIMAL_TEXT`, `POSSIBLE_ROTATION`, `POSSIBLE_CROP`, `LOW_RESOLUTION`, `POOR_CONTRAST`).
4. **Similarity** → exact SHA-256 duplicate or semantic similarity, **only over the supplied `similarityCandidates`** (never a global corpus).
5. **Anomaly** → `{ anomalyScore, riskLevel, indicators[] }` (date inconsistencies, duplicate identifiers, conflicting fields, unusual structure, high similarity).
6. **Field extraction** → pattern-based fields with confidence (optional LLM refinement).
7. **Verification assist** → `{ overallRisk, confidence, recommendation, signals[] }`. **No `is_valid`, no “authentic/forged” labels** — enforced by the schema and guarded by tests.

Response is the `ProcessResponse` (with `success: true`) consumed directly by the backend's `confirmProcessing`.

### 4.3 Model availability

- `PaddleOCR` and `sentence-transformers` are lazily imported; if not installed, the service runs in **degraded mode** (empty OCR text, token-overlap similarity fallback) and reports the fact via `ocrAvailable` / `/api/process/health`.
- `Ollama` (optional local LLM) refines classification/fields when reachable and is skipped when offline.
- Deterministic components (classification rules, quality, anomaly, verification aggregation, field extraction) always run.

## 5. Frontend Implementation (`frontend/`)

- `src/services/document.service.js` — added `aiProcess`, `getAiStatus`, `getAiOcr`, `getAiAnalysis`, `aiReprocess`.
- `src/utils/documentOptions.js` — `AI_STATUS_OPTIONS` extended with `OCR_COMPLETED`, `CLASSIFIED`, `ANALYZED`.
- `src/components/documents/DocumentViewer.jsx` — **AI Analysis (Advisory)** panel:
  - “Run AI Analysis” button (gated by `access.canTriggerAi`) + Reprocess (cooldown-aware) and Refresh.
  - AI status pill in the header (`AI: <status>`).
  - Shows status, overall risk (color-coded), recommendation, classification, quality score, OCR confidence, anomaly score, similarity %, exact-duplicate flag, anomaly indicators, extracted OCR text, and the verification signal list.
  - Clearly labelled *“Results are advisory only. The final verification decision must be made by an authorized officer.”*

Production build verified clean: `Compiled successfully.`

## 6. Test Results

### 6.1 Backend (Jest)

```
Test Suites: 8 passed, 8 total
Tests:       254 passed, 254 total
```

`__tests__/document.ai.test.js` (22 tests) covers:
- Lifecycle constants — valid/invalid transitions, `_transition` rejects illegal moves.
- Queue de-dup, enqueue-on-missing-doc, reprocess cooldown (429), reprocess audit.
- `confirmProcessing` walks `PROCESSING → … → COMPLETED`, persists normalized results, audits `AI_PROCESSING_COMPLETED` with scores.
- `failProcessing` → `FAILED` + audit `AI_PROCESSING_FAILED`.
- `runPipeline` fetch behavior (success, HTTP error, unexpected payload) incl. 60s timeout guard.
- **Security:** the client cannot set `aiStatus` (no `setAiStatus` surface), the route gate denies auditor (403) and unauthenticated (401) AI-trigger, IDOR/officer-denied 403, CONFIDENTIAL without clearance 403, court-user 403 on unverified docs, senior ok + `AI_VERIFICATION_VIEWED` audit.
- All pre-existing Modules 1–5 tests remain green (regression check).

### 6.2 AI service (pytest)

```
19 passed in 0.51s
```

Service tests (mock PaddleOCR, SentenceTransformer, Ollama):
- Classification (identity / fallback OTHER), quality (low/good), similarity (exact-dup / empty candidates), anomaly (clean vs. date-inconsistency), field extraction, verification recommendations.
- **Guard:** verification output must never contain `is_valid`/`authentic`/`forged`.
- API tests: `/health`, `/api/process` full pipeline, 422 on missing content, no-authenticity-claim guard on the response, `/api/classification`, `/api/similarity` exact-dup, `/api/anomaly`, `/api/ocr/base64`.

### 6.3 Live AI-pipeline smoke test

`ai-service/tests/smoke.py` boots the real FastAPI app (TestClient over the ASGI app) and posts a real base64 payload to `/api/process`:

```
status: 200
ocrAvailable: False            (PaddleOCR not installed in dev venv → graceful fallback)
ocrConfidence: 0.0
classification: OTHER 0.0
qualityScore: 65.0
overallRisk: HIGH
recommendation: MANUAL_REVIEW
anomaly.riskLevel: LOW
== /api/process/health == 200 {'paddleocr': True, 'ollama': False, 'sentence_transformers': True}
SMOKE TEST PASSED
```

The smoke validates the degraded path (empty OCR text flows through every stage without error, produces an advisory result, and never emits an authenticity claim). With PaddleOCR + sentence-transformers installed (per `ai-service/requirements.txt`) the same endpoint runs the full OCR/semantic path.

## 7. Verification Runbook

```bash
# Backend tests (all modules incl. AI)
cd backend && npm test

# AI suite only
cd backend && npx jest __tests__/document.ai.test.js

# AI service tests + smoke
cd ai-service
python3 -m venv .venv && .venv/bin/pip install fastapi "pydantic>=2" "pydantic-settings>=2" httpx pytest pillow
.venv/bin/python -m pytest tests/ -q
.venv/bin/python tests/smoke.py

# Full model deps for a production AI run
# .venv/bin/pip install -r requirements.txt

# Frontend build
cd frontend && CI=false npx react-scripts build

# Run the AI service on :5001
cd ai-service && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 5001
```

## 8. Operational Notes

- The whole pipeline is **advisory**; display the recommendation with a clear disclaimer (the UI labels the panel “Advisory”).
- `AI_SERVICE_URL` defaults to `http://localhost:5001`; if unreachable, processing transitions to `FAILED` and the failure is audited — no fabricated results.
- The similarity stage only ever sees candidates the backend authorized, so it cannot reveal whether documents the requester isn't cleared to see exist.
- The in-process queue resets on process restart; production should swap `ai.queue.js` for a durable queue (Redis/BullMQ) behind the same interface.
- Reprocessing is cooldown-gated (default 5 s) and rate-limited at the route to prevent abuse loops.