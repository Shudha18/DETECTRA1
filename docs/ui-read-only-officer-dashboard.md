# UI — Read-Only Officer Dashboard — "Read-Only Officer Console"

Scope: **`READ_ONLY_OFFICER` only**, built in Section 19. Route:
`/readonly/dashboard` (guard roles `SUPER_ADMIN`, `READ_ONLY_OFFICER`).
Login: **Read-Only Officer** · `readonly.officer@detectra.com` /
`Detectra@123` → lands on the dashboard.

Frontend file: `frontend/src/pages/dashboards/ReadOnlyOfficerDashboard.jsx`
(new). It reuses the existing case, document, evidence and workflow backends
via already-authorized endpoints. No new backend routes were added. DETECTRA
glass aesthetic (`detectra-glass-card`, grid-bg, pills, status badges),
responsive, `prefers-reduced-motion`-safe.

## Design intent

The READ_ONLY_OFFICER has the platform's most limited access profile:
`cases.view`, `documents.view`, `workflow.view`, `evidence.view`. No writes,
no uploads, no downloads, no workflow actions, no audit log, no safety module.
The dashboard makes this restriction a visible first-class feature rather than
hiding it — the Access Scope card, stat-tile read-only indicators, and footer
copy all reinforce that nothing on the page can be modified.

## Screen sections

1. **Page header** — "Read-Only Officer Console" + `READ ONLY OFFICER` badge;
   subtitle "View-only access across the case records, documents, workflow and
   evidence you are authorized to see"; user name/identity; granted permissions
   listed inline (`cases.view · documents.view · workflow.view · evidence.view`);
   system health summary; live clock and refresh button.
2. **Global search bar** — links to `/search` (case-scoped AI search, ACL
   clamped). Only shown when `cases.view` is granted.
3. **Access Scope card** — two-column grid: left side "Granted — read" with
   the four view permissions + explanatory notes; right side "Denied — write /
   act" with six representative write/action permissions + 403 notes. Footer
   copy reinforces "nothing can be created, uploaded, downloaded, transferred,
   approved or modified".
4. **Requires Attention card** — derived from the real data the role can see:
   high/critical cases, pending-review cases, pending-review documents,
   integrity-flagged evidence, correction-required workflows. If empty, shows
   "No flagged records in your current view" with a green check.
5. **Primary statistics** — six `StatTile` cards (Cases In Scope, High /
   Critical, Documents In Scope, Evidence Records, Workflow Instances,
   Integrity Flags), each with a `read` label to reinforce the read-only
   frame.
6. **Cases In Scope** — read-only table of up to 8 authorized cases: case
   number, title, status pill, sensitivity badge, updated timestamp, "View"
   link to the case detail page. Footer text shows record count and
   "read only".
7. **Case Status Overview** — stacked bar + high/critical counts derived from
   `caseService.getStats`, scoped to authorized records.
8. **Workflow Distribution** — read-only count of workflow instances +
   stacked status bar. Copy reads "Read-only — no approval actions available".
9. **Documents In Scope** — card list of up to 8 document records: title,
   document number, case number, status pill, sensitivity badge. Footer note:
   "Download and preview are not granted to READ_ONLY_OFFICER."
10. **Evidence & Chain of Custody** — evidence summary metrics (total, in
    custody, examining, sealed) from `evidenceService.getDashboard`, up to 6
    recent evidence records with status/integrity pills. Integrity issue banner
    when flagged. Footer note: "Chain-of-custody actions are not granted."
11. **Recent Workflow Instances** — up to 8 workflow instance cards with name,
    status, entity ref and timestamp.
12. **AI Intelligence Status** — health check of the AI service; search status;
    explicit note that "Deep Document AI" is "Not granted". Footer: "AI
    search is ACL-clamped to the records you are authorized to access."
13. **Navigation card** — filtered quick-action links (Browse Cases, Browse
    Documents, Evidence Ledger, Workflow Board, Search Records); every link
    uses read-only icons (`EyeIcon`). Footer: "Every destination renders
    view-only content."
14. **Recent Activity In View** — combined timeline of the 10 most recent
    records across cases, documents, evidence and workflows the role can see.
15. **System Health** — backend, database, AI service, authentication status
    indicators. Green callout: "No writes are performed by this console; every
    view is scoped to the records your role can access."
16. **Footer** — "DETECTRA · Read-Only Officer Console · All data shown is
    scoped to your authorized access · Nothing here can be modified".

## RBAC verification (positive scope)

| Endpoint | Method | Expected |
|---|---|---|
| `/api/v1/cases` | GET | 200 (cases.view) |
| `/api/v1/cases/stats` | GET | 200 (cases.view) |
| `/api/v1/documents` | GET | 200 (documents.view) |
| `/api/v1/evidence/dashboard` | GET | 200 (evidence.view) |
| `/api/v1/evidence` | GET | 200 (evidence.view) |
| `/api/v1/workflow/stats` | GET | 200 (workflow.view) |
| `/api/v1/workflow/instances` | GET | 200 (workflow.view) |
| `/api/v1/ai/search` | POST | 200 (ACL-clamped) |

## RBAC verification (denial scope)

All of the following return **403** for `READ_ONLY_OFFICER`:

- `POST /cases`, `PUT /cases/:id`, `POST /cases/:id/assign`, `POST /cases/:id/close`
- `POST /documents` (upload), `GET /documents/:id/download`, `POST /documents/:id/verify`
- `POST /workflow/instances/:id/action` (approve/reject/send-back)
- `POST /evidence` (register), `POST /evidence/:id/transfer`, `POST /evidence/:id/seal`
- `GET /audit`, `GET /audit/export`
- `GET /admin/dashboard`, `GET /admin/users`
- `GET /security` (security dashboard)
- `GET /safety` (safety dashboard), `POST /api/v1/emergency/sos`

Frontend route negatives (`/forbidden`):

| Route | Permission required | Result |
|---|---|---|
| `/audit` | audit.view | 403 → /forbidden |
| `/security` | audit.view | 403 → /forbidden |
| `/safety` | safety.view | 403 → /forbidden |
| `/safety/sos` | safety.emergency_trigger | 403 → /forbidden |
| `/admin/users` | users.view | 403 → /forbidden |
| `/ai-analysis` | documents.verify | 403 → /forbidden |

## Data honesty

- All counts, statuses and records come exclusively from the backend (no
  fabricated data).
- The evidence summary is computed from ACL-filtered evidence records; the
  totals match what the API returns.
- The workflow queue count comes from `workflowService.getStats().queueTotal`
  which reflects only the pending items this role can see.
- AI service status is fetched directly from `/health`; "offline" is honest
  when the service is down.
- The dashboard never claims "write" capabilities it does not have.

## Relation to other role dashboards

- This role previously landed on `/investigator/dashboard` (INVESTIGATION_ROLES
  included READ_ONLY_OFFICER). It now has a dedicated route and avoids
  confusion with the Investigation Officer's write-enabled workspace.
- SUPER_ADMIN retains access to `/readonly/dashboard` for demonstration
  purposes, consistent with all other role-specific dashboard routes.

## Runtime environment (reported for this section)

| Component | Version / state |
|---|---|
| Node.js | v24.20.0 |
| React | 18.3.1 |
| Backend API | `:5005` (14 suites, 501 tests) |
| Frontend CI build | `CI=true` · GREEN · no warnings |
| AI Service | `:5001` optional — dashboard reports offline state honestly |
