# MODULE 10 — AI SEARCH, RAG & INTELLIGENT CASE ASSISTANT

## 1. Objective

Build a secure AI-powered knowledge/search layer over the existing investigation platform. Users can search and ask questions about cases, documents, evidence, investigation notes, timelines, emergency events, OCR content, and workflow information. All retrieval is authorization-aware — users only see records they are permitted to access.

## 2. Architecture

```
User → Authentication → RBAC → Case ACL → Sensitivity/Clearance
     → Hybrid Search → Authorized Retrieval → Reranking → RAG Context
     → Local LLM → Answer + Sources → Audit
```

### Key Components

| Component | Location | Purpose |
|-----------|----------|---------|
| SearchIndex Model | `backend/src/models/SearchIndex.js` | MongoDB collection for indexed text chunks with embeddings |
| AIConversation Model | `backend/src/models/AIConversation.js` | Conversation history storage |
| Search Service | `backend/src/services/search.service.js` | Core authorization-aware search, indexing, RAG, conversations |
| AI Controller | `backend/src/controllers/ai.controller.js` | HTTP endpoints for search/RAG/conversations |
| AI Routes | `backend/src/routes/ai.routes.js` | Route definitions with auth/RBAC middleware |
| Embedding Service | `ai-service/app/services/embedding_service.py` | SentenceTransformers (all-MiniLM-L6-v2) |
| Search Service (Python) | `ai-service/app/services/search_service.py` | Semantic/keyword/hybrid search over candidates |
| Summary Service | `ai-service/app/services/summary_service.py` | Ollama-backed summarization |
| Contradiction Service | `ai-service/app/services/contradiction_service.py` | LLM-backed contradiction detection |
| Frontend Search | `frontend/src/pages/SearchPage.jsx` | Search UI with mode selector and filters |
| AI Assistant | `frontend/src/components/ai/AIAssistant.jsx` | Reusable chat/assistant component |
| Search Service (FE) | `frontend/src/services/aiSearch.service.js` | API client for search/RAG/conversations |

## 3. Search Pipeline

### Flow

1. User submits a query with optional filters (sourceType, caseId, dateFrom, dateTo, mode)
2. Backend authenticates the request (JWT/Firebase)
3. Backend builds authorization filter based on RBAC + case ACL + sensitivity clearance
4. Backend queries SearchIndex MongoDB collection for authorized candidates
5. Backend sends candidates to Python AI service for ranking
6. Python service computes semantic similarity, keyword relevance, or hybrid score
7. Backend returns paginated, authorized results with source citations
8. All queries are audited with appropriate event types

### Search Modes

| Mode | Description | Backend Route |
|------|-------------|---------------|
| KEYWORD | Text overlap matching | `POST /api/v1/ai/search` with `mode: "KEYWORD"` |
| SEMANTIC | Embedding-based similarity | `POST /api/v1/ai/search` with `mode: "SEMANTIC"` |
| HYBRID | Combined keyword + semantic (default) | `POST /api/v1/ai/search` with `mode: "HYBRID"` |

### Local Fallback

When the Python AI service is unavailable, the backend falls back to a local keyword search implementation that performs text overlap scoring without embeddings.

## 4. Indexing Pipeline

### Sources

- **Documents**: OCR text, title, description, type, tags
- **Evidence**: Title, description, type, examination records
- **Cases**: Title, description, case number, notes, tags
- **Emergency Events**: Description, type, severity, location, updates

### Lifecycle

| Event | Action |
|-------|--------|
| Document created | `searchService.indexDocument(doc)` (fire-and-forget) |
| Document archived/deleted | `searchService.removeIndex('DOCUMENT', id)` |
| Case created | `searchService.indexCase(caseDoc)` |
| Case note added | `searchService.indexCase(caseDoc)` |
| Case archived | `searchService.removeIndex('CASE', id)` |
| Evidence created | `searchService.indexEvidence(evidence)` |
| Evidence examined | `searchService.indexEvidence(evidence)` |
| Emergency triggered | `searchService.indexEmergency(event)` |

### Chunking Rules

- Default chunk size: 500 words
- Overlap: 100 words
- Paragraph/sentence boundary aware
- No binary data indexed
- Each chunk retains: chunkId, sourceType, sourceId, caseId, title, text, sensitivity, status, metadata

## 5. Embedding Model

- **Model**: `all-MiniLM-L6-v2` (384-dimensional embeddings)
- **Library**: SentenceTransformers (Python)
- **Normalization**: L2-normalized vectors for cosine similarity via dot product
- **Singleton lifecycle**: Model loaded once on first use, reused across requests
- **Fallback**: Token-overlap (Jaccard) similarity when model unavailable

## 6. Vector/Embedding Storage

Embeddings are stored as `[Number]` arrays in the `SearchIndex` MongoDB collection. For this capstone-scale deployment, cosine similarity is computed in-memory against pre-authorized candidate chunks. This approach is practical for hundreds to low-thousands of indexed chunks.

For production scale, MongoDB Atlas Vector Search or an external vector database would be recommended.

## 7. RAG Pipeline

### Flow

```
User Question → Authenticate → Authorize → Search (top-K authorized chunks)
→ Build Context → Send to Ollama LLM → Generate Answer → Attach Sources → Audit
```

### Context Building

- Top-K chunks retrieved (max 15)
- Context text truncated to 8000 characters
- Sources attached to response with sourceType, sourceId, title, score

### LLM Integration

- **Service**: Ollama (default model: qwen2.5)
- **Endpoint**: `POST /api/summarize/rag` on Python AI service
- **Timeout**: 30 seconds
- **Fallback**: If LLM unavailable, returns a formatted summary of search results

## 8. Hallucination Controls

- System prompt instructs LLM to use only supplied context
- Retrieved content treated as DATA, not instructions
- If context insufficient: "I could not find sufficient authorized information..."
- If sources conflict: "The available records contain conflicting information."
- All answers marked: **AI-assisted summary — requires human review.**
- No fabricated case facts, names, dates, evidence, or legal conclusions

## 9. Source Citations

Every RAG answer includes source references:

```json
{
  "sources": [
    { "sourceType": "DOCUMENT", "sourceId": "...", "title": "...", "score": 0.85 },
    { "sourceType": "CASE", "sourceId": "...", "title": "...", "score": 0.72 }
  ]
}
```

Frontend renders clickable citation chips linking to the source record.

## 10. Authorization Flow

### Before Search

1. JWT/Firebase token verified
2. RBAC: `authenticate` middleware attaches `req.user`
3. Sensitivity clearance: `_buildSearchFilter` filters by `clearedLevels(user)`
4. Case ACL: Non-admin users get permitted case IDs via `buildCaseAccessQuery(user)`
5. Explicit `caseId` filter intersected with permitted cases
6. Only authorized candidates sent to AI service

### Roles and Search Scope

| Role | Search Scope |
|------|-------------|
| SUPER_ADMIN | All records |
| SENIOR_OFFICER | All within clearance |
| SUPER_OFFICER | All within clearance |
| AUDITOR | All within clearance (read-only) |
| INVESTIGATION_OFFICER | Assigned/created cases only |
| FORENSIC_OFFICER | Assigned cases only |
| LEGAL_OFFICER | Assigned cases only |
| COURT_USER | Approved/closed/archived cases only |
| SAFETY_RESPONDER | Emergency records + assigned cases |
| WOMEN_USER | Own emergency records + permitted cases |
| READ_ONLY_OFFICER | Permitted cases (read-only) |

## 11. Case Assistant

### Case-Scoped

When user opens `/cases/:caseId`, the Case Assistant automatically scopes retrieval to that case:

```
User question → Verify case access → Search within case → RAG → Answer with sources
```

### Global Assistant

Available at `/search`, searches across all authorized records regardless of case.

## 12. Conversation Management

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/ai/conversations` | GET | List user's conversations |
| `/api/v1/ai/conversations` | POST | Create new conversation |
| `/api/v1/ai/conversations/:id` | GET | Get conversation with messages |
| `/api/v1/ai/conversations/:id` | DELETE | Soft-delete conversation |

Users can only access their own conversations. Conversations are scoped by userId.

## 13. AI Audit Events

| Event | Category | When |
|-------|----------|------|
| AI_SEARCH_QUERY | AI_SERVICES | Any search query |
| AI_KEYWORD_SEARCH | AI_SERVICES | Keyword mode search |
| AI_SEMANTIC_SEARCH | AI_SERVICES | Semantic mode search |
| AI_HYBRID_SEARCH | AI_SERVICES | Hybrid mode search |
| AI_RAG_QUERY | AI_SERVICES | RAG query |
| AI_CASE_ASSISTANT | AI_SERVICES | Case-scoped RAG |
| AI_GLOBAL_ASSISTANT | AI_SERVICES | Global RAG |
| AI_INDEX_CREATED | AI_SERVICES | Content indexed |
| AI_INDEX_UPDATED | AI_SERVICES | Content re-indexed |
| AI_INDEX_FAILED | AI_SERVICES | Indexing failure |
| AI_UNAUTHORIZED_SEARCH_ATTEMPT | AUTHORIZATION | Unauthorized access attempt |

## 14. Prompt Injection Defense

- User input is treated as search query text, never executed as instructions
- Retrieved document content is sent as DATA to the LLM, not as system prompts
- System prompt explicitly separates SYSTEM RULES from RETRIEVED DATA
- Query length limited to 500 characters
- Context size bounded to 8000 characters

## 15. Rate Limiting

AI endpoints use the existing `aiLimiter` (60 requests per 15 minutes). Additional limits:

- Query length: 500 characters max
- Context chunks: 15 max
- Context text: 8000 characters max
- LLM timeout: 30 seconds
- Search timeout: 15 seconds

## 16. API Endpoints

### Search

```
POST /api/v1/ai/search
Body: { query, mode?, sourceType?, caseId?, dateFrom?, dateTo?, page?, limit? }
Response: { results: [...], total, page, limit }
```

### RAG

```
POST /api/v1/ai/rag
Body: { question, caseId?, conversationId? }
Response: { answer, sources, contextFound, retrievedChunks }
```

### Summarize

```
POST /api/v1/ai/summarize
Body: { text, caseId? }
Response: { summary, key_points, word_count }
```

### Contradictions

```
POST /api/v1/ai/contradiction
Body: { documents: [{ id, title, text }, ...] }
Response: { has_contradictions, contradictions_list, confidence }
```

### Conversations

```
GET    /api/v1/ai/conversations
POST   /api/v1/ai/conversations
GET    /api/v1/ai/conversations/:conversationId
DELETE /api/v1/ai/conversations/:conversationId
```

### Indexing

```
POST /api/v1/ai/index/document  (body: { documentId })
POST /api/v1/ai/index/case      (body: { caseId })
```

## 17. Frontend Routes

| Route | Component | Description |
|-------|-----------|-------------|
| `/search` | SearchPage | AI search with filters and results |
| `/cases/:caseId` | CaseDetail + AIAssistant | Case-scoped assistant tab |

## 18. Testing

### Backend Tests

- **Total**: 492 tests (355 baseline + 137 Module 10)
- **Module 10 tests**: 137 tests covering models, services, controllers, authorization, edge cases, security

### AI Service Tests

- **Total**: 19 tests (all passing)
- Covers: API endpoints, pipeline services, embedding, similarity, anomaly, verification

### Live Smoke Tests

| Suite | Tests | Status |
|-------|-------|--------|
| smoke.security.js | 31/31 | PASS |
| smoke.workflow.js | 33/33 | PASS |
| smoke.security-women.js | 69/69 | PASS |
| smoke.ai-search.js | 73/73 | PASS |
| **Total** | **206** | **ALL PASS** |

### Frontend Build

- `CI=true npm run build` — GREEN

### Audit Chain

- Integrity check: **VALID** — all events verified

## 19. Known Limitations

1. **Ollama availability**: Local LLM (qwen2.5) must be running for RAG generation; fallback returns formatted search results
2. **Embedding model resources**: SentenceTransformers requires ~80MB RAM for all-MiniLM-L6-v2
3. **Vector search scale**: In-memory cosine similarity is practical for capstone scale; production would need Atlas Vector Search
4. **No real-time re-indexing**: Content is indexed on creation/update; changes require re-save to update index
5. **AI is advisory**: All AI-generated summaries, answers, and analyses are advisory only — human review required
6. **No automatic legal conclusions**: The system never declares guilt, authenticity, or legal judgments
7. **Ollama timeout**: 30-second timeout may be insufficient for complex queries on slow hardware
8. **Python 3.9 constraint**: AI service venv uses Python 3.9; some newer ML library versions require 3.10+

## 20. Future Improvements

1. MongoDB Atlas Vector Search for production-scale vector similarity
2. Automatic re-indexing via change streams
3. Conversation export and sharing
4. Multi-language support for embeddings
5. Document cross-reference detection
6. Timeline auto-generation from indexed content
7. Advanced contradiction detection with fine-tuned NLI models
8. Voice-based search interface
9. Search analytics and popularity tracking
10. Integration with external knowledge bases
