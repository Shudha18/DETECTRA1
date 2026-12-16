# Section 8 — Secure Sharing & Collaboration (UI Functional Repair)

## Overview
Rebuilds DETECTRA's "Secure Collaboration" workspace end-to-end **around the real backend
capabilities**. The backend sharing service is intentionally disabled in this build and returns
HTTP `501 Sharing is not implemented in this build.` for every sharing operation
(`POST/GET /api/v1/sharing`, `DELETE /api/v1/sharing/:id`). The Collaboration page now renders a
professional, glass-styled workspace that **honestly surfaces that disabled capability** instead of
pretending sharing works, shows **only real authorized-resource data** (ACL-scoped cases,
documents), reflects the user's actual permission state (RBAC), keeps every unauthorized pathway
blocked (real 501s / 403s, never a fake success), and shows collaboration activity from the real
audit trail **only to users holding `audit.view`**. No backend rebuild, no fabricated shares, no
weakened RBAC/ACL/sensitivity/audit.

## Scope
Only the Secure Sharing / Collaboration module surface was repaired. The sharing routes/controller/
service (all intentionally 501), permission catalog, ACL scoping, sensitivity tiers, audit trail, and
all other modules (cases, documents, evidence, safety, dashboards, search, AI) were **not** rebuilt.
One pre-existing data-drift was corrected (a demo account whose role/permissions had been
overwritten) and one role was missing proper read-only permission values.

## Root causes
1. **Stub UI** — `SharingPage.jsx` was a 15-line placeholder ("Document Sharing" heading + 4-line
   `ShareDocument` stub) that implied a working share feature that does not exist.
2. **Disabled backend surfaced as silence** — because the routes return 501, the page had nothing
   real to show, and there was no capability probe, permission visibility, or honest 501 handling in
   the UI; users would have seen an empty/fake surface with no explanation.
3. **No real data endpoint wiring** — the page never loaded the user's authorized cases/documents
   from `/api/v1/cases` and `/api/v1/documents`, so there was no way to show which records are
   actually eligible for collaboration.
4. **Activity hidden behind a footgun** — `/api/v1/audit` returns `403` for roles without
   `audit.view`. Because the frontend's global axios interceptor redirects `403` to `/forbidden`,
   an unconditional audit fetch would bounce Investigation Officer / Read-Only Officer users off the
   page. The activity feed must only fire when the actor holds `audit.view`.
5. **Data drift** — the `readonly.officer@detectra.com` demo account's role had been overwritten to
   `WOMEN_USER` (with WOMEN_USER permissions), so READ_ONLY_OFFICER was untestable; the intended
   READ_ONLY_OFFICER role data itself held stale permission values.

## Changes

### Backend
- `backend/seed-detectra-demo.js` authoritative values verified:
  - `READ_ONLY_OFFICER` permission set corrected to `["cases.view","documents.view","workflow.view","evidence.view"]`
    (previously stale value left the role with no defined permissions).
  - `readonly.officer@detectra.com` record repaired **in the live DB**: role restored to
    `READ_ONLY_OFFICER` with the read-only permission set above (it had drifted to `WOMEN_USER`).
- No backend code was changed. Sharing remains intentionally unimplemented (501) — this is
  preserved behavior documented here, not a gap to paper over.

### Frontend
- `frontend/src/services/sharing.service.js` (new) — API wrapper: `getResourceShares(limit)` →
  `GET /sharing`, `shareResource(data)` → `POST /sharing`, `revokeShare(id)` →
  `DELETE /sharing/:id`, plus `listCases` / `listDocuments` / `listAudit` used for real authorized
  data and real activity.
- `frontend/src/pages/sharing/SharingPage.jsx` — rewritten as the **Secure Collaboration**
  workspace:
  - Hero: "SECURE COLLABORATION" + subtitle "Control authorized access to investigation records and
    track collaboration activity securely." + an `AUDITED ACCESS` badge.
  - **Capability probe** — fires a real `GET /sharing` on mount and renders the honest state:
    "Secure sharing is currently unavailable — External document sharing has not been enabled in
    this deployment." with the backend's own message and `requestId` surfaced, plus a Recheck
    button. Never fabricates an "enabled" state.
  - **Permission visibility** — `documents.share` holders see "Sharing controls are available for
    your account"; everyone else sees "Sharing controls are restricted for your account." (Rule of
    least privilege — verify every claim against the permission store).
  - **Real stats only** — "Sharing Capability" (Disabled, from the probe), "Authorized Cases",
    "Authorized Documents" (counts from the ACL-scoped `/cases` and `/documents` responses).
    No Active/Pending/Expired share counts are faked.
  - **Authorized Resources table** — merges real case rows (`CASE`, uses `/cases/:id` deep link)
    and document rows (`DOCUMENT`, linked to `/documents`) with Type, Resource title/number, Case
    number, Sensitivity pill (NORMAL/CONFIDENTIAL/SENSITIVE/HIGHLY_CLASSIFIED), Status badge, and
    per-row action. Only rows the backend actually returned are shown; Read-Only Officer sees an
    honest empty state "No authorized resources available to your account."
  - **Honest share attempt** — clicking Share (share-capable roles only, i.e. holders of
    `documents.share`) issues a real `POST /sharing`; the resulting **501** opens a professional
    modal: "Sharing is not enabled", "Your request was not completed because this deployment does
    not currently support secure sharing." plus the backend detail + `requestId`, with Close and
    "Return to resource" actions. There is no fake share form, no fake recipients, no fabricated
    success or share links.
  - **Collaboration Activity** — loads real audit events (`GET /audit`) **only when the caller has
    `audit.view`** (avoids the global 403 → `/forbidden` redirect); filters to sharing-related
    events; since sharing is disabled, renders the honest empty state "No collaboration activity
    recorded. Sharing is not enabled in this deployment, so no sharing events are expected."
    Without `audit.view` it renders "Audit visibility is restricted for your account."
  - Error mapping covers 401 / 403 / 404 / 409 / 422 / 429 / 500 / 501 with human-readable
    messages, plus loading spinners and Retry actions.
- `frontend/src/routes/AppRoutes.jsx` — `/sharing` route gate broadened from `documents.share` to
  `cases.view` so Investigation Officer / Read-Only Officer can view the workspace read-only; the
  in-page share controls remain gated on `documents.share`. **Backend authorization is unchanged
  and authoritative** — the page would still 403/501 any action the actor may not perform.
- `frontend/src/components/common/Sidebar.jsx` — "Sharing" nav item gate aligned with the page
  route (`cases.view`) so the workspace is reachable for authorized read-only viewers.
- `frontend/src/components/sharing/ShareDocument.jsx` — dead stub deleted (only referenced by the
  replaced page).

## Behaviour matrix (verified live)

| Actor | Capability probe | Share controls | Authorized resources | Activity feed | Unauthorized attempts |
|---|---|---|---|---|---|
| SUPER_ADMIN | Disabled (501), message + requestId | Available (`documents.share`) | REAL — 22 cases, 22 documents | Shows audit, honest empty state | Share attempt → real 501 modal |
| INVESTIGATION_OFFICER | Disabled (501) | Restricted (no `documents.share`) | REAL — 4 cases, 7 documents (ACL) | "Restricted for your account" (no `audit.view`) | `POST /sharing` → 501, no Share button |
| READ_ONLY_OFFICER | Disabled (501) | Restricted | 0 cases, 0 documents (ACL empty state) | "Restricted for your account" | `POST /sharing` → 501, no leakage |

## Tests
- **Backend suite:** `npm test` (backend) — **492 passed / 492 total**, 14 suites (baseline
  preserved; sharing is intentionally unimplemented and remains covered by the
  "Document Sharing Permissions" suite).
- **Frontend build:** `npm run build` (frontend) — compiled successfully.
- **Browser smoke:** `/tmp/cdp-sharing.mjs` (reused the CDP harness) — **ALL CHECKS PASSED**
  (45 checks) covering SUPER_ADMIN / INVESTIGATION_OFFICER / READ_ONLY_OFFICER: hero, honest
  501 capability banner, permission chips, real resource stats and table, read-only vs share-capable
  rows, honest 501 share modal, restricted/empty activity feed, zero console errors per role, no
  `/forbidden` redirects for restricted roles, and security negatives (POST/GET/DELETE `/sharing` all
  501; `/audit` 403 for non-auditors; no fake success text anywhere).

## Security notes
- Sharing backend remains disabled (501). Nothing in the UI implies sharing succeeds; the only share
  pathway surfaces the real 501 from the server.
- RBAC preserved: only `documents.share` holders see share controls; the page route uses `cases.view`
  for read-only visibility but every mutation is still enforced by the backend.
- ACL preserved: resources shown come from the user's own `/cases` and `/documents` responses; RO's
  zero-result scope is rendered as an honest empty state, not fabricated rows.
- Sensitivity preserved: every resource row shows its real sensitivity tier.
- Audit preserved: activity is only fetched with `audit.view` (avoids the 403 → `/forbidden`
  interceptor redirect); non-auditors are told the trail is restricted, never given partial access.
- No secrets/logging added; no backend modifications.

## Limitations & future requirements
- Sharing is not implemented in this build — enabling it requires backend work (permissions such as
  `cases.share` / `sharing.manage`, sharing models, share-target resolution, audit events for
  grant/revoke) and would then be surfaced live by this UI automatically via the probe.
- Match the deployed frontend bundle to backend behavior; if a future backend enables sharing, the
  capability probe flips the banner and the share workflow goes live with no frontend rebuild.