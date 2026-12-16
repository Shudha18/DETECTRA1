# Detectra — Master Business-Logic & RBAC Reference

**Purpose**: Single source of truth for how Detectra's backend *actually* enforces business logic and RBAC — consolidating Modules 5–10 and the Section 10/11/12 audits into one verifiable reference.
**Date**: 2026-09-15 | **Backend**: Node/Express `:5005` (authoritative) | **Frontend**: React `:3000` | **AI**: FastAPI `:5001` (offline during this audit) | **DB**: MongoDB Atlas `DETECTRA` (8.0.32)
**Verification**: 501/501 backend tests green · `CI=true react-scripts build` green · secrets scan clean (see §24).

---

## 1. Architecture Map

```
┌────────────────┐  HTTPS/JSON   ┌───────────────────┐   ┌────────────────────┐
│ React SPA :3000 │ ───────────▶ │ api/v1 Express :5005│──▶│ MongoDB Atlas      │
│ 11 role pages   │ ◀─────────── │  auth → rbac → svc  │   │ DETECTRA (8.0.32)   │
└────────────────┘              └───────────────────┘   └────────────────────┘
                                        │ (AI RAG, advisory only)
                                        ▼
                                ┌────────────────────┐
                                │ FastAPI ai-service :5001 │  OCR / classify / anomaly / similarity / RAG
                                └────────────────────┘
```

- **Backend is authoritative.** Every permission, clearance, status transition, and scope check is enforced server-side; the frontend only *hides* what the backend *rejects*.
- **No background workers.** Timers/check-ins/audits run **lazily** on requests (owner-scoped reads + explicit manage-level evaluate). This is deliberate (testable, deterministic, no unowned processes).

---

## 2. Role Inventory (exactly 11 — never a 12th)

| Role | Dashboard | Key permissions | AI | Search | Workflow | Data scope |
|---|---|---|---|---|---|---|
| SUPER_ADMIN | SuperAdminDashboard | All 62, incl. USER_MANAGE, BREAK_GLASS, SUNSET_REVIEW | All | All | All | Global + highest clearance |
| INVESTIGATION_OFFICER | InvestigationOfficerDashboard | CASES_CREATE/MANAGE/STATUS, EVIDENCE, DOCUMENTS, SAFETY_VIEW, EMERGENCY_VIEW | advisory | Cases | Own steps | Own cases + assigned work |
| SENIOR_OFFICER | SeniorOfficerDashboard | Superset of IO + CASES_ASSIGN/CLOSE/ARCHIVE, WORKFLOW_DELEGATE, EMERGENCY_MANAGE | All | All cases | Steps + ops | All non-restricted |
| SUPER_OFFICER | SuperOfficerDashboard | + CLEARANCE all, FORENSIC transfer, CLOSE/ARCHIVE | All | All | Steps + ops | Everything incl. HIGHLY_CLASSIFIED |
| FORENSIC_OFFICER | ForensicOfficerDashboard | EVIDENCE manage/transfer/examine, DOCS_VERIFY | All | Evidence/Docs | Steps | Evidence chains (incl. classified) |
| LEGAL_OFFICER | LegalOfficerDashboard | Legal hold, case view on assigned cases, DOCS_VERIFY | advisory | Cases | Steps | Assigned cases + legal actions |
| COURT_USER | CourtUserDashboard | READ-only cases, DOCS/EVIDENCE view (subset), NOT download/chain | **blocked** | **blocked for EVIDENCE/DOCUMENT chunks** | Requester steps only | APPROVED/CLOSED/ARCHIVED cases only |
| AUDITOR | AuditorDashboard | AUDIT_VIEW, ALERTS_VIEW, SECURITY config (read), case browse | — | Audit/security | — | Global audit + alerts; confidential cases |
| SAFETY_RESPONDER | SafetyResponderDashboard | EMERGENCY_TRIGGER/MANAGE/RESPOND/ANALYZE, JOURNEY_TRACK, READ_ONLY case browse | advisory | Emergency | — | Safety events + journeys; see-own |
| WOMEN_USER | WomenUserDashboard | SOS/emergency trigger, JOURNEY_TRACK, own contacts, DOCUMENTS_VIEW/UPLOAD (no DOWNLOAD), READ_ONLY case browse | advisory | own records | — | Her own SOS events/journeys/contacts; never investigator cases |
| READ_ONLY_OFFICER | (routes to IO dashboard, read-only) | READ_ONLY across case/doc/evidence/workflow | advisory | Cases | Steps view | All visible cases; **zero mutations** |

Mapping: `backend/src/utils/constants.js` ROLE_PERMISSIONS (:93-309), CLEARANCE_BY_ROLE (:1005-1017), ROLE_HIERARCHY (:15-27); frontend `src/routes/AppRoutes.jsx`.

---

## 3. Authentication & Token Lifecycle

- **Login**: email/password → verify → MFA branch (JWT short-lived) → `ACCESS_TOKEN` (15 min, `type: 'access'`) + `REFRESH_TOKEN` (30 d, `type: 'refresh'`). `src/middleware/auth.js`.
- **`authenticate` middleware** now rejects refresh tokens outright: `decoded.type === 'refresh'` → audit `refresh_token_used_as_access_token` (HIGH, FAILURE) + 401. Previously any HS256 JWT was accepted, so a stolen refresh token could mint 30 days of impersonation (**FIX P1 today**).
- **Registration**: `POST /auth/register` now **only ever creates WOMEN_USER**. Any requested role ≠ WOMEN_USER → 403 *"must be provisioned by an administrator"*; `roleToAssign` is forced. Elevated roles (INVESTIGATION_OFFICER was the prior default!) are provisioned only by SUPER_ADMIN (`/auth/create-user`) (**FIX P0 today**).
- Credential hardening: bcrypt, account lockout, login-failure audit, JWT HS256 with server secret.

---

## 4. Authorization: RBAC + Clearance

- 62 `PERMISSIONS`; each role → explicit permission set; **no wildcard "admin bypass" that skips checks** — SUPER_ADMIN still passes every `hasPermission`/`canViewCase` gate by listing the perms.
- **Sensitivity clearance** (`SENSITIVITY_RANK` + `roleClearance` + `CLEARANCE_BY_ROLE`): uploads/create above a user's clearance are 403 (except SUPER_ADMIN). Read gates: `canViewCase(user, case)` in `src/utils/caseAccess.js`, used by cases, documents, evidence, workflows, emergency `linkCase`, and search result views.
- Every denial is **audited** (`UNAUTHORIZED_*_ACCESS_ATTEMPT`, HIGH severity, FAILURE result) — makes the negative matrix provable from `/audit`.

---

## 5. Case Object Model & Lifecycle

**Statuses**: OPEN → IN_PROGRESS → UNDER_REVIEW → ESCALATED → APPROVED → CLOSED → ARCHIVED (plus REJECTED/INFO_GATHERED/READY_FOR_REVIEW), governed by `CASE_STATUS_TRANSITIONS` + `AUTHORITY_TRANSITIONS`.

Rules enforced today:
- **Generic PUT can no longer reach CLOSED/ARCHIVED.** `case.service.updateCase` now requires `CASES_CLOSE` for `CLOSED` and `CASES_ARCHIVE` for `ARCHIVED`, and maintains `closedAt`/`archivedAt` (clears them when reopened) (**FIX P1 today** — previously a generic status write with only `CASES_STATUS` bypassed the powered actions and never set `archivedAt`).
- Closing requires reasoning + senior authority; legal hold blocks delete/close; evidence/docs are immutable when on hold.
- **Workflow ↔ case remain deliberately decoupled** in state terms (a workflow approval does not force a case status) — no cross-propagation was added because the operations manual treats them as separate records.

---

## 6. Women Safety & Safe Journeys (Module 9)

**SOS never auto-creates an investigation case.** An SOS/checked-in-miss is a *survivor→response* event; investigators opt in by explicitly linking a case via `POST /emergency/:eventId/link-case` (`linkCase` service method; manage/response users only; validates the case is viewable and not deleted; sets `event.caseCreatedId`; audits `EMERGENCY_CASE_CREATED` with `method: 'explicit_link'`). The prior auto-creation of cases from `triggerEvent` and from missed check-ins was **removed today (P1)** and covered by tests.

**Safe journey model** (extended today — new fields):
- `locationMode`: exactly two values — `LIVE_LOCATION` (geo captured once at start, consented) or `MANUAL_LOCATION` (user-entered coords).
- `vehicleType`: enum WALK/BICYCLE/TWO_WHEELER/AUTO_RICKSHAW/CAB_PRIVATE/TAXI_OPERATOR_APP/BUS/METRO_RAIL/PRIVATE_CAR/OTHER (+ free-text `transportMode`).
- ETA: `expectedArrivalAt` + `estimatedDurationMin` + `delayThresholdMinutes` (default 10).
- Statuses: ACTIVE → ON_TRACK → DELAYED → USER_FEELS_UNSAFE → CHECKED_IN → COMPLETED/ABORTED/MISSED_CHECK_IN/EXPIRED.
- **Delay detection** is lazy: `_evaluateJourneyDelay` marks DELAYED only past `expectedArrival + threshold`, sets `delayMinutes`, audits `JOURNEY_DELAYED` once. Runs on journey list + owner `evaluateTimers`.
- **I feel unsafe**: `POST /safe-journeys/:journeyId/unsafe` → sets `USER_FEELS_UNSAFE`, raises a `THREAT_REPORT` emergency event (HIGH, no auto-case), links `emergencyEventId`, audits `JOURNEY_FEELS_UNSAFE`.
- Lock-downs: check-in never accepts client-policeable status; MISSED_CHECK_IN raises HIGH event + audit when a check-in is overdue and no event exists yet.

**Privacy**: location is stored only from consented capture at start + each user-confirmed check-in; `LOCATION_ACCESSED` is audited on every non-owner read of a shared location. No continuous GPS is claimed.

---

## 7. Emergency Lifecycle

`TRIGGERED → CONFIRMED → ACKNOWLEDGED → RESPONDING → SAFE → RESOLVED` (`CANCELLED`/`ESCALATED` branches), enforced via `EMERGENCY_STATUS_TRANSITIONS` in `%service`. Server rules: `reportedBy`/`priority`/`responderId` never come from the client; `priority` is server-derived (AI advisory or supervisor `priorityOverride` with `SAFETY_OVERRIDE` audit); anonymous reports keep identity out of every response and out of generated case titles. `evaluateTimers` escalates expired timers (idempotent — already-ESCALATED never re-escalated) and evaluates missed check-ins + delays lazily.

---

## 8. Evidence Chain of Custody (Module 5)

Evidence has a **hash-chained custody ledger**: `CUSTODY_EVENT_TYPES` with `eventHash` chaining `previousEventHash`, `integrityHash` from the file, and custody transitions only via the guarded service methods (`transfer → accept → release → return → examine → seal/unseal → archive`). Integrity checks (`integrityCheck`) re-hash and log `EVIDENCE_INTEGRITY_MISMATCH` (CRITICAL) on mismatch. Legal hold blocks deletion/sealing overrides; every failed mutation is a FAILURE audit.

---

## 9. Document Management & Verification (Module 6)

Uploads are multer-first + permission + clearance + **duplicate detection by SHA-256** (case-scoped or global). Duplicate hits audit `DOCUMENT_DUPLICATE_DETECTED`; the **409 now returns a generic message — the existing record's number/case are never leaked to an un-cleared caller** (sanitized today in upload + version-create paths). Verification flow: START_REVIEW → VERIFY/REJECT/CORRECTION_REQUIRED, all guarded (`_assertCanAccess`); verification actions are gated by `DOCUMENTS_VERIFY` (SENIOR/SUPER/FORENSIC + legal review). COURT_USER gets view-only subset (verified/approved docs on visible cases), no download.

---

## 10. Dynamic Workflows (Module 7)

Workflow definitions (DRAFT→ACTIVE→ARCHIVED) drive per-case instances (NOT_STARTED→QUEUED→PROCESSING→APPROVED/REJECTED→SENT_BACK→CORRECTION_REQUIRED→CLOSED). Steps progress via `performAction` with entity-aware ACL (`canViewCase`), delegate/transfer (SENIOR/SUPER only), and `WORKFLOW_UNAUTHORIZED_ATTEMPT` audits. WOMEN_USER/SAFETY_RESPONDER have no workflow access except requester steps.

---

## 11. AI Services & Search (Module 10)

- AI output is **advisory only** (phrasing like *"Potential indicator"*, *"Requires human review"*), reviewed via `AI_EMERGENCY_ANALYSIS`/`DOCUMENT_CLASSIFIED` etc.; supervisors may override with `SAFETY_OVERRIDE`.
- Legit AI users are SUPER_ADMIN/SENIOR/SUPER_OFFICER/FORENSIC; COURT_USER gets AI **disabled** and **COURT_USER's search chunks for EVIDENCE/DOCUMENT are already blocked** (`search.service.js:311-324` blocks affected chunks + filters) — verified, no further change needed.
- **AI hardening today**: OCR `_is_safe_path` now resolves `os.path.realpath` (symlink-escape-proof, regular-file check, allow-listed dirs only); `anomaly/classification/similarity` now return **generic 500 bodies** (stack/internal details only in logs, never to clients).
- Search ACL-clamps every result to what `canViewCase` admits; WOMEN_USER search only ever returns her own records.

---

## 12. Audit Trail & Security Events (Module 8)

Audit records carry `eventType/eventCategory/severity/result/actorRole/performedBy/target*/requestId/caseId...`; tamper-evidence via chained sequence + `eventHash` (integrity check CRITICAL). `SEVERITY_BY_EVENT` drives alerting; new today: `JOURNEY_DELAYED` (MEDIUM/EMERGENCY) and `JOURNEY_FEELS_UNSAFE` (HIGH/EMERGENCY) in the same maps. `/audit` is SA+AUDITOR only.

---

## 13. Sensitivity & Clearance Model

NORMAL < CONFIDENTIAL < SENSITIVE < HIGHLY_CLASSIFIED, ranked in `SENSITIVITY_RANK` with per-role `CLEARANCE_BY_ROLE` (SENIOR≥CONFIDENTIAL, SUPER_OFFICER/FORENSIC=HIGHLY_CLASSIFIED, SA=all, COURT=NORMAL). Same rank drives uploads/creates and reads; `roleClearance()` is applied in documents/evidence/uploads. Emergency module keeps its own `LOCATION_ACCESSED`/privacy carve-outs on top.

---

## 14. IDOR & Cross-Tenant Isolation

- Every read of a resource owned/assigned to another principal re-checks scope: case `canViewCase`, evidence/document owner+case, journeys/contacts `String(userId)===String(user.id)`, emergency owner/responder/manage, workflow entity ACL.
- Emergency `patterns` is aggregate-only; reporter identities never surface in summaries (owner-scoped rebuild of line together with a strict manage path).
- Failures → `UNAUTHORIZED_*_ATTEMPT` audits so cross-tenant probing shows up in `/security/alerts`.

---

## 15. Read-Only Role Guarantees

READ_ONLY_OFFICER takes the IO dashboard shell in read-only mode: its permission set has no mutation perms, so every write path naturally 403s (asserted in the RBAC matrix). COURT_USER's listing/status filters (case.service, evidence.service, document.service) restrict to APPROVED/CLOSED/ARCHIVED — verified, no change needed.

---

## 16. Statelessness / Lazy Evaluation

No cron/background spawns. `_evaluate*` runs inside owner-scoped reads (`listJourneys`) and the explicit manage `evaluateTimers` endpoint. Delays/missed check-ins/timer escalations are therefore deterministic and covered by unit tests, not by ambient processes.

---

## 17. Anonymous / Confidential Reporting

`anonymousReport.isAnonymous` strips identity from responses and generated titles; confidential location sharing honors `privacy.locationRestricted`; location is surfaced only to owner/assigned responder/manage clearance with `LOCATION_ACCESSED` audit on non-owner access.

---

## 18. Error Surface

- Controllers funnel to a JSON error handler (never HTML); unknown routes → JSON 404.
- **No internal detail leaks today**: generic messages for duplicate files, generic 500s from AI, and OTP/refresh flows never echo secrets. Watch real multi-tenant deployment: keep PII/credentials out of exception text (see §23).

---

## 19. Deployment Constraints

- `render.yaml` exposes the AI service as a public URL — **documented limitation, not touched** (out of audit scope to continue deployment work; gate before production).
- AI service was **offline at `:5001`** for this audit → live ai-smoke limited; all AI contract tests pass offline because advisory paths degrade gracefully.
- **OTP/SMS registration**: needs Firebase phone-auth creds to test end-to-end; the service account is present in local `.env` but the flow remains **unverified → documented limitation** (P2), not built as a parallel system.

---

## 20. Change Log (today)

| # | Severity | Change | Files |
|---|---|---|---|
| 1 | P0 | Register restricted to WOMEN_USER only; elevated self-registration 403 | `auth.service.js`, `rbac.integration.test.js` |
| 2 | P1 | Refresh tokens rejected as access tokens (audit + 401) | `middleware/auth.js` |
| 3 | P1 | updateCase CLOSED/ARCHIVED gated (`CASES_CLOSE`/`CASES_ARCHIVE`) + `closedAt`/`archivedAt` | `case.service.js` |
| 4 | P1 | SOS / missed check-in **no longer auto-create cases**; explicit `linkCase` added (route+controller+service+validator+frontend API) | `emergency.service.js`, routes, validators, controllers, `emergency.service.js` (FE) |
| 5 | P2 | Duplicate-409 leaks removed (document + evidence); generic messages | `document.service.js`, `evidence.service.js` |
| 6 | P2 | AI: OCR realpath symlink guard; generic 500 bodies | `ocr.py`, `anomaly.py`, `classification.py`, `similarity.py` |
| 7 | P2 | Safe journey: LIVE/MANUAL modes, vehicle enum, ETA + delay thresholds, DELAYED/ON_TRACK/USER_FEELS_UNSAFE statuses, `reportUnsafe` (+`unsafeReason`), lazy delay eval | `constants.js`, `SafeJourney.js`, `emergency.service.js`, `validators.js`, `safeJourneys.routes.js`, controllers |
| 8 | P2 | Frontend: 401/403 redirect-loop guard; SOS/SOSPage real geolocation + honest copy; journey forms (mode/vehicle/ETA/delay) + "I feel unsafe"; responder "Link case" control | `api.js`, dashboards, `SOSPage.jsx`, `SafeJourneysPage.jsx`, FE `emergency.service.js` |

---

## 21. Verification Evidence

- Backend: `npm test -- --runInBand` → **501/501 pass (14 suites)** including updated `emergency.service.test.js` (SOS no auto-case; missed check-in no auto-case) and `rbac.integration.test.js` (WOMEN_USER-only register).
- Frontend: `CI=true npm run build` → **compiled successfully** (`main.a2f8247a.js` 262.71 kB gzip).
- AI service: all four touched routes pass `ast.parse`; no test fixtures depend on the old error strings.
- JS lint: no lint script shipped; build's conservative CRA config is the gate.

---

## 22. Known Limitations & Deliberately-Not-Done

- No background push/sms/email notifications exist — any UI text implying "team has been notified in real time" has been corrected to say the event is **queued for review**.
- Workflow→case status propagation intentionally NOT added (business keeps records separate).
- Court listing filters, responder button gating, `verifyDocument` closed-case guard, case/evidence custody on closed cases: already correct — not re-changed.
- Frontend `safety.service.js` dead file remains (harmless); backend `safety.service.js` is a stub but `safety.controller.js` delegates to `emergencyService` — no action needed.

---

## 23. Test Strategy

Unit contracts for every lifecycle service (case, document, evidence, workflow, emergency, auth); RBAC negative matrix (all 11 roles × endpoints, live probes in `docs/audit-section-10-11-roles-and-business-logic.md`); route-contract tests pin JSON envelopes (404/401/403/400/201). The full regression file is `backend/__tests__/`; smoke scripts `backend/smoke.*.js` run against a live `:5005`.

---

## 24. Secrets Scan Status

Scan of `backend/src`, `frontend/src` (+ smoke scripts, `.env.example`) excluding node_modules/.venv/build: **no leaked production secrets**. Findings are classified: (a) `LoginPage.jsx` demo credentials for the 11 seeded demo accounts — intentional for the capstone demo (see `docs/demo-credentials.local.md`); (b) `backend/.env` holds the real `MONGO_URI` + Firebase service account — **gitignored at repo root** (`.gitignore:7`), so it never enters version control; repo is not currently a git checkout. Recommendation before any external deployment: rotate those Atlas/Google credentials and keep them purely in environment variables.

---

## 25. Dashboard Inventory

All 11 role dashboards wired in `AppRoutes.jsx`; 1 real (SuperAdmin), plus IO/Senior real, plus WOMEN `report-section-18`, SAFETY `report-section-17` live against emergencies/journeys; remaining sections documented in `docs/report-section-{12..16,19}-*.md`. READ_ONLY_OFFICER maps to the IO shell (read-only).

---

## 26. Glossary

| Term | Meaning |
|---|---|
| P0/P1/P2 | Blocker / must-fix / should-fix (audit priority) |
| Clearance | Max sensitivity a role may write/read (`CLEARANCE_BY_ROLE`) |
| Owner-scoped | Record forced to the authenticated user's own id |
| Lazy eval | Timer/delay/missed-check-in computation on request, not cron |
| Explicit linking | Emergency event → investigation case only by authorized actor (survivor-centric default) |
| HS256 | Symmetric JWT signing — fine once refresh tokens are type-scoped |