# Deployment Checklist

## Pre-Deployment

### Secrets & Environment
- [ ] Rotate all exposed credentials (MongoDB password, Firebase service account, JWT secret)
- [ ] Create production `.env` files with secure values
- [ ] Verify `.env.example` contains only placeholders (no real secrets)
- [ ] Confirm `.gitignore` excludes all `.env` files
- [ ] Set `JWT_SECRET` to 32+ character random value
- [ ] Set `NODE_ENV=production`
- [ ] Configure `CORS_ORIGINS` for production frontend domain
- [ ] Set `TRUST_PROXY=true` if behind reverse proxy

### Database
- [ ] MongoDB Atlas cluster configured with proper tiers
- [ ] Database user has minimal required permissions
- [ ] Network access restricted to deployment IPs
- [ ] Connection string uses TLS/SSL
- [ ] Indexes verified for query performance

### Firebase
- [ ] Firebase project configured for production
- [ ] Authentication methods enabled (Email/Password, TOTP MFA)
- [ ] Security rules deployed
- [ ] Service account key generated and stored securely

## Backend Deployment (Render Web Service)

- [ ] `package.json` has correct `start` script
- [ ] `engines` field specifies Node.js version
- [ ] Environment variables set in Render dashboard
- [ ] Health endpoint responds: `GET /health`
- [ ] MongoDB connection succeeds
- [ ] Firebase initializes successfully
- [ ] CORS configured for frontend domain
- [ ] Rate limiting functional
- [ ] Error responses don't expose stack traces
- [ ] Logging configured (not console-only)

## Frontend Deployment (Render Static Site)

- [ ] `REACT_APP_API_URL` points to production backend
- [ ] Firebase config uses production project values
- [ ] Production build completes: `CI=true npm run build`
- [ ] Source maps disabled (`GENERATE_SOURCEMAP=false`)
- [ ] No hardcoded URLs in source
- [ ] Error Boundary component active
- [ ] Protected routes functional
- [ ] Role-based navigation works
- [ ] Responsive design verified

## AI Service Deployment

- [ ] `requirements.txt` pinned for reproducibility
- [ ] Health endpoint responds: `GET /health`
- [ ] CORS configured for backend origin only
- [ ] Rate limiting configured
- [ ] Request size limits enforced
- [ ] Error messages sanitized (no internal details)
- [ ] Path traversal protection active on OCR endpoint

**Note**: Ollama requires local model infrastructure. For production:
- Use a cloud LLM API (OpenAI, Anthropic, etc.) as alternative
- Or deploy Ollama on a GPU-enabled instance
- Document the chosen approach in deployment docs

## Post-Deployment Verification

### Health Checks
- [ ] `GET /health` returns 200 with DB status
- [ ] `GET /api/process/health` returns AI service status
- [ ] `GET /audit/integrity` returns `valid: true`

### Authentication
- [ ] Login with valid credentials succeeds
- [ ] MFA challenge works
- [ ] Invalid token returns 401
- [ ] Expired token returns 401
- [ ] Refresh token rotation works

### Core Flows
- [ ] Create case → upload document → AI processing → evidence → workflow → audit
- [ ] Emergency SOS → event creation → responder → case linkage
- [ ] Search returns only authorized results
- [ ] RAG responses include source citations
- [ ] Audit chain integrity verified

### Security
- [ ] Unauthorized API calls return 401/403
- [ ] IDOR attempts blocked
- [ ] Rate limiting triggers under load
- [ ] No secrets in API responses
- [ ] No stack traces in production errors
- [ ] Security headers present (Helmet)

## Rollback Plan

1. Keep previous working version tagged
2. Maintain database backups before migrations
3. Monitor health endpoints post-deployment
4. Have rollback procedure documented and tested
