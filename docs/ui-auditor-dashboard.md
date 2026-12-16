# Section 16 — AUDITOR Dashboard (Audit Command)

## Overview
The Audit Command (`/auditor/dashboard`) replaces the AUDITOR placeholder with a real,
production-quality dashboard fed **entirely from real, backend-authoritative data** — no mock
statistics, no fabricated alerts, integrity or counters. It reuses only existing APIs and routes:
`/audit`, `/audit/stats`, `/audit/integrity`, `/security/alerts` (+ `acknowledge`/`resolve`),
`/ai/search` (POST), `/cases`, `/cases/:id/timeline`, `/documents`, `/documents/:id/activity`,
`/documents/:id/preview`, `/evidence`, `/evidence/:id/activity`, `/workflow/stats`,
`/workflow/instances`, `/workflow/instances/:id/history`, unauthenticated `/health`
(backend :5005 and AI :5001). The only backend change is a small controller fix (below); the
backend remains the sole authority for permissions, clearance, audit integrity and the tamper
chain, and is **never repaired or smoothed by the dashboard**.

The dashboard is intentionally **oversight-oriented**: AUDITOR holds `audit.view` and can
view/acknowledge/resolve security alerts, but holds no case/document/evidence/workflow/admin
mutations. The frontend never calls an endpoint the role cannot reach; granted/denied scope is
rendered from live probes, and denied modules show honest access notes instead of triggering a
403 redirect.

## Scope
Only the AUDITOR dashboard surface was delivered (one rewritten `AuditorDashboard.jsx`).
No routing or Sidebar changes were needed: `/auditor/dashboard` already existed with
`roles={AUDIT_ROLES: [SUPER_ADMIN, AUDITOR]}` (AppRoutes) and `getDashboardPath()` already
resolved AUDITOR → `/auditor/dashboard`. Per the Section 16 directive, SAFETY_RESPONDER,
WOMEN_USER and READ_ONLY_OFFICER dashboards were **not** built; work stopped after Section 16.

## Backend fix (Section 16)
During live inspection one backend gap was found and fixed at its smallest root cause:

**`audit.controller.js` — `actorRole` filter never forwarded to the service.** The controller
destructured `role` but not `actorRole`, so the service's supported `actorRole` filter was
silently ignored — a caller requesting `?actorRole=SUPER_ADMIN` received unfiltered logs. The
dashboard's role filter was therefore ineffective server-side. Fixed by adding `actorRole` to
the controller destructure and passing it through to `auditService.getLogs(...)`. Confirmed with
`?actorRole=SUPER_ADMIN&action=DOCUMENT_VIEWED` returning only SUPER_ADMIN rows, and the full
501/501 backend suite passing (no regression).

## Clearance & permission basis (backend constants.js)
- **AUDITOR clearance = 2 → SENSITIVE** records. NORMAL / CONFIDENTIAL / SENSITIVE cases,
  documents and evidence can appear; **HIGHLY_CLASSIFIED records can never** (getCases/.document
  ACL clamps to clearance ≤ 2, and `/cases?sensitivity=HIGHLY_CLASSIFIED` returns zero rows).
- **Permissions** (constants.js, lines 267–275): `cases.view`, `documents.view`,
  `workflow.view`, `evidence.view`, `audit.view`, `safety.view`, `safety.emergency_view`.
- **Not granted (live-verified 403)**: all mutation/administration surfaces —
  `users.*`, `admin.*`, `security.config`, `breakglass.*` (all break-glass routes SUPER_ADMIN
  only), `documents.download/integrity`, workflow `approve/reject/send_back`, `cases.close`,
  `cases.legal-hold`, `evidence.seal/transfer/verify-chain`. `/admin/users` → 404 (only
  `GET /admin/dashboard` exists).
- **Audit scope**: `audit.view` + SUPER_ADMIN only — every audit channel is route-gated
  (AUTH/ACCESS/SYSTEM/EVIDENCE/SECURITY/INVESTIGATION/WORKFLOW/DOCUMENT events) and is *not*
  re-scoped by case ACL. This is audit accountability by design: the HIGHLY_CLASSIFIED seed
  case's metadata events (40 events) ARE visible to AUDITOR, but never the record content
  (direct GET of that case → 403; `/ai/search` on its title → 0 results).
- **Security alerts**: routes grant AUDITOR **acknowledge/resolve** next to SUPER_ADMIN
  (verified live: POST acknowledge → OK, resolve → OK; each action writes an audit event).

## Section 16 → dashboard mapping
| Spec goal | Where satisfied |
|---|---|
| Real AUDITOR surface, reuse existing APIs, no duplicate modules | Rebuilt `/auditor/dashboard`; only existing routes + permission set; one backend controller fix only |
| Hero | "Audit Command" + subtitle "Compliance, Integrity & Security Monitoring" + `AUDITOR` badge + Signed in identity + live status pills (Backend/Database/Authentication/AI, normalized `/health`) + Clearance SENSITIVE pill + date/time + Refresh (non-destructive) |
| Requires Attention | Real items only: integrity-compromised banner, open HIGH security alerts, break-glass chain records, failed-login spike; honest empty state when nothing qualifies |
| Stat tiles | Total Audit Events (chain size), Events (24h window), Failed / Denied Actions (unauthorizedAttempts), Failed Logins, High / Critical Events, Integrity Status — all from `/audit/stats` + `/audit/integrity` |
| Audit Integrity (critical) | Backend-authoritative `valid/checked/reason` rendered honestly; real break displayed: **Integrity Compromised — Hash chain broken at event 52 (DOCUMENT_VIEWED)**; no fabricate/smooth/repair; client recomputes the chain from linked hashes (probe-verified) |
| Security Metrics | 24h window (`{from, seconds:86400}`) severity distribution + INFO/LOW/MEDIUM/HIGH/CRITICAL counts + failedLogins/unauthorizedAttempts |
| Security Activity | Live alerts from `/security/alerts` with status; Acknowledge / Resolve actions (granted to AUDITOR) |
| Audit Event Explorer | Server-side filters (severity, result, event category, actor role incl. fixed `actorRole`, date from/to, search, sort sequence/timestamp/severity) + pagination 15/page; rows link hash records; Detail modal shows Event ID, performedBy, Request ID, Previous event hash / Event hash |
| Recent Audit Activity | Latest authorized audit events (server-fetched) |
| Legal Hold | Read-only from `/cases` flags + `/audit` search; **no placement action** (SA-only, 403 at API); shows active freezes in scope — none currently active, honest empty state |
| Break-Glass Oversight | View-only chain records via `/audit?search=BREAK_GLASS` (REQUESTED/GRANTED); **no request/decide/revoke** (SUPER_ADMIN only, 403 at API); surface as recorded oversight events |
| Resource Audit Trails | Per-record authorized trails: Case Timeline (`/cases/:id/timeline`), Document Activity (`/documents/:id/activity`), Evidence Activity (`/evidence/:id/activity`), Workflow History (`/workflow/instances/:id/history`, branch history not deep-linked) |
| Search Audit Records | `/audit` server-side search (regex over action/reason/targetType/requestId) |
| Audit Intelligence | `/ai/search` advisory — bounded by this role's ACL/clearance (HIGHLY_CLASSIFIED case title → 0 results probe-verified); AI service offline (:5001) honestly reported; never a dead `/ai-analysis` link (documents.verify not granted) |
| Sensitivity & Data Isolation | Clearance SENSITIVE panel: Cleared = NORMAL/CONFIDENTIAL/SENSITIVE, Blocked = HIGHLY_CLASSIFIED (chips), plus the audit-channel accountability note (metadata visible, content never) |
| Backend Authorization Scope | Granted/denied permission chips from served constants + live 403 proof; "denied modules return 403 at the API — never bypassed by the UI" |
| Quick Actions | Permission-gated to audit surface: Audit Logs, Integrity Check, Security Activity, Search Audit Records, Compliance Review (view-only; no admin/evidence/workflow actions — none granted) |
| Security / no bypass | Backend ACL + clearance + tamper-chain authoritative; live-verified 403 matrix incl. `/admin/dashboard`, `/users`, `/security/config`, `/breakglass` (+ request), document download / verify-integrity, workflow action, legal-hold, case close, evidence seal/transfer/verify-chain; IDOR HC case → 403; sensitivity clamp; `/audit/:id` and alert-ack on arbitrary event → 404 (no IDOR surface) |
| Loading / Error / Empty | Skeleton cards on first load, per-section "unavailable + Retry", honest empty states (e.g., "No legal-hold freezes in this role's clearance", "Break-glass chain has no recorded events.") |
| Responsive & a11y | Grid→stack layouts, scrollable tables, mobile 390px verified (no horizontal overflow); aria-labels (incl. `Actor role filter`, `Refresh dashboard data`), semantic headers, aria-hidden decorative icons |

## Verification summary (see report for full details)
| Check | Result |
|---|---|
| Backend test suite | 501/501, 14 suites — no regression from the Section 16 controller fix |
| Frontend production build | Passes (CI treat-warnings-as-error) |
| API authz/IDOR probe | 59/59 — authorized 200 (audit + filters, stats, integrity, alerts ack/resolve, ai/search, cases/documents/evidence/workflow trails, preview), forbidden 403 matrix (admin/users/security config/break-glass/download/verify-integrity/workflow action/legal-hold/case close/evidence seal-transfer-verify-chain), IDOR HC case+timeline 403, sensitivity clamp, cross-role (SA control sees HC, IO blocked from /audit), tamper-chain event-52 break independently re-derived, alert actions write audit events |
| Browser smoke (CDP) | 70/70 — Audit Command hero + all sections, live data, integrity-compromised honesty (no "Integrity Valid"/"Secure"), detail modal (no JWT/bearer rendered), break-glass records, AI-offline honesty, sensitivity chips, /admin/users + /ai-analysis → /forbidden, mobile 390px no overflow, zero console errors, 7-role regression (SA/IO/SO/SO/FO/LO/Court) |
| Backend fix verified | `actorRole` filter: SUPER_ADMIN + DOCUMENT_VIEWED returns only SUPER_ADMIN rows |
| No seed mutation | Read-only oversight; only stateful action is security-alert acknowledge/resolve (both granted to AUDITOR by route config) |

## Files created/modified
| File | Change |
|---|---|
| `frontend/src/pages/dashboards/AuditorDashboard.jsx` | **Rewritten** from placeholder (~1480 lines) |
| `frontend/src/components/common/Reveal.jsx` | Optional `id` passthrough on wrapper div (scroll targets; shared component, backward compatible) |
| `backend/src/controllers/audit.controller.js` | **Fixed**: forward `actorRole` filter to `auditService.getLogs` |
| `backend/src/pages/dashboards/SafetyResponderDashboard.jsx`, `WomenUserDashboard.jsx` | Untouched — per directive, not built this section |
| `docs/ui-auditor-dashboard.md` | This file |
| `docs/report-section-16-auditor-dashboard.md` | Verification report |