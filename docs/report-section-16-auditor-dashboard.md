# Detectra — Section 16 Report: AUDITOR Audit Command Dashboard

**Scope**: Build the real AUDITOR dashboard (`/auditor/dashboard`) on the existing DETECTRA
architecture with real, backend-authoritative data — audit chain, integrity, security metrics
and alerts, legal-hold and break-glass oversight, AI/RAG advisory — and verify
authorization/clearance/IDOR/sensitivity/tamper-chain + browser/backend regressions; document.
Per the Section 16 directive, only AUDITOR was built; SAFETY_RESPONDER, WOMEN_USER and
READ_ONLY_OFFICER dashboards were explicitly **not** delivered; work stops after this section.
**Date**: 2026-09-12 | **Mode**: live API probes + raw-CDP browser smoke + code review + one small backend controller fix

---

## Verdict: 🟢 COMPLETE

The AUDITOR "Audit Command" placeholder was replaced with the **"Audit Command —
Compliance, Integrity & Security Monitoring"** dashboard, fed entirely by the existing backend
authority (audit chain, `/audit/stats`, `/audit/integrity`, security alerts, AI/RAG, case/doc/
evidence/workflow trail endpoints). One backend controller gap (the `actorRole` filter never
reaching the audit service) was fixed at its smallest root cause. Crucially, the **real
compromised hash chain at event 52 is displayed honestly and is never repaired**. All verification
passed:

- **Backend test suite: 501/501 (14 suites)** — after the Section 16 fix, no regression.
- **Frontend production build passes** (CI treat-warnings-as-error).
- **API authz/IDOR probe: 59/59** — see Verification section.
- **Browser smoke: 70/70 CDP checks** — see Verification section.
- **No fabricated data** — integrity, security metrics, alerts, break-glass and legal-hold
  states come from the backend and are rendered exactly as reported (verified against the
  independent hash-chain re-derivation; no "Integrity Valid"/"Secure" fabrication).
- **AI honest scope** — AUDITOR lacks `documents.verify`, so `/ai-analysis` is never linked;
  AI service (:5001) is offline and honestly reported.
- **HIGHLY_CLASSIFIED isolation** — direct GET/timeline 403; `/ai/search` 0 results; audit
  channel intentionally shows only the HC case's metadata events (accountability), never content.

---

## What was built

`frontend/src/pages/dashboards/AuditorDashboard.jsx` (rewritten placeholder, ~1480 lines),
amber/glass compliance-styled UI consistent with prior deliverables:

- **Hero**: "Audit Command" + subtitle **"Compliance, Integrity & Security Monitoring"** +
  `AUDITOR` badge + Signed in identity + live status pills (Backend/Database/Authentication/AI,
  normalized from `/health`) + **Clearance SENSITIVE** pill + date/time + non-destructive Refresh.
- **Requires Attention** — real backend-derived items only: an Integrity-Compromised banner,
  open HIGH security alerts, break-glass chain records, failed-login spike; honest empty state.
- **6 stat tiles**: Total Audit Events (chain size 1000s), Events (24h window), Failed / Denied
  Actions, Failed Logins, High / Critical Events, Integrity Status — all from `/audit/stats` +
  `/audit/integrity`.
- **Audit Integrity** — backend-authoritative `valid / checked / reason` panel:
  **COMPROMISED — "Hash chain broken at event 52 (DOCUMENT_VIEWED)"** (real, live-verified
  against the independent `previousEventHash`→`eventHash` re-derivation); events-checked count;
  statement that the backend is the sole authority and the dashboard never fabricates or smooths
  the result.
- **Security Metrics (24h)** — severity distribution (INFO/LOW/MEDIUM/HIGH/CRITICAL) stacked
  bar + counts + failedLogins + unauthorizedAttempts from `/audit/stats`.
- **Security Activity** — live alerts (OPEN/ACKNOWLEDGED/RESOLVED) with the granted
  **Acknowledge / Resolve** actions; real first alert REPEATED_UNAUTHORIZED_ATTEMPTS present.
- **Audit Event Explorer** — server-side filters (severity, result, event category, **actor role
  (now truly applied server-side)**, dateFrom/dateTo, search regex, sort sequence/timestamp/
  severity) + pagination 15/page + hash-linkage note; **Event Detail modal** (Event ID,
  performedBy, Request ID, Previous event hash / Event hash) with secret fields redacted.
- **Recent Audit Activity** — latest authorized audit events (server-fetched).
- **Legal Hold** — read-only: active freezes in scope from `/cases` flags + `LEGAL_HOLD_*`
  events; **no placement action** (SA-only → 403 at API); honest empty state (none active in
  this clearance).
- **Break-Glass Oversight** — view-only chain records from `/audit?search=BREAK_GLASS`
  (REQUESTED/GRANTED); **no request/decide/revoke** (SUPER_ADMIN only → 403); rendered as
  2 recorded oversight events.
- **Resource Audit Trails** — 4 record-scoped trails: Case Timeline, Document Activity,
  Evidence Activity, Workflow History — each from authorized endpoints; selector + trail list.
- **Search Audit Records** + **Audit Intelligence** (`/ai/search` advisory, ACL/clamp-verified,
  AI-offline honest) + **Sensitivity & Data Isolation** (SENSITIVE cleared; HIGHLY_CLASSIFIED
  blocked chips) + **Backend Authorization Scope** (granted/denied chips + live 403 proof) +
  **Quick Actions** (audit-only, no admin/evidence/workflow mutations).

## Backend fix (Section 16) — root cause, smallest change

`backend/src/controllers/audit.controller.js`: the controller destructured `role` but not
`actorRole`, so `auditService.getLogs`'s supported `actorRole` filter was silently dropped for
every caller. The dashboard's role filter (and any `?actorRole=` API use) was therefore not
enforced server-side. One-line destructure + forward fix; verified live with
`?actorRole=SUPER_ADMIN&action=DOCUMENT_VIEWED` → only SUPER_ADMIN rows; full 501/501 suite
passes. No dependency, model, or route change.

## API authorization probe — 59/59

Live probes as auditor@detectra.com against the running backend (:5005, `/api/v1`):

- **Authorized (200)**: `/audit` + server-side filter combinations, `/audit/stats`
  (window seconds=86400), `/audit/integrity` (valid:false), `/security/alerts` +
  acknowledge/resolve (both granted; each writes an audit event), `/ai/search` (no
  HIGHLY_CLASSIFIED results), `/cases`, `/cases/:id/timeline`, `/documents`,
  `/documents/:id/activity`, `/documents/:id/preview`, `/evidence`, `/evidence/:id/activity`,
  `/workflow/instances`, `/workflow/instances/:id/history`, `/workflow/stats`.
- **Forbidden (403)**: `/admin/dashboard`, `/users`, `/security/config`, `/breakglass` (+
  request), document download, document verify-integrity, workflow action
  ("Insufficient permissions for this workflow action."), legal-hold placement, case close,
  evidence seal/transfer/verify-chain.
- **Sensitivity/IDOR**: HIGHLY_CLASSIFIED case direct GET + timeline → 403 (SA control still
  sees it); `/cases?sensitivity=HIGHLY_CLASSIFIED` → 0 rows; `/audit/:id` and alert-ack on
  arbitrary event → 404 (no IDOR surface).
- **Cross-role**: INVESTIGATION_OFFICER `/audit`, `/audit/integrity`, `/security/alerts` → 403;
  IO `/ai/search` unaffected (regression green).
- **Tamper chain**: independent re-derivation over the fetched window confirms `valid:false`,
  the first broken sequence reported, no earlier mismatch, and an intact link at the reported
  break point — i.e., the backend-reported break is real.

## Browser smoke — 70/70 CDP

Raw Chrome DevTools Protocol run at 1440×900 (and 390px mobile) against
http://localhost:3000:

- Audit Command hero + subtitle + badge + Signed in row + Clearance SENSITIVE pill + status pills.
- All 6 stat tiles present with live values; all 14 spec sections present.
- **Integrity honesty**: "Integrity Compromised" + "Hash chain broken at event 52" + events
  checked count; **no** "Integrity Valid" or "Secure" substring anywhere (no fabrication).
- Event Detail modal: Event ID / Previous event hash / Event hash / Request ID; no
  JWT/bearer token rendered (only the redaction notice, which is the dashboard's own label).
- Break-glass records (4 "Break Glass" mentions), Legal-hold honest state, AI offline honesty,
  HIGHLY_CLASSIFIED Blocked chip, actor-role filter present.
- Negative navigation: `/admin/users` and `/ai-analysis` → `/forbidden` (api.js 403 redirect
  never triggered from within the dashboard).
- **7-role regression**: SUPER_ADMIN, INVESTIGATION_OFFICER, SENIOR_OFFICER, SUPER_OFFICER,
  FORENSIC_OFFICER, LEGAL_OFFICER, COURT_USER dashboards all reachable and rendered.
- Mobile 390px: no horizontal overflow. Zero console errors throughout.

## Files
| File | Change |
|---|---|
| `frontend/src/pages/dashboards/AuditorDashboard.jsx` | Rewritten from placeholder (~1480 lines) |
| `frontend/src/components/common/Reveal.jsx` | Optional `id` passthrough (backward compatible) |
| `backend/src/controllers/audit.controller.js` | Fixed: forward `actorRole` filter to `auditService.getLogs` |
| `docs/ui-auditor-dashboard.md` | Section doc |
| `docs/report-section-16-auditor-dashboard.md` | This report |

## Notes / follow-ups
- The tamper chain is compromised at event 52 by design of the seeded dataset; the backend
  reports it and the dashboard displays it. Repair is intentionally out of scope — the audit
  trail must not be silently rewritten.
- Seed baseline "492 tests" is stale; the actual backend suite is **501/501 (14 suites)** and
  remains green after the Section 16 fix.
- Per the Section 16 directive, SAFETY_RESPONDER / WOMEN_USER / READ_ONLY_OFFICER dashboards are
  NOT built. Awaiting the next instruction.