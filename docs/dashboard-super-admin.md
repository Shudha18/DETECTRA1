# DETECTRA — Super Admin Command Center Dashboard

Part of the ongoing DETECTRA role-wise dashboard work. This implements the
Super Administrator (SUPER_ADMIN) system command center with **live data only** —
no mock statistics, no hardcoded numbers.

---

## 1. Purpose

The Super Admin dashboard is the operational command center for the entire
DETECTRA platform. It gives the Super Administrator an immediate, real-time
view of:

- System health (backend, database, AI service, authentication)
- User population and role distribution
- Investigation / case workload
- Document intelligence and AI processing status
- Evidence inventory and chain-of-custody integrity
- Workflow approvals and bottlenecks
- Security posture and audit-chain integrity
- Women-safety / emergency response activity
- Recent administrative events
- Recent cases and documents

Everything rendered on this page is sourced from live MongoDB Atlas (the
`DETECTRA` database) through the protected backend API.

---

## 2. Role & Authorization

| Item | Value |
|------|-------|
| Role key | `SUPER_ADMIN` |
| Human-readable | Super Administrator |
| Route | `/admin/dashboard` |
| Frontend guard | `ProtectedRoute roles={['SUPER_ADMIN']}` |
| Backend guard | `authenticate` + `requireRole(ROLES.SUPER_ADMIN)` |

Authorization is **not** based on the frontend role dropdown on the login page.
The authenticated identity comes from:

1. Firebase Auth sign-in → Firebase ID token
2. Backend `POST /auth/firebase-login` → token verified → MongoDB user lookup/link
3. Backend issues a JWT that carries the real role from the MongoDB `users` record
4. Every protected API request (including dashboard) is enforced by backend
   RBAC middleware (`requireRole`, `requirePermission`) which re-loads the user
   from MongoDB on `authenticate`

A non-admin user calling `GET /api/v1/admin/dashboard` receives `403
Insufficient role permissions` and an audited `UNAUTHORIZED_ACCESS_ATTEMPT`.
A user selecting "Super Administrator" in the login UI whose real account is a
different role is **not** given Super Admin access.

---

## 3. Permissions Used

The dashboard only invokes actions the authenticated user is actually
authorized to perform. Quick-action links are filtered by
`useAuth().hasPermission(...)`. No `if (role === 'SUPER_ADMIN') allow everything`
shortcuts were added beyond what the existing backend `ROLE_PERMISSIONS`
already defines (SUPER_ADMIN legitimately holds every permission in
`ROLE_PERMISSIONS` in `backend/src/utils/constants.js`).

---

## 4. Dashboard Sections

| Section | Purpose | Data source |
|---------|---------|-------------|
| Primary Statistics | 8 tiles: users (total/active), active users, cases, documents, evidence, pending approvals, open security alerts, high/critical cases | `GET /api/v1/admin/dashboard` |
| System Health | Backend / Database / AI Service / Authentication status | `GET /health` (root) + `GET {AI_URL}/health` |
| Security Command Center | Audit-chain integrity banner, open/ack/resolved/total alerts, audit event count | `GET /api/v1/admin/dashboard` (audit + security) |
| User & Role Overview | Role distribution horizontal bars + active/inactive/total | backend aggregation over `users` |
| Investigation Overview | Case status stacked bar + priority (high/critical) | backend aggregation over `cases` |
| Document Intelligence | Document status + AI-status tiles | backend aggregation over `documents` |
| Evidence & Chain of Custody | Evidence status stacked bar + integrity-issue warning + verified count | backend aggregation over `evidences` |
| Approval & Workflow Center | Pending actions, completed / rejected counts | backend aggregation over `workflowinstances` |
| AI Intelligence | AI service availability, capability readiness + advisory disclaimer | `GET {AI_URL}/health` |
| Women Safety & Emergency Response | Active / total / resolved emergency events (no survivor-sensitive detail) | backend aggregation over `emergencyevents` |
| Quick Actions | Permission-filtered links to users, cases, documents, evidence, workflow, security, audit, safety, AI search | frontend routing + `hasPermission` |
| Recent Administrative Activity | Latest audit events (action, actor, time) | backend aggregation over `auditlogs` |
| Recent Cases | Bounded table: number, title, status, priority, sensitivity, created | backend aggregation over `cases` |
| Recent Documents | Bounded table: number, title, case, status, AI status, uploaded | backend aggregation over `documents` |
| Security Alerts Preview | Recent alerts with severity, type, status, description | backend aggregation over `securityalerts` |

---

## 5. API Dependencies

### New endpoint (single aggregated dashboard payload)

```
GET /api/v1/admin/dashboard
Authorization: Bearer <JWT>
Requires: SUPER_ADMIN
```

Returns one JSON object:

```
{
  users:      { total, active, inactive, byRole, recentUsers },
  cases:      { total, draft, open, underInvestigation, pendingReview,
                approved, closed, archived, onHold, rejected,
                highPriority, critical, recentCases },
  documents:  { total, draft, uploaded, processing, pendingReview,
                approved, rejected, archived, aiPending, aiProcessing,
                aiCompleted, aiFailed, recentDocuments },
  evidence:   { total, registered, inCustody, underExamination, transferred,
                returned, sealed, released, archived, integrityIssues,
                integrityIntact },
  workflows:  { total, pending, approved, rejected, completed, cancelled },
  security:   { totalAlerts, openAlerts, acknowledged, resolved, recentAlerts },
  audit:      { total, recentLogs, integrity },
  safety:     { activeEmergencies, totalEmergencies, resolved, recentEvents },
  generatedAt
}
```

### Existing endpoints reused

- `GET /health` — system health (used directly by the System Health panel; the
  backend hardened health endpoint is preserved)
- `GET {REACT_APP_AI_SERVICE_URL}/health` — AI service availability

### Files

- New backend: `backend/src/routes/admin.routes.js`,
  `backend/src/controllers/admin.controller.js`,
  `backend/src/services/admin.service.js`
- New frontend: `frontend/src/services/admin.service.js`
- New component: `frontend/src/components/common/Reveal.jsx`
- Modified: `backend/src/routes/index.js` (mounted `/admin`),
  `frontend/src/pages/dashboards/SuperAdminDashboard.jsx` (full rewrite),
  `frontend/src/components/common/Sidebar.jsx` (branding only)

---

## 6. Security Model

- The dashboard backend route is protected by `authenticate` +
  `requireRole(ROLES.SUPER_ADMIN)`; all other roles get a 403 that is audited.
- No secrets are exposed to the frontend. The dashboard renders only
  aggregate counts and bounded recent records; no passwords, Firebase private
  keys, Mongo URIs, JWT secrets, or internal stack traces.
- Privacy: the Women-Safety panel shows only aggregate counts — no survivor
  names, locations, or other personally identifiable details.
- All dashboard requests flow: React → backend API (JWT) → MongoDB Atlas
  (`DETECTRA`). The frontend never connects to MongoDB directly.
- Firebase remains strictly the authentication layer; the MongoDB `users`
  record is the source of application identity / role / permissions.

---

## 7. Data Sources (MongoDB Atlas → database `DETECTRA`)

| Model | Collection |
|-------|-----------|
| User | `users` |
| Case | `cases` |
| Document | `documents` |
| Evidence | `evidences` |
| EvidenceCounter / ChainOfCustody | `evidencecounters` / `chainofcustodies` |
| WorkflowInstance | `workflowinstances` |
| AuditLog | `auditlogs` |
| SecurityAlert | `securityalerts` |
| EmergencyEvent | `emergencyevents` |

All aggregations are performed server-side in `admin.service.js` using the
existing Mongoose models — no new schema, no duplicated collections.

---

## 8. Loading / Empty / Error States

Every section renders one of:

- **Loading**: initial page load shows a spinner ("Loading system statistics...")
- **Empty**: sections with no data show explicit empty messages ("No cases
  found", "No recent administrative activity", "No security alerts", etc.)
- **Error**: if the dashboard API fails, a full-page error card is shown with
  the real cause (`describeApiError`) and a Retry button
- **Success**: real data rendered with status badges and labels

System Health and AI health failures degrade gracefully — e.g. AI service
offline renders the status "OFFLINE" with the message "AI Service Unavailable"
(never a fake "Online").

---

## 9. Design

- DETECTRA glass theme: translucent `detectra-glass-card`, thin cyan/indigo
  borders, subtle glow, deep midnight/navy background, grid backdrop.
- Typography: clean sans, tight tracking, generous spacing.
- Status is communicated by badge + dot + text (never color alone) for
  accessibility.
- `prefers-reduced-motion` is honored by the existing `detectra.css` media
  rule which collapses animation durations on all elements.
- Responsive: desktop multi-column, tablet 2-column, mobile single-column
  stacked. Tables scroll horizontally on small screens.
- No heavy new chart dependencies — distribution visuals are lightweight
  CSS bars / stacked segments (no new npm packages).

---

## 10. Testing

- Backend: `cd backend && npm test -- --runInBand` → **492/492 passed**
- AI service: `cd ai-service && pytest -q` → **19 passed**
- Frontend: `cd frontend && CI=true npm run build` → **GREEN**
- Security smoke: `node backend/smoke.security.js` → **31/31 passed**
- Manual RBAC smoke: SUPER_ADMIN → 200 with full payload; INVESTIGATION_OFFICER
  → 403 `Insufficient role permissions`
- Live endpoint: `GET /api/v1/admin/dashboard` returns real counts from the
  DETECTRA database (11 users across all 11 roles, 3 security alerts, 23 audit
  events at the time of writing).

---

## 11. Known Limitations

- **Audit-chain integrity break (pre-existing):** the backend `verifyIntegrity`
  reports the hash chain broken at sequence 5 (`UNAUTHORIZED_ACCESS_ATTEMPT`,
  requestId `REQ-1789063042714-129db285`, written during earlier Module 8
  security smoke testing). This is the **real** backend result and is displayed
  as a prominent warning by the Security Command Center. It was not introduced
  by this dashboard; remediation would require repairing/re-seeding the
  affected audit records or accepting the tamper-evident flag.
- **AI Service** was offline during smoke testing, so the AI panel correctly
  displayed "AI Service Unavailable". When the service runs, the panel shows
  "Online" with capability readiness (OCR, verification, anomaly, similarity,
  RAG, case assistant, emergency advisory).
- Emergency / safety counts depend on real `EmergencyEvent` records; with no
  SOS activity yet the panel cleanly shows "No active emergencies".