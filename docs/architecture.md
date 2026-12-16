# Architecture

This document details the system architecture for the CAPSTONE document intelligence platform.

## 1. System Overview

The platform is a three-tier application:

- **Frontend (React)** — user interface for uploading documents, viewing verification results, searching, and managing workflows.
- **Backend (Node/Express + MongoDB)** — REST API orchestrating business logic, persistence, authentication, and workflow state.
- **AI Service (Python/FastAPI)** — machine-learning capabilities including OCR, document verification, semantic search, summarization, and contradiction detection.

The services communicate over HTTP. The AI service is horizontally scalable and stateless with respect to the primary workflow.

## 2. Component Diagram

```
┌────────────────┐     ┌───────────────────────┐     ┌───────────────────┐
│  React Client  │────▶│  Express API          │────▶│  MongoDB          │
│  (SPA :3000)   │     │  (Node :5000)         │     │  (persistence)    │
└────────────────┘     └───────────┬───────────┘     └───────────────────┘
                                   │
                                   │ HTTP
                                   ▼
                          ┌───────────────────┐
                          │  AI Service       │
                          │  (FastAPI :5001)  │
                          │  OCR / Verify     │
                          │  Search / Summary │
                          │  Contradictions   │
                          └───────────────────┘
```

## 3. Data Flow — Document Upload + Verification

1. Client uploads a document (multipart) to the backend.
2. Backend validates file type/size and persists metadata to MongoDB.
3. Backend forwards the file URL to the AI Service `POST /api/ocr`.
4. AI Service runs PaddleOCR, producing text, confidence, and bounding boxes.
5. Backend calls `POST /api/verify` with extracted fields for structural validation.
6. Verification result (is_valid, confidence, issues, extracted_fields) is stored.
7. Backend returns the combined result to the client for review.

## 4. Data Flow — Workflow Progression

1. Client requests workflow stages for a given document type.
2. Backend reads current stage from MongoDB.
3. Stage transitions are validated against an allowed-transition matrix.
4. On approval, an audit record is written and the next stage is set.
5. Notifications (email/WebSocket) inform involved users of state changes.

## 5. Data Flow — Women Safety SOS

1. A registered user triggers the SOS flow from the client.
2. Backend records the alert with location and timestamp.
3. Alert status is set to `active` and assigned to the nearest officer.
4. Authorized authorities are notified; live status is pushed via WebSocket.
5. Resolution and follow-up actions are logged; the alert is eventually closed.

## 6. RBAC Model

Access is enforced through a role-based access control (RBAC) matrix:

| Role      | Documents | Workflows | Users | Admin |
|-----------|-----------|-----------|-------|-------|
| Admin     | Full      | Full      | Full  | Full  |
| Officer   | Manage    | Process   | Read  | No    |
| User      | Submit    | Track     | Self  | No    |
| Viewer    | Read      | Read      | No    | No    |

Roles are stored on the user document and checked by backend authorization middleware on every protected route.

## 7. Security Measures

- HTTPS enforced in production.
- JWT-based authentication and role-based authorization.
- CORS restricted to the frontend origin.
- Server-side validation of upload types and sizes.
- Secrets stored in `.env`, excluded from version control.
- Least-privilege MongoDB user and network isolation.
- Input sanitization on all user-facing fields.
- Audit logging for sensitive operations.

## 8. API Design Principles

- RESTful resource naming with consistent plural nouns.
- JSON request/response bodies; HTTP status codes for outcomes.
- Versioned endpoints where breaking changes occur.
- Reusable response envelopes for list operations (results + total).
- Clear error payloads: `{ "detail": "message" }`.
- Idempotent writes where sensible to support retries.

## 9. Database Schema Overview (MongoDB)

| Collection      | Key Fields                                                        |
|-----------------|-------------------------------------------------------------------|
| `users`         | `_id, email, password_hash, role, profile`                        |
| `documents`     | `_id, user_id, type, status, file_url, extracted_fields, meta`    |
| `verifications` | `_id, document_id, is_valid, confidence, issues, created_at`      |
| `workflows`     | `_id, document_id, current_stage, stages[], timestamps`           |
| `alerts`        | `_id, user_id, location, status, assigned_officer, timeline`      |
| `audit_logs`    | `_id, actor_id, action, target, timestamp`                       |

## 10. AI Service Design

The Python service exposes REST endpoints under `/api`:

| Endpoint                        | Purpose                                       |
|---------------------------------|-----------------------------------------------|
| `POST /api/ocr`                 | OCR extraction (text, confidence, boxes)      |
| `POST /api/verify`              | Structural verification and tamper checks     |
| `POST /api/search`              | Semantic search over indexed documents        |
| `POST /api/summarize`           | Summarization and key-point extraction        |
| `POST /api/detect-contradictions` | Contradiction detection across documents   |
| `GET /health`                   | Health check with model load status           |

- Loads models lazily on first use to reduce startup cost.
- Services are structured as classes with `initialize()`, allowing real model loading later.
- Logging via Python's `logging` module at configurable levels.

## 11. Deployment Architecture (Render)

- **Frontend** deployed as a static site (CDN-backed) on Render/Static Site.
- **Backend** deployed as a Render Web Service (Node) connecting to a managed MongoDB Atlas instance.
- **AI Service** deployed as a separate Render Web Service (Python) on port `5001`.
- Environment variables, secrets, and health checks configured per service.
- Render auto-deploys on push to the main branch.
