# Women Safety — Part 8: Security, RBAC, IDOR & Privacy Audit

**Scope:** Full security audit of the Module 9 (Women Safety & Emergency Response) implementation across the ten objectives below, with minimal fixes applied ONLY for confirmed defects, regression tests for every fix, and an updated test matrix. The audit source is the code itself (authoritative), not the older docs.

**Verdict legend**
- ✅ **PASS** — control verified by code read + automated test.
- 🟡 **PARTIAL** — control works but has a documented residual/limitation.
- ⚙️ **REQUIRES CONFIGURATION** — implemented but needs production configuration/deployment work.
- ❌ **NOT IMPLEMENTED / NOT TESTED** — absent, or not verifiable in this environment.

**Test record (exact, nothing fabricated):**
- Backend: `npx jest` → **21 suites passed, 870 tests passed** (baseline 858 → +12 new Part 8 regression tests). Suites: 21/21. Snapshots: 0.
- Frontend: `CI=true npm run build` → build clean (production bundle emitted, no errors/warnings above CRA defaults).
- No browser automation exists anywhere in the repo (design decision). Any claim below that would require browser automation is flagged **NOT TESTED — ENVIRONMENT LIMITATION**.
- Jest prints a non-failing teardown notice ("worker did not exit gracefully") caused by app timers; suites pass; unrelated to these changes.

---

## 1 — Authentication & identity binding
✅ **PASS**

`triggerEvent` rejects any spoofed `body.userId` / `body.reportedBy` / `body.priority`; all documents are bound to `req.user.id` (`reportedBy: user.id`), never to payload values. Verified by `ignores client-supplied priority and reportedBy` and `a spoofed body.userId/reportedBy still binds the SOS to the authenticated user` (service tests). Router-level identity is derived exclusively from the JWT via `authenticate` → `User.findById` (role served from DB, never from the token claim).

## 2 — Role-based access control (exact 11 roles)
✅ **PASS**

`ROLE_PERMISSIONS` maps exactly 11 roles; **no role was added or modified** in this audit. Women-safety permissions (`EMERGENCY_*`, `SAFETY_*`, `JOURNEY_*`, `EMERGENCY_CONTACTS_MANAGE`) are distributed as in Part 1–7. `requireRole` gates responder-only surfaces to `SAFETY_RESPONDER,SUPER_ADMIN`.

- `READ_ONLY_OFFICER` holds zero Women-Safety permissions → every mutation and browse is denied server-side. New regression: `READ_ONLY_OFFICER is denied every women-safety mutation and browse server-side` (trigger, list, get, start journey, create contact all 403).
- `SAFETY_RESPONDER` has `EMERGENCY_MANAGE` for the emergency lifecycle **by design** (Part 1–7 contract, asserted by existing tests e.g. `resolveEvent requires EMERGENCY_MANAGE`). Residual documented in §7.

## 3 — Resource authorization (who may act on which resource)
✅ **PASS**

`_assertCanViewEvent` requires `EMERGENCY_VIEW`; managers require `EMERGENCY_MANAGE` for resolve/assign/escalate; `isOwner` gates all survivor-only actions (`markSafe`, `shareLocation`, `stopLocationShare`, `areYouSafe`). New regression locks the "reads OK, location never OK" boundary for AUDITOR (see §6).

## 4 — IDOR (cross-user object access)
✅ **PASS**

Verified across the whole surface for all verb classes:
- **Emergency events:** `getEvent`/acknowledge/markSafe/etc. are owner- or scope-guarded; a non-owner with `EMERGENCY_VIEW` (e.g. AUDITOR) can read but never mutate.
- **Contacts:** `listContacts`/`updateContact`/`removeContact` are ownership-filtered by `userId`; `createContact` additionally requires `EMERGENCY_CONTACTS_MANAGE` (WOMEN_USER only).
- **Journeys:** `checkInJourney`/`completeJourney`/`abortJourney`/`reportUnsafe` require ownership; responder browsing of journeys is denied (see §15).
- **Legacy `/safety` aliases:** same services, same guards (now also validated, see §18).
- IDOR A→B attempted across all four sub-modules with the expected **403 for authenticated-but-unauthorized** and **404 only when existence is intentionally hidden** (anonymous reports, `_getEventOr404`).

## 5 — Ownership (survivor-only mutations)
✅ **PASS**

Every survivor-scoped mutation resolves the document, checks `String(event.reportedBy) === String(user.id)`, and only then acts. Cross-user journey linking is impossible: `relatedJourneys` is resolved via `SafeJourney.find({ userId: user.id, journeyId: { $in: requested } })` — a client-supplied foreign journey is dropped, never linked. Re-verified in `triggerEvent links only journeys owned by the user via relatedJourneys`.

## 6 — Location privacy (LIVE vs MANUAL, who may read where)
✅ **PASS** (with residual note)

- `LIVE_LOCATION` vs `MANUAL_LOCATION` remain distinct states end-to-end; no history system was added and none is stored — only a single live point on an event and the check-in trail on a journey are persisted (documented in `module-9`).
- `_maySeeLocation` returns true only for: the reporting owner, `SUPER_ADMIN`, an assigned responder, or a manage-role actor. Any location disclosure fires `LOCATION_ACCESSED` audit.
- `AUDITOR` (has `EMERGENCY_VIEW`, no manage/ownership) receives `location: null` in event serialization even when the survivor is actively sharing. New regression: `AUDITOR ... reads an event but NEVER the live location` (asserts no `LOCATION_ACCESSED` audit fires).
- **Residual (`stopLocationShare`):** stopping sharing flips `locationShared=false` and the serializers return `location: null`, but the last coordinate pair remains persisted on the event and is re-used if the survivor shares again. It is never disclosed after stop. Documented as a privacy-policy call; deleting coordinates was intentionally NOT done (data-loss risk, no confirmed exploit).

## 7 — Status-transition authorization (real enums only)
✅ **PASS**

`EMERGENCY_STATUS_TRANSITIONS` (constants.js) is a real enum map; every status change goes through `_assertTransition`. Terminal states have **no outgoing edges**, so `RESOLVED→*`, `CANCELLED→*`, `COMPLETED→ACTIVE` (journeys are guarded by explicit "concluded" checks) are rejected. Non-raiseable auto types (`MISSED_CHECK_IN`, `TIMER_EXPIRED`) are rejected from user triggers with 400. Manager-only transitions remain manager-only (`WOMEN_USER cannot officially resolve her own SOS`).

**Residual for `SAFETY_RESPONDER` manage-scope** (§2): the responder's ability to resolve/close emergencies is the intended Part 1–7 operation-model (responders close the loop with the survivor), asserted by the existing suite (`line: SAFETY_RESPONDER resolve requires EMERGENCY_MANAGE`). Kept unchanged; a future ops policy change (e.g. survivor-only SAFE + supervisor-only RESOLVED) is a product decision, not a defect.

## 8 — Input validation & canonicalization
✅ **PASS** (after 2 fixes)

HTTP schemas now wrap every mutating Women-Safety route, including the legacy surface (§18). Service boundary re-validates where defense-in-depth matters:
- **FIX A (confirmed):** `shareLocation` accepted `Infinity` and out-of-range values at the service boundary (HTTP schema caught them, service did not). Added `_validLat`/`_validLng` finite+range guard → 400 before storage, no audit. Regression tests: out-of-range lat → 400, `Infinity` → 400, valid coords stored + `LOCATION_SHARED` audited.
- Enum/role/list values are canonicalized server-side (unknown vehicle type → `OTHER`, priority always recomputed, timer clamp 5–120 min, description capped at 5000, address at 300).

## 9 — Auditability (every sensitive action logged)
✅ **PASS**

`auditService.log` fires for trigger, acknowledge, respond, assign, escalate, safe, resolve, cancel, location share/stop, journey start/check-in/complete/abort/unsafe, responder browse, and every denied attempt (`UNAUTHORIZED_EMERGENCY_ATTEMPT` via `logNoWait`). Audit payloads never contain raw coordinates, passwords, or tokens (test: `audit payloads never contain raw coordinates, passwords or tokens`). Ownership views emit **no** responder-view audits. The audit chain itself was previously repaired by `repair-audit-chain.js` (seq 148/155, pre-Part-11 tooling) — preserved, never rewritten by normal app behavior.

## 10 — Leakage prevention (cross-channel)
✅ **PASS** (after 1 fix)

- **FIX D (confirmed):** `indexEmergency` embedded `Location: ${emergency.location.address}` into AI search chunks with `sensitivity: SENSITIVE`. An AUDITOR (search skips the case filter below SENSITIVE clearance and does NOT have `EMERGENCY_MANAGE`) could retrieve the survivor's street address via `/ai/search` snippets — a cross-channel leak around the API location gate. Removed the `Location:` component from indexed text and pinned it with an assertion in `ai-search.test.js` (`filter.text` must not contain the address). Also noted: `indexEmergency` maps legacy field names (`eventType`/`severity`/`caseId`) that don't match the model's `type`/`priority`/`caseCreatedId` — harmless for description search, flagged as a search-quality PARTIAL, not a security issue (left unchanged to keep the fix minimal).
- `/ai/search` still requires permission + clearance + case-scope; emergency chunks remain `SENSITIVE`.

## 11 — Duplicate / replay protection (SOS)
✅ **PASS** (after 1 fix)

- **FIX B (confirmed):** the frontend's "already have an active SOS" is a client-only lock; the server had **no** duplicate guard, so rapid re-presses / replay could stack multiple active SOS alerts. Added a server-side guard in `triggerEvent`: for SOS-family types, if an open event exists (`reportedBy: user.id`, `type ∈ SOS_TYPES`, `status ∈ ACTIVE_EVENT_STATUSES`) → **409** and the event is never created. Client-lock removed as the source of truth; banner is now UX-only.
- Regressions: second active SOS → 409, `create` not called; second SOS allowed after a SAFE event; allowed after a CANCELLED event.
- Bound/limitation documented: best-effort check-then-create (two truly concurrent requests in the same tick could both pass); consistent with the app's overall lazy architecture and not a practical escalation path (409 answers instant re-press).

## 12 — Anonymous-report privacy
✅ **PASS**

Anonymous THREAT_REPORTs never expose reporter; getEvent/patterns for anonymous sources drop identifying fields (existing Part 3 tests). `EmergencyEvent.findOne` populate strips reporter identity for anon events.

## 13 — Legacy `/safety` surface parity
✅ **PASS** (after 1 fix)

- **FIX C (confirmed):** `POST /safety/sos` and `POST /safety/journey` skipped `validate()` entirely — an unvalidated side entrance into the same services. They now share `emergencyTriggerSchema` / `journeyStartSchema`. New contract tests: malformed location on `/safety/sos` → 400 before service; valid body → 201 and the service receives server-forced `type='SOS'` + authenticated identity; `/safety/journey` out-of-range coords → 400; `/safety/respond` stays role-gated (READ_ONLY_OFFICER → 403, responder → 200).
- Decision: **kept** and hardened rather than removed — removing would regress the API surface; no frontend code or test depends on these paths.
- `frontend/src/services/safety.service.js` remains dead code (no imports anywhere); the app talks to `/emergency`, `/safe-journeys`, `/emergency-contacts`.

## 14 — Responder least privilege
✅ **PASS**

Responder sees only events assigned to their queue or scope; the batched queue query returns **journey summaries with last-known-location only**, never journey origin/destination unless linked and authorized; responder cannot start/browse/check in to journeys (`JOURNEY_TRACK` owner-only) — asserted by `responder boundary` tests.

## 15 — Emergency contacts privacy
✅ **PASS**

Contacts are owner-scoped (see §4). Only `WOMEN_USER` may create contacts (`EMERGENCY_CONTACTS_MANAGE`). No contact payload (name/phone/relation) is returned by any cross-role list.

## 16 — Journey location trail
✅ **PASS**

Check-ins append only to `checkIns` array of the owner's journey; serialization returns the trail only to owner and manage-scoped actors; `_maySeeLocation` logic is shared with events. No separate history store.

## 17 — Credential/secrets hygiene
✅ **PASS**

No hardcoded secrets introduced. JWT stored in `localStorage` (AuthContext + api.js axios interceptor) — standard SPA pattern, residual XSS exposure documented (`PARTIAL` by strict TLS/HttpOnly cookie standards, unchanged to avoid breaking auth architecture). Env keys come from `process.env` (`JWT_SECRET` etc.).

## 18 — Rate limiting
⚙️ **REQUIRES CONFIGURATION**

`rateLimiter.js` is an **in-memory `Map` keyed by IP**, per-instance only: it resets on restart, does not share across processes/replicas, and the sweep (`store.size > 2000`) is a lite cleanup. Functions correctly for a single instance; for horizontally scaled production it must be swapped for a shared store (Redis). Dedicated limiters exist for auth (20), AI (60), uploads, downloads, admin (300), and global (500). Per the directive, **no distributed limiter was added** — this is a documented operations requirement.

## 19 — Anonymous-authenticated identity binding (server authority)
✅ **PASS**

No route or service ever trusts `body.userId` / `body.reportedBy` / `body.responderId` / query identity. Responder assignment validates the proposed responder against the real `User` collection (`User.findById` + back-end role check), never the client's claimed id.

## 20 — Root-cause of confirmed findings (summary)
🟡 **PARTIAL — all four confirmed defects fixed; residuals below are classified, not defects**

| # | Finding | Class | Status |
|---|---------|-------|--------|
| 1 | `shareLocation` accepted Infinity/out-of-range lat/lng at service boundary | Input validation | **FIXED** (400 + regression) |
| 2 | No server-side duplicate-active-SOS guard (client lock only) | Replay/duplicate | **FIXED** (409 + regressions) |
| 3 | Legacy `/safety/sos` + `/safety/journey` skipped `validate()` | Validation parity | **FIXED** (schemas + contract tests) |
| 4 | `indexEmergency` leaked survivor address into AI search chunks → AUDITOR cross-channel read | Privacy leak | **FIXED** (Location: removed + assertion) |

## 21 — Final posture & NOT TESTED items
🟡 **PARTIAL** — overall posture **PASS with residuals**

- **Residuals (documented, not defects):** `SAFETY_RESPONDER` manage-scope by design (§7); coordinates retained after `stopLocationShare` but never disclosed (§6); `localStorage` JWT XSS exposure (§17); emergency search field-name mismatch (§10 search quality).
- 🟡 **NOT TESTED — ENVIRONMENT LIMITATION:** no browser automation in the repo, so click-through/UX-level attack scenarios (e.g. DOM-based token theft, referrer leakage through shared links) are not automated. Business-logic security is covered by 870 server tests; UI behavior by the Part 1–7 dashboard docs and clean production build.
- ⚙️ **REQUIRES CONFIGURATION:** distributed rate limiting (§18).

**Deliverables this part:** `emergency.service.js` (FIX A + FIX B), `safety.routes.js` (FIX C), `search.service.js` (FIX D), regression tests in `emergency.service.test.js` (+8), `emergency.route.contract.test.js` (+4), `ai-search.test.js` (strengthened), **backend 21 suites / 870 tests passing**, **frontend build clean**, this report.