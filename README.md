# AI Investigation System

A full-stack document intelligence platform integrating a React frontend, Node/Express backend with MongoDB, and a Python AI service for OCR, verification, semantic search, summarization, and contradiction detection.

## Architecture

```
                    ┌─────────────────────┐
                    │      React UI       │
                    │    (Port 3000)      │
                    └──────────┬──────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │   Node / Express    │
                    │   API (Port 5005)   │
                    └──────────┬──────────┘
                               │
              ┌────────────────┼────────────────┐
              │                │                │
              ▼                ▼                ▼
          MongoDB          AI Service       Firebase
          (Atlas)      (FastAPI :5001)    (Auth+MFA)
              │                │
              │                ▼
              │          OCR / ML / RAG
              │          Ollama / Embeddings
              │
              ▼
       Cases / Documents /
       Evidence / Workflow /
       Emergency / Audit
```

## Tech Stack

| Layer        | Technology                                                      |
|--------------|-----------------------------------------------------------------|
| Frontend     | React 18, Tailwind CSS, React Router 6, Firebase Auth          |
| Backend      | Node.js, Express, MongoDB/Mongoose, JWT (HS256), Firebase Admin |
| AI Service   | Python, FastAPI, PaddleOCR, SentenceTransformers, Ollama        |
| Auth         | Firebase Authentication + TOTP MFA                              |
| Database     | MongoDB Atlas                                                   |

## Features

- **Authentication**: Firebase Auth + MFA (TOTP), JWT tokens, login throttling, refresh reuse detection
- **RBAC**: 12 roles with granular permissions, sensitivity clearance, IDOR protection
- **Case Management**: Full lifecycle with AI-assisted triage and classification
- **Document Management**: Upload, versioning, sensitivity levels, retention policies
- **Evidence Chain of Custody**: SHA-256 integrity, custody transfers, legal hold
- **AI OCR & Verification**: PaddleOCR extraction, anomaly detection, advisory verification
- **Workflow Engine**: Multi-level approval with condition-based routing
- **Audit System**: Tamper-evident hash chain with integrity verification
- **Women Safety**: SOS, emergency events, responder assignment, location sharing
- **AI Search**: Hybrid keyword + semantic search across authorized records
- **RAG**: Retrieve-and-generate with source citations
- **Case Assistant**: Natural language Q&A scoped to authorized case data


```
CAPSTONE/
├── ai-service/          # Python AI microservice (FastAPI)
│   ├── app/
│   │   ├── routes/      # API endpoints
│   │   ├── services/    # OCR, verification, embeddings, search
│   │   └── models/      # Pydantic schemas
│   ├── tests/           # pytest suite
│   └── requirements.txt
├── backend/             # Node/Express API
│   ├── src/
│   │   ├── config/      # DB, Firebase, environment
│   │   ├── middleware/   # Auth, RBAC, rate limit, audit
│   │   ├── models/      # 24 Mongoose models
│   │   ├── routes/      # API routes
│   │   ├── services/    # Business logic
│   │   ├── utils/       # Constants, validators, helpers
│   │   └── workflows/   # Workflow engine & definitions
│   ├── __tests__/       # Jest test suites
│   ├── smoke.*.js       # Smoke test scripts
│   └── package.json
├── frontend/            # React client
│   ├── src/
│   │   ├── components/  # Reusable UI components
│   │   ├── pages/       # Route pages
│   │   ├── context/     # Auth, Theme providers
│   │   ├── hooks/       # Custom hooks
│   │   ├── routes/      # Route definitions
│   │   └── services/    # API service layer
│   └── package.json
└── docs/                # Documentation
```



### Prerequisites

- Node.js 18+
- Python 3.9+
- MongoDB Atlas account
- Firebase project
- Ollama (optional, for LLM features)

### Backend

```bash
cd backend
npm install
cp .env.example .env    # configure variables
npm run dev             # http://localhost:5005
```

### Frontend

```bash
cd frontend
npm install
cp .env.example .env    # configure Firebase + API URL
npm start               # http://localhost:3000
```

### AI Service

```bash
cd ai-service
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 5001 --reload
```

## Environment Variables

### Backend (`.env`)

| Variable | Description | Required |
|----------|-------------|----------|
| `PORT` | Server port | Yes (default: 5005) |
| `NODE_ENV` | Environment mode | Yes |
| `MONGO_URI` | MongoDB connection string | Yes |
| `JWT_SECRET` | JWT signing secret (32+ chars) | Yes |
| `JWT_EXPIRE` | Token expiry | Yes (default: 24h) |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase Admin SDK JSON | Yes |
| `AI_SERVICE_URL` | AI service endpoint | Yes (default: http://localhost:5001) |
| `CORS_ORIGINS` | Allowed origins (comma-separated) | Yes |
| `MAX_FILE_SIZE` | Max upload bytes | No (default: 50MB) |
| `LOG_LEVEL` | Logging level | No (default: info) |

### Frontend (`.env`)

| Variable | Description | Required |
|----------|-------------|----------|
| `REACT_APP_API_URL` | Backend API URL | Yes |
| `REACT_APP_FIREBASE_API_KEY` | Firebase API key | Yes |
| `REACT_APP_FIREBASE_AUTH_DOMAIN` | Firebase auth domain | Yes |
| `REACT_APP_FIREBASE_PROJECT_ID` | Firebase project ID | Yes |
| `REACT_APP_FIREBASE_STORAGE_BUCKET` | Firebase storage bucket | Yes |
| `REACT_APP_FIREBASE_MESSAGING_SENDER_ID` | Firebase sender ID | Yes |
| `REACT_APP_FIREBASE_APP_ID` | Firebase app ID | Yes |

### AI Service (`.env`)

| Variable | Description | Required |
|----------|-------------|----------|
| `PORT` | Service port | Yes (default: 5001) |
| `OLLAMA_BASE_URL` | Ollama server URL | For LLM features |
| `OLLAMA_MODEL` | LLM model name | For LLM features |
| `CORS_ORIGINS` | Allowed origins | Yes |

## Testing

```bash
# Backend tests
cd backend && npm test -- --runInBand

# AI service tests
cd ai-service && pytest

# Frontend build
cd frontend && CI=true npm run build

# Smoke tests (requires running backend + DB)
cd backend && node smoke.security.js
cd backend && node smoke.workflow.js
cd backend && node smoke.security-women.js
cd backend && node smoke.ai-search.js
```

## Security Notes

- All secrets managed via `.env` files (never committed to version control)
- JWT tokens use HS256 with issuer/audience claims
- Firebase Admin SDK for server-side token verification
- RBAC enforced at middleware level with audit logging
- AI retrieval pre-filters by authorization before semantic search
- Tamper-evident audit chain with SHA-256 hash linking
- Rate limiting per route group
- File upload validation (MIME, extension, size limits)
- CORS restricted to configured origins
- Stack traces hidden in production


## AI Features

All AI features are **advisory only** and require human review:

- OCR extraction is supplementary, not a replacement for manual review
- Document verification does not determine authenticity
- AI recommendations do not constitute legal advice
- Case classification assists triage, not final decisions
- No automatic law enforcement dispatch

## License

This project is for educational/capstone purposes.
