# Module 8 — Audit, Security Hardening & Monitoring

Status: implemented, tested (backend jest 315/315, live smoke 31/31, frontend build green)

## 1. Goal

Harden the existing audit system rather than building a parallel one, making every
event tamper-evident, correlatable, searchable and monitored live — with security
alerts, legal-hold protection and a break-glass foundation that is fully audited but
grants nothing.

## 2. What was added / changed

### 2.1 Tamper-evident audit chain (existing `AuditLog` + `audit.service.js`)
- Every event gets a monotonically increasing `sequence` (atomic `$inc` counter held in
  a single `AuditMeta` document).
- Each event carries `previousEventHash` (SHA-256 of the canonical, normalized record
  fields) and its own `eventHash`; the first event links to a fixed `GENESIS_HASH`.
- `GET /audit/integrity` walks the whole chain and reports `valid`, `checked`,
  `firstBrokenEvent`, `reason`. Verification recomputes each hash from the *stored*
  record, so any edit (severity flips, reason rewrites, etc.) is detected.
- Normalization is **type-stable**: strings, Mongo `ObjectId`s (from `.lean()`),
  Dates and Buffers all stringify to the same canonical bytes, so a record hashes
  identically whether it was just created (string inputs) or read back from the DB
  (ObjectId inputs). This stability is covered by a dedicated jest regression test.

### 2.2 Richer audit events
New persisted fields on `AuditLog`: `eventType`, `eventCategory`, `severity`
(INFO/LOW/MEDIUM/HIGH/CRITICAL), `result` (SUCCESS/FAILURE), `reason`, `actorRole`,
`resourceType`/`resourceId`, `caseId`/`documentId`/`evidenceId`/`workflowId`,
`requestId`, `sequence`, `previousEventHash`, `eventHash` — plus indexes on the main
filter fields. New constants drive `category`/`severity`/`result` resolution:
`EVENT_CATEGORIES`, `SEVERITY`, `SECURITY_EVENTS`, `CATEGORY_BY_EVENT`,
`SEVERITY_BY_EVENT`.

### 2.3 Security events captured automatically
- Failed logins (`LOGIN_FAILED`) with reasons: `wrong_password`, `unknown_email`,
  `deactivated`, `throttled`.
- Login throttling: 5 failures/10 min → 15 min temp block, audited as
  `ACCOUNT_LOCKED`; success clears the failure window.
- JWT verification now restricted to algorithms `['HS256']`; tokens carry
  `iss: 'capstone-api'`, `aud: 'capstone-web'`.
- `TOKEN_FAILURE` on expired/invalid access tokens and on invalid or **reused**
  refresh tokens (reuse invalidates the whole refresh-token list).
- `UNAUTHORIZED_ACCESS_ATTEMPT` (HIGH/FAILURE) emitted from every deny path in the
  RBAC middleware (`requireRole`, `requirePermission`, `requireAnyPermission`,
  `requireMinRole`, `preventSelfModification`).
- `USER_LOGOUT`, `MFA_ENABLED`, `MFA_SUCCESS`/`MFA_FAILURE`, `PASSWORD_CHANGED`.
- Middleware audits are fire-and-forget (`logNoWait`) with a defensive
  `logNoWait || log` fallback so unit tests that mock `auditService` with only `log`
  stay green; the service skips silently when the DB is not connected (no open
  Mongoose buffering timers in tests).

### 2.4 Request correlation
A `requestId` middleware issues `REQ-<timestamp>-<hex>` (or honors a well-formed
`x-request-id` header). The id is attached to responses (`success` payloads, error
responses) and to audit events, so an incident can be traced end-to-end. `morgan`
logs it as `reqId=...`. `TRUST_PROXY=true` enables correct client-IP when behind a
proxy.

### 2.5 Expanded audit query API
`GET /audit` now filters by `action`/`eventType`, `eventCategory`, `severity`,
`result`, `role`/`actorRole`, `actorId`/`performedBy`, `requestId`, `resourceType`/
`resourceId`, `caseId`, `documentId`, `evidenceId`, `workflowId`, `dateFrom`/`dateTo`
(aliases `startDate`/`endDate`), and a `search` regex across action/reason/targetType/
requestId. Sorting is restricted to a whitelist (`timestamp`, `sequence`, `severity`).

### 2.6 Security monitoring endpoints
- `GET /audit/stats` — windowed totals, severity distribution, failed logins,
  unauthorized attempts, high/critical count, plus the current integrity result.
- `GET /security/alerts` + `POST /security/alerts/:id/acknowledge` +
  `POST /security/alerts/:id/resolve` — the alert engine dedupes open alerts
  (1 h window) and raises `REPEATED_LOGIN_FAILURES`,
  `REPEATED_UNAUTHORIZED_ATTEMPTS` and `AUDIT_INTEGRITY_FAILURE`, each creation
  itself audited (`SECURITY_ALERT_CREATED`). Resolution text containing
  `false positive` flips the alert to `FALSE_POSITIVE`.
- `GET /security/config` (SUPER_ADMIN only) — environment hardening report listing
  configured/missing/unsafe items **by name only**; it inspects `JWT_SECRET`
  (length ≥ 32), `MONGO_URI`, `CORS_ORIGINS` wildcard flags, `NODE_ENV`,
  `TRUST_PROXY`, Firebase credentials and token expiry — and never prints a value.

### 2.7 Rate limiting (rewrite)
Replaced the shared-Map implementation (cross-instance leak + a leaking `setInterval`)
with per-instance stores and lazy cleanup. Exports: `authLimiter` (login/refresh/MFA),
`aiLimiter`, `uploadLimiter`, `downloadLimiter`, `adminLimiter` (audit/security/admin
routes), keyed by IP (+ email for login).

### 2.8 Legal hold (retention protection)
`Case`, `Document`, `Evidence` gained `legalHold`, `legalHoldReason`,
`legalHoldPlacedBy/At` and a `retentionPolicy`/`retentionUntil` (hold sets a 1-year
retention). While a case is under hold its soft delete is refused (403) and all its
documents/evidence refuse deletion; every refusal is audited as a FAILURE with
`reason: 'legal_hold'`. `POST/DELETE /cases/:id/legal-hold` (SUPER_ADMIN) place and
remove the hold, propagating to the case's documents and evidence.

### 2.9 Break-glass (audited foundation, no privilege bypass)
`POST /breakglass/request`, `GET /breakglass`, `POST /breakglass/:requestId/decide`,
`POST /breakglass/:requestId/revoke` — SUPER_ADMIN only. Every transition is audited
(`BREAK_GLASS_REQUESTED/GRANTED/DENIED/REVOKED`). An approved grant explicitly does
**not** confer elevated access in this build; that consumption layer is documented as
future work so the foundation can never act as a silent privilege backdoor.

### 2.10 Security / audit dashboard (frontend)
New pages under `/security` (guarded by `audit.view` permission, linked in the
sidebar):
- Security stats cards + severity breakdown (`/audit/stats`).
- Audit-chain integrity panel with a run-verification button (`/audit/integrity`).
- Security alerts table with status filter, acknowledge and resolve (modal) actions.
- Security configuration report (SUPER_ADMIN only, `/security/config`).

## 3. Files touched
- Models: `AuditLog`, `AuditMeta` (new), `SecurityAlert` (new), `BreakGlassRequest`
  (new), `Case`/`Document`/`Evidence` (legal-hold fields), `models/index`.
- Services: `audit.service` (chain + filters + stats + integrity + alerts),
  `auth.service` (throttle, token/security audits), `securityAlert.service`,
  `breakglass.service`, `case.service`/`document.service`/`evidence.service`
  (legal hold), `utils/securityConfig`, `utils/response`.
- Middleware: `requestId` (new), `rateLimiter` (rewrite), `auth` (HS256 + token
  audits), `rbac` (deny audits), `errorHandler` (requestId, no prod stack traces).
- Routes/controllers: `audit`, `security` (new), `breakglass` (new), `auth`
  (limits), `ai`/`user`/`document` (limits), `case` (legal hold).
- Frontend: `services/audit.service`, `services/security.service` (new),
  `components/audit/SecurityStats|IntegrityCheck|SecurityAlerts|SecurityConfig`,
  `pages/security/SecurityDashboardPage`, `routes/AppRoutes`, `common/Sidebar`.
- Tests: `__tests__/security.audit.test.js` (18 cases: chain linking, ObjectId
  normalization stability, tamper detection, filters, config report, requestId,
  rate-limit isolation).
- Live smoke: `backend/smoke.security.js` (31 checks).

## 4. Verification
- Backend jest: **315 passed / 315** (9 suites from Module 1–7 regressions + 2 new).
- Frontend `npm run build`: green.
- Live smoke `node smoke.security.js` (real MongoDB, real HTTP):
  **31/31** — audit list/filters/stats, chain integrity valid → tamper detected →
  restore → valid, RBAC denials audited, config report leaks no secrets, alerts
  create/acknowledge/resolve, break-glass request/decide, and legal-hold blocks
  across case/document/evidence. The smoke resets the audit chain at start so it
  always runs against a known-valid chain.

## 5. Known limitations
- Chain, alerts and throttling state live in MongoDB / in-process memory;
  horizontal scaling would move ratelimiting and alert de-dup to a shared store.
- `.env` may hold a deliberately short `JWT_SECRET`; the config report flags it —
  a production deployment must use ≥ 32 chars.
- Break-glass approval grants no access (intentional, see 2.9).