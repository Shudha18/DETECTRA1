# Part 10 — RBAC, Permissions & Dashboard Business-Logic Audit

## Scope

Part 10 is a **read→verify→fix** audit of DETECTRA's authorization model and the
**business logic each role actually sees** in the frontend. Its goal is a single,
implementation-accurate statement of what every one of the **eleven fixed roles**
can and cannot do, on the backend **and** on the dashboards, plus targeted fixes
for every RBAC/dashboard inconsistency that surfaced.

> **Roles are functional domains, not a sequential chain.**

`SUPER_ADMIN` is a platform-administration role, not "10th rank of officer".
`SUPER_OFFICER` is a *distinct* senior-command role that never inherits
administrative permissions (`users.*`, `admin.manage` etc. are absent from its
matrix). Creating a case as `SUPER_ADMIN` does **not** make that user the
investigator — ownership, assignment, clearance and review authority are
decided by independent rules below.

The audit found the backend enforcement model sound and layered (route +
service + case-level access), verified every dashboard against its real API
permissions, and fixed the specific mismatches listed in
[Findings & fixes](#findings--fixes). Issues that are *intentional* design are
documented as limitations in [Known limitations & documented deviations](#known-limitations--documented-deviations)
rather than "fixed" out of scope.

## 1. Role inventory (eleven fixed roles)

| # | Role | Functional domain (what it IS) |
|---|------|-------------------------------|
| 1 | `SUPER_ADMIN` | Platform administration. All permissions; exempt from separation-of-duties self-review guards as the accountable platform operator. |
| 2 | `INVESTIGATION_OFFICER` | Investigates assigned cases, uploads/ manages documents & evidence, requests forensic, court and legal review. Never assigns, closes, archives or sets priority/sensitivity. |
| 3 | `SENIOR_OFFICER` | Team oversight: assigns cases/investigators, reviews & approves investigations, close authority, emergency operational control. |
| 4 | `SUPER_OFFICER` | Highest officer-command role: senior authority **plus** forensic-request assignment, final super review decisions, evidence seal/transfer. Not administrative. |
| 5 | `FORENSIC_OFFICER` | Works assigned forensic examination requests; verifies documents. Cannot create requests, assign, change case status, or approve/reject documents. |
| 6 | `LEGAL_OFFICER` | Legal review; requests court review. Read-only on case status/closure. |
| 7 | `COURT_USER` | **Controlled, assignment-scoped** court-side reviewer. Sees only cases they are the active assigned court reviewer for, in court-ready status. |
| 8 | `AUDITOR` | Strictly read-only integrity monitoring across cases/documents/workflow/evidence + security-event monitoring. |
| 9 | `SAFETY_RESPONDER` | Emergency response domain: SOS/emergency events, responder assignment, emergency-tagged safety cases. No investigation write authority. |
| 10 | `WOMEN_USER` | Survivor self-service: SOS trigger, journey tracking, emergency contacts, own-case visibility. No investigation authority. |
| 11 | `READ_ONLY_OFFICER` | Literally read-only: `cases.view`, `documents.view`, `workflow.view`, `evidence.view`. Nothing else. |

There is **no twelfth role** and no site-wide "representative" role. Every role
has an explicit clearance map (`CLEARANCE_BY_ROLE`), an explicit permission list
(`ROLE_PERMISSIONS`), and an explicit hierarchy level (`ROLE_HIERARCHY`).

## 2. Case access control model

Access is enforced server-side at **three independent layers** that can never
be bypassed by URL guessing, disabled buttons, or a "role-only" route check:

1. **Route layer** (`rbac.js` `requireRole` / `requirePermission` /
   `requireAnyPermission`) — gates which endpoints a role may hit at all.
2. **Service layer** — every case/document/evidence/review operation calls
   `canViewCase` / `canModifyCase` / `_assertCanAccess` *on the record*.
3. **Query layer** — list endpoints build a per-user filter with
   `buildCaseAccessQuery`, so a role literally *cannot ask* for cases outside
   their scope (they get an empty set, never a widened one).

`canViewCase(user, caseDoc)` rules (exact implementation):

- `SUPER_ADMIN` → true; soft-deleted cases are invisible to everyone.
- Called with sensitivity: `SENSITIVITY_RANK[case] > roleClearance(user)` → false.
- `SENIOR_OFFICER` / `SUPER_OFFICER` → whole casebook at their clearance (**team
  oversight**, matching their assignment/close authority).
- `AUDITOR` → whole casebook read-only at their clearance.
- `COURT_USER` → **only** cases where they are the assigned, **non-completed**
  court reviewer **and** status is `APPROVED | CLOSED | ARCHIVED`.
- `SAFETY_RESPONDER` → **only** cases tagged `emergency:*` (identity-locked;
  investigation cases stay invisible).
- everyone else (`INVESTIGATION_OFFICER`, `FORENSIC_OFFICER`, `LEGAL_OFFICER`,
  `WOMEN_USER`, `READ_ONLY_OFFICER`) → membership: creator, assignedOfficers,
  investigators, assignedTeam, seniorOfficer, superOfficer (`isOnCase`).

`canModifyCase` additionally requires `cases.update` **and** `canViewCase`, and
locks `ARCHIVED`/`CLOSED` records from every non-`SUPER_ADMIN`. Every denial is
audited with a `*_UNAUTHORIZED_ATTEMPT` / denial event so probing cannot happen
silently. Document access (`document.service._assertCanAccess`) re-checks case
access, document activity, sensitivity clearance and (for `COURT_USER`)
verification state on *every* operation including downloads.

## 3. Permission matrix & dashboard mapping (what each role can do / see)

### Divisions of authority (derived from the verified `ROLE_PERMISSIONS`)

| Capability | SUPER_ADMIN | INV. | SENIOR | SUPER | FORENSIC | LEGAL | COURT | AUDITOR | SAFETY | WOMEN | READ_ONLY |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Cases view | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓* | ✓ | ✓† | ✓ | ✓ |
| Cases create | ✓ | ✓ | – | – | – | – | – | – | – | – | – |
| Cases update | ✓ | ✓ | ✓ | ✓ | – | – | – | – | – | – | – |
| Cases assign | ✓ | – | ✓ | ✓ | – | – | – | – | – | – | – |
| Cases status/notes | ✓ | ✓ | ✓ | ✓ | – | – | – | – | – | – | – |
| Cases priority | ✓ | – | ✓ | ✓ | – | – | – | – | – | – | – |
| Cases sensitivity | ✓ | – | – | – | – | – | – | – | – | – | – |
| Cases close | ✓ | – | ✓ | ✓ | – | – | – | – | – | – | – |
| Cases archive | ✓ | – | – | – | – | – | – | – | – | – | – |
| Documents verify | ✓ | – | ✓ | ✓ | ✓ | – | – | – | – | – | – |
| Documents approve/reject | ✓ | – | ✓ | ✓ | – | ✓ | – | – | – | – | – |
| Documents upload | ✓ | ✓ | ✓ | ✓ | ✓ | – | – | – | – | ✓ | – |
| Workflow approve/reject/send-back | ✓ | – | ✓ | ✓ | – | ✓ | – | – | – | – | – |
| Forensic request create/assign | ✓ | ✓/✓ | –/✓ | –/✓ | –/– | – | – | – | – | – | – |
| Forensic request work | ✓ | – | – | – | ✓ | – | – | – | – | – | – |
| Senior review approve/send-back/reject | ✓ | – | ✓ | ✓ | – | – | – | – | – | – | – |
| Legal review approve/send-back/reject | ✓ | – | – | – | – | ✓ | – | – | – | – | – |
| Super review request/decide | ✓ | – | request | ✓ | – | – | – | – | – | – | – |
| Court review request/assign | ✓ | ✓ | ✓ | ✓ | – | ✓ | – | – | – | – | – |
| Court review respond | ✓ | – | – | – | – | – | ✓ | – | – | – | – |
| Evidence seal/transfer/examine | ✓ | examine | seal | seal/transfer | transfer | – | – | – | – | create | – |
| Audit log view | ✓ | – | – | – | – | – | – | ✓ | – | – | – |
| Safety/emergency view | ✓ | ✓ | ✓ | ✓ | – | – | – | – | ✓ | ✓ | – |
| SOS trigger / journey / contacts | ✓ | – | – | – | – | – | – | – | – | ✓ | – |
| Emergency respond/manage/analyze | ✓ | – | manage/analyze | manage/analyze | – | – | – | – | ✓ | – | – |
| Users manage (directory/create/roles) | ✓ | – | – | – | – | – | – | – | – | – | – |

\* assignment-scoped to active court reviews; † emergency-tagged cases only.

`SUPER_ADMIN` holds every permission explicitly. All matrix cells above are
asserted in `backend/__tests__/part10.rbac.dashboard.audit.test.js`.

### Dashboard route mapping (frontend `AppRoutes.jsx`)

| Dashboard | Route | Roles (UI gate) | Backend reality |
|---|---|---|---|
| Super Admin | `/admin/dashboard` | `SUPER_ADMIN` | `users.view` etc. SUPER_ADMIN-only ✓ |
| Investigator | `/investigator/dashboard` | `SUPER_ADMIN, INVESTIGATION_OFFICER, SENIOR_OFFICER, SUPER_OFFICER` | senior/super can view + act on own cases ✓ |
| Senior Officer | `/senior/dashboard` | `SUPER_ADMIN, SENIOR_OFFICER` | ✓ |
| Super Officer | `/super/dashboard` | `SUPER_ADMIN, SUPER_OFFICER` | ✓ |
| Forensic | `/forensic/dashboard` | `SUPER_ADMIN, INVESTIGATION_OFFICER, FORENSIC_OFFICER` | IO can create/assign requests; FO works them ✓ |
| Legal | `/legal/dashboard` | `SUPER_ADMIN, LEGAL_OFFICER` | ✓ |
| Court User | `/court/dashboard` | `SUPER_ADMIN, COURT_USER` | ✓ |
| Auditor | `/auditor/dashboard` | `SUPER_ADMIN, AUDITOR` | ✓ (see limitations) |
| Safety Responder | `/safety/dashboard` | `SUPER_ADMIN, SAFETY_RESPONDER` | ✓ (`investigation_offices` removed in Part 10) |
| Women User | `/women/dashboard` | `SUPER_ADMIN, WOMEN_USER` | ✓ |
| Read-Only | `/readonly/dashboard` | `SUPER_ADMIN, READ_ONLY_OFFICER` | ✓ |

Top-level module routes (`/cases`, `/documents`, `/workflow`, `/evidence`,
`/safety`, etc.) are gated by **permission strings** via `ProtectedRoute`
(`cases.view`, `documents.view`, `workflow.view`, `evidence.view`, `safety.view`,
`documents.verify` …). These mirror backend `PERMISSIONS` values — the sidebar
and the backend can therefore never disagree about *who sees what menu item*.

## 4. Officer / investigation roles — visibility & actions

`INVESTIGATION_OFFICER`: **assignment-scoped** (`isOnCase`). Sees their cases,
creates updates, notes, documents, evidence, workflow; **may not** assign, set
priority/sensitivity, close, archive, or approve/reject anything. May request
forensic examination (and assign a forensic officer), request court review (and
assign the court user), and request legal review — all on their own cases.

`SENIOR_OFFICER` / `SUPER_OFFICER`: whole-casebook oversight at their clearance,
plus update/status/priority/close and (super) final review decisions. Neither
may set sensitivity (escalation is `SUPER_ADMIN`-only as it changes the access
envelope of the case) and neither may archive (archival is platform-level in
this matrix; the CLOSED-first gate also applies to any path that could attempt
it).

## 5. Senior officer dashboard logic

- **Overview cards / stats**: `GET /cases/stats` is clearance-scoped via
  `buildCaseAccessQuery` — a senior officer never counts cases above their
  clearance or outside their team's casebook; the dashboard numbers are derived
  from the same filter the list uses, so the screen cannot lie.
- Case list: whole casebook at clearance. Detail: full read/write after
  `canModifyCase`.
- **Assign investigators / change priority / close**: actions call the
  dedicated service guards (`cases.assign`, `cases.priority`, `cases.close`),
  each audited. Close goes through the closure gate + SoD.
- **Senior/super review decisions**: `seniorReview`/`superReview` services
  enforce the reviewer cannot be the case creator or report submitter (SoD).

## 6. Forensic officer dashboard logic

- Works **assigned** `FORENSIC_REQUEST_WORK` items only. List queries are
  assignment-scoped; a forensic officer cannot open a request assigned to
  someone else.
- Can verify documents (`documents.verify`) once version/integrity checks pass;
  cannot approve/reject documents, cannot create requests, cannot change case
  status. Examination findings only write to the request they are assigned to.

## 7. Legal officer dashboard logic

- Legal review actions (`legalReview` service): reviewer SoD against
  creator/submitter; request/response lifecycle validated.
- Can request court review and **assign the court user** (`court.review.assign`).
- Read-only over the case surface: no `cases.update/status/close`, no
  document upload. Document approve/reject is available **only in the legal
  review context** (`documents.approve`/`documents.reject`), never as a
  lifecycle close.

## 8. Court user dashboard logic

- `COURT_USER` sees **only** cases where they are the assigned, active
  (`status !== COMPLETED`) court reviewer AND status is
  `APPROVED | CLOSED | ARCHIVED` — enforced in `canViewCase` **and** in the
  list query (`courtReviews.$elemMatch`). This prevents browsing-all of
  court-ready cases and is revocable by completing the round.
- Document access is verification-gated; the review response is the only
  write the role holds (`court.review.respond`).

## 9. Auditor dashboard logic

- `AUDITOR` is **read-only** across the investigation surface
  (`cases.view`, `documents.view`, `workflow.view`, `evidence.view`,
  `forensic.request.view`, `audit.view`, `safety.view`, `emergency.view`).
  The security/audit console's `security.config` endpoint stays `SUPER_ADMIN`
  only — an auditor sees the audit log and security events, and may
  acknowledge/resolve security alerts (see limitations).

## 10. Safety responder dashboard logic

- `/safety/dashboard` is `SUPER_ADMIN` + `SAFETY_RESPONDER`. (Part 10 removed
  `INVESTIGATION_OFFICER` from `SAFETY_ROLES`: an investigator must not see
  responder-only actions the backend refuses.)
- `/safety/respond` (`POST /safety/respond`) requires
  `SAFETY_RESPONDER | SUPER_ADMIN`.
- `SAFETY_RESPONDER` sees **only `emergency:*`-tagged** cases and the
  emergency event stream; investigation cases are identity-locked.

## 11. Women user dashboard logic

- `WOMEN_USER` is survivor self-service: SOS trigger, journey tracking,
  emergency contacts. Cases they participate in are visible (`isOnCase`), with
  document/evidence upload for their own reports. No case status/create/assign
  authority anywhere. Emergency routes are authenticate-only with
  ownership scoping in the emergency service (`triggerEvent`, `journal`,
  `contacts`, `journeys`).

## 12. Read-only officer dashboard logic

- Exact matrix: `cases.view`, `documents.view`, `workflow.view`,
  `evidence.view`. Every write permission is absent — buttons are not merely
  hidden, the backend rejects each mutating endpoint and each service-level
  `canModifyCase` call, so the role **cannot** modify anything even with a
  crafted request.

## 13. Separation of duties, final decisions, closure–archive–reopen

DETECTRA's core guardrail: **a final decision is a distinct human action, never
a status flip the creator/submitter can perform on themselves.**

- **Approve/reject** (`UPDATE /cases/:id`): requires
  `AUTHORITY_TRANSITIONS` membership (`SUPER_ADMIN | SENIOR_OFFICER |
  SUPER_OFFICER`) **and**, added in Part 10, an explicit SoD check: the actor
  cannot be the case *creator* or the *investigation report submitter* (unless
  `SUPER_ADMIN`). Previously this generic path was the one review/close/reopen
  route that lacked the self-review guard — it is now aligned with the
  dedicated review and close/reopen services.
- **Close** (`POST /cases/:id/close`): `cases.close` + `canViewCase` + 10-char
  reason + **closure gate** (investigation report, senior approval, conditional
  legal/super/court reviews satisfied, no outstanding forensic request) + SoD.
- **Archive** (`POST /cases/:id/archive`): `cases.archive` (**SUPER_ADMIN-only**
  in the matrix) + CLOSED-first + reason; removes the case from the search
  index, keeps all records.
- **Reopen** (`POST /cases/:id/reopen`): `cases.status` + senior/command role +
  status ∈ {CLOSED, ARCHIVED, REJECTED, ON_HOLD} + reason + SoD.
- Closing/archiving can **never** be reached via the generic status path alone:
  the update path enforces the same permission gates, reason requirement, and
  CLOSED-first rule (defense against `cases.status` manipulation).

## 14. Frontend↔backend dashboard consistency (the audit's "dashboard" half)

Every dashboard was cross-checked against its real API permissions. The
mismatches found and fixed:

1. **Assignment dropdowns were broken for every non-README-SUPER_ADMIN user.**
   `CaseDetail.jsx` and `CourtReviewPanel.jsx` populated assign/investigator/
   court-user dropdowns via `userService.getAll(...)`, which is gated by
   `users.view` (SUPER_ADMIN-only). An IO/senior/super/legal officer *saw* the
   dropdown, but the backend answered 403. Part 10 adds a new scoped, role-safe
   endpoint `GET /api/v1/users/assignable` (gated by
   `requireAnyPermission(cases.assign, forensic.request.assign,
   court.review.assign, legal.review.request)`) that returns **only active,
   assignable functional roles** (IO, senior, super, forensic, legal, court)
   with a minimal lean projection. The two components now use it.
2. **`SAFETY_ROLES` contained `INVESTIGATION_OFFICER`.** The responder
   dashboard is responder-only; IO access was removed (IO still reaches
   `/safety` Safety Home + `/safety/emergency` via `safety.view` /
   `EMERGENCY_VIEW`).
3. **Frontend `PERMISSIONS` was missing backend keys.** Part 10 mirrors the
   full backend permission vocabulary in `frontend/src/utils/constants.js`
   (`users.manage_roles`, `cases.assign`, `cases.priority`,
   `cases.sensitivity`, `cases.notes`, `workflow.create/submit/cancel/
   delegate`, `safety.emergency_trigger/emergency_contacts/journey_track/
   emergency_view/emergency_respond/emergency_manage/emergency_analyze`),
   keeping legacy aliases (`document.*`) intact. No code referenced the missing
   keys, so the addition is behavior-neutral.
4. **`preventSelfModification` dead comparison.** `req.params.id` (string)
   vs. `req.user.id` (ObjectId) never matched, silently disabling the
   self-guard at the route layer. Now compared via `String()` normalization
   (service layer still enforces the same checks as belt-and-braces).
5. **AI indexing was unscoped.** `POST /ai/index/document` and `/ai/index/case`
   indexed any record to the AI/embedding pipeline without a case-access check.
   They now enforce `document._assertCanAccess` / `canViewCase` first, so
   unauthorized documents/cases are **never** supplied to AI.
6. **Self-approval gap on the generic status path** (see Section 13).

## AI authorization (Part 10 findings)

- `POST /ai/verify/document/:id` — `requireRole(FORENSIC_OFFICER,
  SUPER_ADMIN)` and `_assertCanAccess` in the controller. An IO passes the role
  gate... it is now also record-scoped, so a forensic officer can verify only
  documents they may access.
- `/ai/search`, `/ai/rag`, `/ai/summarize`, `/ai/contradiction`,
  `/ai/conversations` — authenticate-only routes whose **service layer**
  scopes results to the caller (search.service filters by `canViewCase` /
  `buildCaseAccessQuery`). Documented as a deliberate
  service-scoped (not route-scoped) design.
- `/ai/index/document`, `/ai/index/case` — `requireRole(SUPER_ADMIN,
  SENIOR_OFFICER, SUPER_OFFICER, INVESTIGATION_OFFICER)` plus (new) case-access
  checks in the controllers.

## Findings & fixes

| # | Finding | Fix |
|---|---------|-----|
| 1 | `preventSelfModification` never fired (ObjectId vs string) | Normalize with `String()` in `rbac.js`; tests added |
| 2 | Generic `updateCase` → `APPROVED`/`REJECTED` lacked SoD self-review guard | SoD guard in `case.service.updateCase` (creator/submitter blocked unless `SUPER_ADMIN`) |
| 3 | `ai.indexDocument`/`ai.indexCase` indexed without access control | `_assertCanAccess` / `canViewCase` scoping |
| 4 | Assign/investigator/court-user dropdowns hit a SUPER_ADMIN-only endpoint | New `GET /users/assignable` (scoped, minimal projection) consumed by `CaseDetail` + `CourtReviewPanel` |
| 5 | Frontend `PERMISSIONS` missing 16 backend keys | Mirrored in `frontend/src/utils/constants.js` |
| 6 | `SAFETY_ROLES` included `INVESTIGATION_OFFICER` | Removed; responder dashboard is responder-only |

## Known limitations & documented deviations

Kept intentionally (each is a deliberate design decision, noted here so they are
never mistaken for a Part 10 regression):

1. **`AUDITOR` may acknowledge/resolve security alerts.** The Auditor dashboard
   explicitly documents that `security.config` is 403 while alert
   acknowledge/resolve are granted — an intentional "security monitoring
   oversight" grant (the auditor watches security events but cannot change
   policy). Verified: alert mutations are the only writes `AUDITOR` holds.
2. **`SAFETY_RESPONDER` sees the full emergency event stream team-wide.**
   Responders operate as a team over SOS/emergency events; per-event ownership
   is on the responder assignment for *response* actions, while *viewing* the
   stream is team-wide. This is the documented team-based model.
3. **Some routes are authenticate-only (workflow, emergency, safety, AI
   search/RAG)** and rely on service-level authorization rather than route
   RBAC. Verified: every such service re-checks permissions and case access.
4. **Archival is `SUPER_ADMIN`-only in this matrix** (`cases.archive` exists
   for no officer role). This is a deliberate Part-9/10 outcome: archiving is
   platform-level and always CLOSED-first.
5. **`Case stats`/dashboard aggregates** are clearance- and scope-filtered; a
   senior officer's totals reflect only what they can see.

## Tests & verification

- New focused suite: `backend/__tests__/part10.rbac.dashboard.audit.test.js`
  (48 tests) covering the permission-matrix contract, the `preventSelfModification`
  normalization, the `/users/assignable` route gating + payload scoping, the
  status-path separation of duties, and the AI indexing authorization.
- Full backend regression: **21 suites / 789 tests pass** (741 existing + 48
  new) — including the pre-existing "approval requires senior authority" test,
  confirming the new SoD guard does not change legitimate review authority.
- Frontend production build passes (`CI=true npx react-scripts build`).

## Conclusion

DETECTRA's RBAC is defense-in-depth (route + service + record). Part 10
verified all eleven roles against the real code, closed the four remaining
authorization gaps (self-approval via the generic status path, unscoped AI
indexing, dead self-modification guard, broken assignment dropdowns), brought
the frontend permission vocabulary in sync, locked every guarantee into the
regression suite, and documented the deliberate deviations. **The role matrix,
the dashboards, and the access-control model are now mutually consistent and
test-enforced.**

---

### Sign-off checklist

- [x] 11 fixed roles, functional domains, no 12th role
- [x] Permission matrix verified against `ROLE_PERMISSIONS` + `CLEARANCE_BY_ROLE`
- [x] Case access / sensitivity / IDOR rules verified (`canViewCase`,
      `canModifyCase`, `buildCaseAccessQuery`, `_assertCanAccess`)
- [x] Per-role dashboard business logic verified against real API permissions
- [x] Closure / archive / reopen + SoD verified (including new status-path SoD)
- [x] AI indexing authorization fixed and tested
- [x] Assignment dropdowns fixed via scoped `/users/assignable` endpoint
- [x] Frontend `PERMISSIONS` in sync; `SAFETY_ROLES` corrected
- [x] Known limitations documented
- [x] Backend suite green (789) + frontend production build green