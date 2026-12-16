# Women Safety — Part 4: Emergency Contacts

Real-world hardening of the Emergency Contacts feature (CRUD, validation, ordering/primary, ownership/IDOR, RBAC, privacy, responsive a11y UI). Continuation of `women-safety-part-1`, `women-safety-part-2`, and `women-safety-part-3-sos-emergency-lifecycle`.

## 1. Existing implementation

The Emergency Contacts system was audited (Part 4 Step 2) and classified:

| Area | Status | Notes |
| --- | --- | --- |
| Database model | IMPLEMENTED | `EmergencyContact` model, uuid `contactId`, owner `userId`, timestamps, indexes |
| API + routes | IMPLEMENTED | `/emergency-contacts` mounted at `/api/v1/emergency-contacts` |
| CRUD | IMPLEMENTED | List / create / update / remove with request validation |
| Ordering | IMPLEMENTED | Server sorts `{ isPrimary: -1, createdAt: -1 }` |
| Primary contact | IMPLEMENTED | Server-enforced single primary (demotes others atomically) |
| Relationship | IMPLEMENTED | Free text, ≤100 chars |
| Email validation | IMPLEMENTED | Optional, `isEmail()` when present |
| Phone validation | PARTIALLY → IMPLEMENTED | Length-only before; format + normalization added this part |
| Contact limit | NOT IMPLEMENTED | Deliberate decision — see section 13 |
| Authorization / ownership | IMPLEMENTED | Owner-only; IDOR covered by service tests |
| Audit events | IMPLEMENTED | `EMERGENCY_CONTACT_ADDED / UPDATED / REMOVED`, privacy-safe payloads |

## 2. Root causes

1. **No phone validation.** The create/update schema only enforced `notEmpty` + `maxLength`; any string ("abc", placeholder "+10001") was accepted and stored verbatim. Fix: service-level `_normalizePhone` (charset check `^[0-9+\s()\-.]{1,40}$`, strip `[\s()\-.]`, then `^\+?\d{7,15}$`), applied on create and update, rejecting invalid values with HTTP 400.
2. **Frontend accepted bad data silently.** The page had no client-side validation and allowed saving empty/invalid phones that only failed later on the server. Fix: mirror validation in the form (server stays authoritative).
3. **Shell & a11y gaps.** Per-contact rows used icon-only buttons without accessible names, and the delete confirm was a bare overlay (no `role="dialog"`, `aria-modal`, label, Escape handling, or focus placement).
4. **Honest empty/integration messaging.** There was no explicit empty state and no statement about notification integration, leaving room to overclaim what contacts do during an SOS.

## 3. Contact model

`backend/src/models/EmergencyContact.js`:

- `contactId` — UUID (unique index)
- `userId` — owner reference (never taken from the request body)
- `name` — required, ≤200
- `phone` — required, ≤30 (server-normalized)
- `relationship` — ≤100 (frontend suggests Parent / Sibling / Partner / Friend / Guardian / Other via `<datalist>`, free text allowed)
- `email` — optional, ≤254, lowercased
- `isPrimary` — boolean, default `false`
- `isVerified` — boolean, default `false`
- `consentToShareInEmergency` — boolean, default `false`
- `lastNotifiedAt` — date; not referenced by any flow (see section 9)
- Indexes: `contactId` unique, `userId`, `userId + isPrimary`

No schema changes were required this part.

## 4. CRUD flow

Routes (`/api/v1/emergency-contacts`) → controller → service → model:

- `GET /` — `listContacts(user)` — owner-scoped, sorted server-side, returns the caller's own rows.
- `POST /` — `createContact(data, user, req)` — binds `userId = user.id`, validates name/phone (normalized), preserves single primary, audits.
- `PUT /:contactId` — `updateContact(contactId, data, user, req)` — ownership check (403 on mismatch), updates allowed fields only, phone re-validated when present, single primary maintained via `updateMany({ userId, isPrimary: true, _id: { $ne: contact._id } })`, audits.
- `DELETE /:contactId` — `removeContact(contactId, user, req)` — ownership check, hard delete (intentional), audits.

Frontend flows: list → add/edit inline form (double-submit guarded, disabled while saving, no page reload — `load()` refetches), remove via accessible confirmation, "Set primary" per row (server demotes others). Success/error toast feedback on all mutations.

## 5. Ownership & security

- `userId` is always derived from the authenticated identity (`user.id`); spoofed `userId` values in the body are ignored/never copied.
- Update/remove run an explicit ownership check and return 403 for foreign rows — covered by service tests and passed through by route contract tests.
- The idempotent create `updateMany` clear uses the authenticated user id, so a primary demotion can never touch another user's rows.
- The app-wide rate limiter (`app.js`, skipping `/health`) bounds abusive create/update traffic.

## 6. RBAC

- Permission `safety.emergency_contacts` (`PERMISSIONS.EMERGENCY_CONTACTS_MANAGE`) is granted **only** to `WOMEN_USER`.
- Service `createContact` enforces it (`Insufficient permissions to manage emergency contacts.` → 403); the frontend route `/safety/contacts` is gated with `permissions={['safety.emergency_contacts']}`.
- Responder/legal roles are never auto-exposed to contact data: `listContacts` returns each caller's own (empty) set, so a non-owner sees nothing.

## 7. Privacy handling

- Audit payloads for all three contact events contain only `{ contactId, name }` — never phone numbers or emails (verified by test).
- No PII is written to logs by the service; frontend error messages come from `describeApiError` (no raw data).
- The UI states what it does and does not share; the banner on the page is explicit that notification is not implemented.

## 8. Primary / priority behavior

- Source of truth is the server: ordering is `{ isPrimary: -1, createdAt: -1 }`; creation time breaks ties rather than trusting the client-visible array order.
- Setting a primary demotes all other primaries for that owner in the same request (create and update paths).
- The UI renders server-returned order with visible numbering and a "Primary" badge; "Set primary" triggers the correct server update.

## 9. SOS integration status

**Contact notification integration is not currently implemented.**

- `safety.service.js` methods (`sendSOS`, `trackJourney`, `getStatus`, `respondToAlert`) remain stubs throwing `Not implemented`.
- The live SOS path is `EmergencyEvent` via `emergencyService.triggerEvent`; it does not reference `EmergencyContact`.
- The `SafetyReport` model's `emergencyContacts` subarray and `EmergencyContact.lastNotifiedAt` are unused by real flows.
- The page shows an honest banner: contacts are stored for authorized safety workflows; no SMS/call/email is sent during an SOS. The app never claims contacts were notified.

## 10. Files changed

- `backend/src/services/emergency.service.js` — `_normalizePhone` helper; wired into `createContact` and `updateContact` (400 on invalid).
- `backend/smoke.security-women.js` — contact phone fixtures updated from `+10001`/`+10002` to real 7–15 digit numbers (`+911111111185`, `+911111111186`) so the new validation passes.
- `frontend/src/pages/safety/EmergencyContactsPage.jsx` — rewrite: field-level validation, accessible dialogs, aria-labelled icon buttons, double-submit guard, ordering numbers, empty state with CTA, integration banner, `<datalist>` relationships, `inputMode="tel"`, htmlFor/id labels.
- `backend/__tests__/emergency.service.test.js` — `Part 4: Emergency contacts` describe (9 tests).
- `backend/__tests__/emergency.route.contract.test.js` — `Part 4: Emergency contacts HTTP contract` describe (4 tests).
- `docs/women-safety-part-4-emergency-contacts.md` — this document.

## 11. Tests

`Part 4: Emergency contacts (CRUD, ownership, primary, privacy)` — 9 service tests:

- create uses server identity, ignores spoofed `userId`, normalizes phone, demotes existing primaries, audits with `{ contactId, name }`
- invalid phone charset on create → 400, nothing persisted
- unrealistically short placeholder phone → 400
- role without permission on create → 403
- `listContacts` pinned to authenticated user; never `{}`
- update normalizes a new phone, cannot change owner, audits; invalid phone on update → 400 before save
- setting a second primary demotes the first server-side (`_id: { $ne }` clear)
- ownership cannot be transferred via update payload
- audit payloads never contain phone numbers or emails

`Part 4: Emergency contacts HTTP contract` — 4 route tests:

- WOMEN_USER create → 201 (route passes full body; service binds identity)
- role without permission → 403 passed through
- invalid email on create → 400 before service runs (`createContact` not called)
- update of another user's contact → 403 passed through

## 12. Build result

- Backend: `npm test` → **21 suites, 825 tests, all passing** (812 at end of Part 3; +13 in Part 4).
- Frontend: `CI=true npm run build` clean; `CI=true npm test -- --watchAll=false` → **16 tests passing**.
- Lint: `npx eslint src/pages/safety/EmergencyContactsPage.jsx` clean.
- Browser click-through testing was unavailable in this environment (no browser automation); the UI was verified via build, unit tests, and static a11y review.

## 13. Known limitations

- No automatic notification of contacts during an SOS (intentionally not implemented — see section 9).
- No per-user contact limit: a deliberate decision not to impose an arbitrary cap; abuse is bounded by the global rate limiter rather than a restrictive number.
- `phone` accepts local formats without a country code (the normalizer preserves what is provided and never fabricates a `+`/country code).
- Shared `Modal.jsx` lacks full dialog semantics; delete uses the dedicated isolated overlay in this page rather than the shared component.
- `lastNotifiedAt` and `isVerified` are stored but not driven by a real verification/notification provider.

## 14. Items deferred to Part 5

- Safe Journeys (start/end journey, GPS/live-location sharing) — excluded by scope.
- SOS-to-contact notification provider (SMS/call/email) and the `lastNotifiedAt`/`isVerified` lifecycle.
- Reusing a hardened shared modal component and extending dialog semantics app-wide.
- Dashboard redesign and any new roles.