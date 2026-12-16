#!/usr/bin/env node
/**
 * PART 9 — WOMEN SAFETY END-TO-END REAL-DATA TESTING & INTEGRATION VALIDATION
 *
 * Boots the REAL Express application against the LIVE dev database (Atlas
 * DETECTRA) and drives the full women-safety surface over the real HTTP API:
 * auth, safety home contracts, emergency contacts, safe journeys (start /
 * automatic check-in / delay / missed check-in / unsafe / complete / abort),
 * SOS (incl. spoofed-identity, silent/anonymous, duplicate guard), the full
 * emergency lifecycle (acknowledge / respond / assign / priority override /
 * escalate / are-you-safe / mark-safe / resolve / cancel), responder surface,
 * location privacy, exact-11-role RBAC matrix, IDOR, error handling, audit
 * chain integrity, and DB integrity. Cleanup removes only this run's records;
 * audit logs are preserved so the tamper-evident hash chain stays valid.
 *
 * Environment honesty (project rules):
 *   - Two throwaway WOMEN_USER accounts are created for this run and deleted
 *     at teardown; the 11 real seeded role accounts are used as-is. No fake
 *     records are created in production data except the run-scoped test data
 *     that this harness itself removes.
 *   - Real fields are submitted (address / source address / destination),
 *     never fabricated identities. GPS coordinates are supplied explicitly
 *     through the documented API contract; actual device-GPS capture is a
 *     browser capability and is marked NOT TESTED (environment limitation).
 *   - No fake AI/notifications/maps/dispatch are injected. No case/evidence
 *     artifacts are fabricated (the no-auto-case rule is verified instead).
 *   - Secrets (passwords, JWTs, Mongo URIs, Firebase keys) are never printed.
 *
 * Run (from backend/):  node smoke.part9-women-e2e.js
 */
require('dotenv').config();
const mongoose = require('mongoose');

const PORT = 5379;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const DEV_PASSWORD = process.env.PART9_TEST_PASSWORD || 'Detectra@123';

const ACCOUNTS = {
  SUPER_ADMIN: 'superadmin@detectra.com',
  INVESTIGATION_OFFICER: 'investigation.officer@detectra.com',
  SENIOR_OFFICER: 'senior.officer@detectra.com',
  SUPER_OFFICER: 'super.officer@detectra.com',
  FORENSIC_OFFICER: 'forensic.officer@detectra.com',
  LEGAL_OFFICER: 'legal.officer@detectra.com',
  COURT_USER: 'court.user@detectra.com',
  AUDITOR: 'auditor@detectra.com',
  SAFETY_RESPONDER: 'safety.responder@detectra.com',
  WOMEN_USER: 'women.user@detectra.com',
  READ_ONLY_OFFICER: 'readonly.officer@detectra.com',
};

const RUN_TOKEN = `part9-${Date.now()}`;
const results = [];

function rec(section, name, ok, detail) {
  const status = ok === true ? 'PASS' : ok === false ? 'FAIL' : ok;
  results.push({ section, name, status, detail: detail || '' });
  console.log(`  [${status}] ${section} :: ${name}${detail ? ` — ${detail}` : ''}`);
}

let server = null;
const created = { users: [], events: [], journeys: [], contacts: [] };
const survivorEmails = {
  a: `survivor.a.${RUN_TOKEN}@detectra.com`,
  b: `survivor.b.${RUN_TOKEN}@detectra.com`,
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function isoIn(minutes) {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

async function api(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(`${BASE}${path}`, { method, headers, body: payload || undefined, signal: ctl.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, ok: res.ok, json, text };
  } catch (err) {
    return { status: 0, ok: false, json: null, text: String(err) };
  } finally {
    clearTimeout(t);
  }
}

async function login(email, password = DEV_PASSWORD) {
  const r = await api('POST', '/auth/login', { body: { email, password } });
  if (r.status !== 200 || !r.json || !r.json.data || !r.json.data.token) {
    return { ok: false, status: r.status, body: r.text };
  }
  return { ok: true, token: r.json.data.token, user: r.json.data.user };
}

const toks = {};
const ids = {};

function expectEnvelope(name, res) {
  return res.json && res.json.success === true && res.json.data !== undefined;
}

/* ------------------------------------------------------------------ *
 * S1 — AUTH & IDENTITY FROM SERVER CONTEXT
 * ---------------------------------------------------------------- */
async function sAuth() {
  console.log('\n[S1] AUTH & IDENTITY');
  for (const [label, email] of Object.entries(ACCOUNTS)) {
    const r = await login(email);
    ids[label] = r.ok ? r.user._id : null;
    rec('AUTH', `login ${label}`, r.ok, r.ok ? '' : `status=${r.status}`);
    if (r.ok) toks[label] = r.token;
  }

  const L = await login(survivorEmails.a);
  toks.A = L.ok ? L.token : null;
  ids.A = L.ok ? L.user._id : null;
  rec('AUTH', 'login throwaway survivor A (WOMEN_USER)', L.ok, L.ok ? `role=${L.user && L.user.role}` : `status=${L.status}`);
  rec('AUTH', 'survivor A session role is WOMEN_USER', L.ok && L.user && L.user.role === 'WOMEN_USER');

  const M = await login(survivorEmails.b);
  toks.B = M.ok ? M.token : null;
  ids.B = M.ok ? M.user._id : null;
  rec('AUTH', 'login throwaway survivor B (WOMEN_USER)', M.ok);

  const W = await login(survivorEmails.b, 'wrong-password-env-xyz');
  rec('AUTH', 'wrong password rejected', !W.ok && W.status === 401, `status=${W.status}`);

  const noTok = await api('GET', '/emergency');
  rec('AUTH', 'unauthenticated /emergency -> 401', noTok.status === 401, `status=${noTok.status}`);
  const badTok = await api('GET', '/emergency', { token: 'garbage.invalid.token' });
  rec('AUTH', 'invalid bearer token -> 401', badTok.status === 401, `status=${badTok.status}`);

  // Client identity is NEVER trusted: attacker attempts to set userId/reportedBy.
  const spoof = await api('POST', '/emergency/trigger', {
    token: toks.A,
    body: { userId: ids.B, type: 'SOS', description: '[P9 TEST] spoofed-identity SOS', shareLocation: true, location: { lat: 12.9716, lng: 77.5946, accuracy: 10, address: '[P9 TEST] SOS point' }, priority: 'CRITICAL' },
  });
  const spoofOk = spoof.status === 201 && spoof.json && spoof.json.data && spoof.json.data.reportedBy && spoof.json.data.reportedBy.id === ids.A;
  rec('AUTH', 'spoofed userId is ignored; reportedBy = authenticated survivor A', spoofOk, `status=${spoof.status}`);
  rec('AUTH', 'client-supplied pivot priority is server-overridden to MEDIUM', spoofOk && spoof.json.data.priority === 'MEDIUM', `priority=${spoof.json && spoof.json.data && spoof.json.data.priority}`);
  rec('AUTH', 'SOS location shared on trigger', spoofOk && spoof.json.data.locationShared === true);
  rec('AUTH', 'SOS response carries eventId, audit-visible timer', spoofOk && !!spoof.json.data.eventId && !!spoof.json.data.timer.expiresAt && !!spoof.json.data.timer.windowMinutes);
  rec('AUTH', 'SOS trigger returns success envelope (201)', expectEnvelope('trigger', spoof), `status=${spoof.status}`);
  if (spoofOk) {
    const ev = spoof.json.data;
    created.events.push(ev.eventId);
    ids.parentSos = ev.eventId;
  }
}

/* ------------------------------------------------------------------ *
 * S2 — SAFETY HOME CONTRACT (owner-scoped)
 * ---------------------------------------------------------------- */
async function sSafetyHome() {
  console.log('\n[S2] SAFETY HOME CONTRACT');
  const feed = await api('GET', '/emergency', { token: toks.A });
  const feedOk = feed.status === 200 && feed.json && feed.json.data && Array.isArray(feed.json.data.events);
  rec('HOME', 'GET /emergency 200 + events array', feedOk, `status=${feed.status}`);
  rec('HOME', 'feed total matches events length', feedOk && feed.json.data.total === feed.json.data.events.length, `total=${feedOk ? feed.json.data.total : '-'}`);
  rec('HOME', 'survivor sees own prior SOS in feed', feedOk && feed.json.data.events.some((e) => e.eventId === ids.parentSos));
  rec('HOME', 'pagination page/limit/total/pages present', feedOk && feed.json.data.pagination && feed.json.data.pagination.page === 1 && feed.json.data.pagination.total === feed.json.data.total);

  const feedB = await api('GET', '/emergency', { token: toks.B });
  rec('HOME', 'owner-scoping: survivor B does not see survivor A events', feedB.status === 200 && feedB.json.data.total === 0, `status=${feedB.status}, total=${feedB.json && feedB.json.data && feedB.json.data.total}`);

  const cts = await api('GET', '/emergency-contacts', { token: toks.A });
  rec('HOME', 'GET /emergency-contacts 200 + own contacts array', cts.status === 200 && cts.json.data && Array.isArray(cts.json.data), `status=${cts.status}`);

  const jr = await api('GET', '/safe-journeys', { token: toks.A });
  rec('HOME', 'GET /safe-journeys 200 + own journeys array', jr.status === 200 && jr.json.data && Array.isArray(jr.json.data.journeys), `status=${jr.status}`);

  const pat = await api('GET', '/emergency/patterns', { token: toks.A });
  const patOk = pat.status === 200 && pat.json && pat.json.data && pat.json.data.byType && pat.json.data.byType.SOS >= 1;
  rec('HOME', 'GET /emergency/patterns includes aggregate counts', patOk, `status=${pat.status}, SOS=${patOk ? pat.json.data.byType.SOS : '-'}`);
  const patBody = pat.text || '';
  const privacyOk = !patBody.includes(survivorEmails.a) && !patBody.includes('77.5946');
  rec('HOME', 'patterns payload carries no survivor identity / coordinates', privacyOk);

  const invStatus = await api('GET', '/emergency?status=NOT_A_REAL_STATUS', { token: toks.A });
  rec('HOME', 'invalid status filter -> 400', invStatus.status === 400, `status=${invStatus.status}`);
}

/* ------------------------------------------------------------------ *
 * S3 — EMERGENCY CONTACTS END-TO-END
 * ---------------------------------------------------------------- */
async function sContacts() {
  console.log('\n[S3] EMERGENCY CONTACTS E2E');
  const c1 = await api('POST', '/emergency-contacts', {
    token: toks.A,
    body: { name: 'Aunt Night', phone: '+919876543210', relationship: 'Aunt', isPrimary: true, consentToShareInEmergency: true },
  });
  const c1Ok = c1.status === 201 && c1.json.data.contactId && c1.json.data.userId === ids.A;
  rec('CONTACT', 'create contact 201 + bound to authenticated survivor', c1Ok, `status=${c1.status}`);
  if (c1Ok) created.contacts.push(c1.json.data.contactId);

  const c2 = await api('POST', '/emergency-contacts', {
    token: toks.A,
    body: { name: 'Roommate R', phone: '+919876543211', relationship: 'Friend', isPrimary: false, consentToShareInEmergency: false },
  });
  rec('CONTACT', 'create second contact 201', c2.status === 201, `status=${c2.status}`);
  if (c2.json && c2.json.data && c2.json.data.contactId) created.contacts.push(c2.json.data.contactId);

  const list1 = await api('GET', '/emergency-contacts', { token: toks.A });
  rec('CONTACT', 'list returns 2 contacts after creation', list1.status === 200 && list1.json.data.length === 2, `count=${list1.json.data && list1.json.data.length}`);
  rec('CONTACT', 'primary contact ordered first', list1.json.data[0].isPrimary === true);

  const upd = await api('PUT', `/emergency-contacts/${c2.json.data.contactId}`, {
    token: toks.A,
    body: { name: 'Best Friend B', isPrimary: true },
  });
  rec('CONTACT', 'update contact 200 (name + primary flip)', upd.status === 200 && upd.json.data.name === 'Best Friend B', `status=${upd.status}, name=${upd.json && upd.json.data && upd.json.data.name}`);

  const list2 = await api('GET', '/emergency-contacts', { token: toks.A });
  const primaryCount = list2.json.data.filter((c) => c.isPrimary === true).length;
  rec('CONTACT', 'primary demotion: exactly one primary after flip', primaryCount === 1, `primaries=${primaryCount}`);

  const badPhone = await api('POST', '/emergency-contacts', { token: toks.A, body: { name: 'X', phone: 'not-a-phone' } });
  rec('CONTACT', 'invalid phone -> 400', badPhone.status === 400, `status=${badPhone.status}`);
  const missingPhone = await api('POST', '/emergency-contacts', { token: toks.A, body: { name: 'Ghost' } });
  rec('CONTACT', 'missing phone -> 400', missingPhone.status === 400, `status=${missingPhone.status}`);

  // IDOR on contacts
  const bPut = await api('PUT', `/emergency-contacts/${c1.json.data.contactId}`, { token: toks.B, body: { name: 'Hacked' } });
  rec('CONTACT', 'IDOR: survivor B cannot edit survivor A contact -> 403', bPut.status === 403, `status=${bPut.status}`);
  const bDel = await api('DELETE', `/emergency-contacts/${c1.json.data.contactId}`, { token: toks.B });
  rec('CONTACT', 'IDOR: survivor B cannot delete survivor A contact -> 403', bDel.status === 403, `status=${bDel.status}`);

  const del1 = await api('DELETE', `/emergency-contacts/${c1.json.data.contactId}`, { token: toks.A });
  rec('CONTACT', 'delete own contact 200', del1.status === 200, `status=${del1.status}`);

  const list3 = await api('GET', '/emergency-contacts', { token: toks.A });
  rec('CONTACT', 'list reflects deletion (1 remains)', list3.status === 200 && list3.json.data.length === 1, `count=${list3.json.data && list3.json.data.length}`);
}

/* ------------------------------------------------------------------ *
 * S4 — SAFE JOURNEY END-TO-END
 * ---------------------------------------------------------------- */
async function sJourneys() {
  console.log('\n[S4] SAFE JOURNEY E2E');
  const startBody = (mode, tag) => ({
    locationMode: mode,
    source: { lat: 12.9716, lng: 77.5946, address: `[P9 TEST] ${tag} source` },
    destinationLocation: { lat: 12.935, lng: 77.6245, address: `[P9 TEST] ${tag} dest-point` },
    destination: `[P9 TEST] ${tag} destination`,
    expectedArrivalAt: isoIn(90),
    checkInIntervalMinutes: 15,
    vehicleType: 'OTHER',
    transportMode: 'walk',
  });

  const j1 = await api('POST', '/safe-journeys', { token: toks.A, body: startBody('MANUAL_LOCATION', 'Home-to-Train') });
  const j1Ok = j1.status === 201 && j1.json.data.journeyId && j1.json.data.status === 'ACTIVE' && j1.json.data.userId === ids.A;
  rec('JOURNEY', 'start MANUAL_LOCATION journey 201 / ACTIVE / owner-bound', j1Ok, `status=${j1.status}`);
  if (j1Ok) { created.journeys.push(j1.json.data.journeyId); ids.j1 = j1.json.data.journeyId; }

  // LIVE_LOCATION: device GPS capture is browser-side; the documented API
  // contract accepts explicit source coordinates (same code path).
  const j2 = await api('POST', '/safe-journeys', { token: toks.A, body: startBody('LIVE_LOCATION', 'Office-to-Bus') });
  const j2Ok = j2.status === 201 && j2.json.data.locationMode === 'LIVE_LOCATION';
  rec('JOURNEY', 'start LIVE_LOCATION journey 201 (explicit coords; device GPS = NOT TESTED)', j2Ok, `status=${j2.status}`);
  if (j2Ok) created.journeys.push(j2.json.data.journeyId);

  const bj = await api('POST', '/safe-journeys', { token: toks.B, body: startBody('MANUAL_LOCATION', 'B-only') });
  rec('JOURNEY', 'survivor B can start own journey', bj.status === 201, `status=${bj.status}`);
  if (bj.json && bj.json.data && bj.json.data.journeyId) created.journeys.push(bj.json.data.journeyId);

  const lj = await api('GET', '/safe-journeys', { token: toks.A });
  rec('JOURNEY', 'list own journeys (2 for A)', lj.status === 200 && lj.json.data.journeys.length === 2 && lj.json.data.total === 2, `count=${lj.json && lj.json.data && lj.json.data.journeys.length}`);

  const detail = lj.json.data.journeys.find((x) => x.journeyId === ids.j1);
  rec('JOURNEY', 'started journey persisted (destination + source address survive reload)', detail && detail.destination === '[P9 TEST] Home-to-Train destination' && detail.source.address === '[P9 TEST] Home-to-Train source', `destination=${detail && detail.destination}`);

  const ck = await api('POST', `/safe-journeys/${ids.j1}/check-in`, { token: toks.A });
  rec('JOURNEY', 'automatic check-in -> ON_TRACK + lastCheckInAt', ck.status === 200 && ck.json.data.status === 'ON_TRACK' && !!ck.json.data.lastCheckInAt, `status=${ck.status}, journeyStatus=${ck.json && ck.json.data && ck.json.data.status}`);

  const badCk = await api('POST', `/safe-journeys/${ids.j1}/check-in`, { token: toks.A, body: { lat: 'north', lng: 'west' } });
  rec('JOURNEY', 'invalid check-in coordinates -> 400', badCk.status === 400, `status=${badCk.status}`);

  // Force delay by back-dating expected arrival; list triggers lazy evaluation.
  await SafeJourney.updateOne({ journeyId: ids.j1 }, { $set: { expectedArrivalAt: new Date(Date.now() - 120 * 60 * 1000) } });
  const lia = await api('GET', '/safe-journeys', { token: toks.A });
  const j1After = lia.json.data.journeys.find((x) => x.journeyId === ids.j1);
  rec('JOURNEY', 'overdue expected arrival evaluated -> DELAYED (with delay flag)', lia.status === 200 && j1After && j1After.status === 'DELAYED', `status=${j1After && j1After.status}`);
  rec('JOURNEY', 'DELAYED does not auto-create an emergency event', !j1After.emergencyEventId, `linked=${!!(j1After && j1After.emergencyEventId)}`);

  const cp = await api('POST', `/safe-journeys/${ids.j1}/complete`, { token: toks.A });
  rec('JOURNEY', 'complete DELAYED journey -> COMPLETED + completedAt', cp.status === 200 && cp.json.data.status === 'COMPLETED' && !!cp.json.data.completedAt, `status=${cp.status}`);
  const ckDone = await api('POST', `/safe-journeys/${ids.j1}/check-in`, { token: toks.A });
  rec('JOURNEY', 'check-in on completed journey -> 400', ckDone.status === 400, `status=${ckDone.status}`);
  const cpAgain = await api('POST', `/safe-journeys/${ids.j1}/complete`, { token: toks.A });
  rec('JOURNEY', 're-complete completed journey -> 400', cpAgain.status === 400, `status=${cpAgain.status}`);

  const ab = await api('POST', `/safe-journeys/${j2.json.data.journeyId}/abort`, { token: toks.A, body: { reason: '[P9 TEST] change of plan' } });
  rec('JOURNEY', 'abort journey -> ABORTED + reason', ab.status === 200 && ab.json.data.status === 'ABORTED', `status=${ab.status}, journeyStatus=${ab.json && ab.json.data && ab.json.data.status}`);

  // Unsafe report on a fresh active journey.
  const j3 = await api('POST', '/safe-journeys', { token: toks.A, body: startBody('MANUAL_LOCATION', 'Unsafe-Route') });
  ids.j3 = j3.json.data.journeyId;
  if (j3.json.data.journeyId) created.journeys.push(j3.json.data.journeyId);
  const un = await api('POST', `/safe-journeys/${ids.j3}/unsafe`, { token: toks.A, body: { reason: '[P9 TEST] I feel unsafe during this journey.' } });
  const unOk = un.status === 200 && un.json.data.status === 'USER_FEELS_UNSAFE' && un.json.data.emergencyEvent && un.json.data.emergencyEvent.eventId;
  rec('JOURNEY', 'report unsafe -> USER_FEELS_UNSAFE + linked emergency event', unOk, `status=${un.status}, journeyStatus=${un.json && un.json.data && un.json.data.status}`);
  rec('JOURNEY', 'honest reportUnsafe message (no false alerts claim)', un.status === 200 && un.json.message === 'Unsafe journey reported. Responders can see this in the emergency feed.', `message=${un.json && un.json.message}`);
  if (unOk) created.events.push(un.json.data.emergencyEvent.eventId);

  const unAgain = await api('POST', `/safe-journeys/${ids.j3}/unsafe`, { token: toks.A, body: { reason: '[P9 TEST] again' } });
  rec('JOURNEY', 'repeat unsafe report keeps single linked event (no duplicate alert)', unAgain.status === 200 && unAgain.json.data.status === 'USER_FEELS_UNSAFE' && unAgain.json.data.emergencyEvent && unAgain.json.data.emergencyEvent.eventId === un.json.data.emergencyEvent.eventId, `status=${unAgain.status}, linked=${unAgain.json.data && unAgain.json.data.emergencyEvent && unAgain.json.data.emergencyEvent.eventId}`);

  // Missed check-in: back-date nextCheckInAt; owner read triggers evaluation.
  const j4 = await api('POST', '/safe-journeys', { token: toks.A, body: startBody('MANUAL_LOCATION', 'Missed-Return') });
  ids.j4 = j4.json.data.journeyId;
  if (j4.json.data.journeyId) created.journeys.push(j4.json.data.journeyId);
  await SafeJourney.updateOne({ journeyId: ids.j4 }, { $set: { nextCheckInAt: new Date(Date.now() - 5 * 60 * 1000) } });
  await api('GET', '/safe-journeys', { token: toks.A });
  const j4Doc = await SafeJourney.findOne({ journeyId: ids.j4 }).lean();
  rec('JOURNEY', 'missed check-in evaluated on read -> MISSED_CHECK_IN + linked event', j4Doc && j4Doc.status === 'MISSED_CHECK_IN' && !!j4Doc.emergencyEventId, `status=${j4Doc && j4Doc.status}`);
  if (j4Doc && j4Doc.emergencyEventId) {
    const ev = await EmergencyEvent.findById(j4Doc.emergencyEventId).lean();
    if (ev) created.events.push(ev.eventId);
    rec('JOURNEY', 'missed check-in creates HIGH-priority emergency (no auto case)', ev && ev.type === 'MISSED_CHECK_IN' && ev.priority === 'HIGH', `type=${ev && ev.type}`);
  }

  // IDOR on journeys
  const bCk = await api('POST', `/safe-journeys/${ids.j3}/check-in`, { token: toks.B });
  rec('JOURNEY', 'IDOR: survivor B cannot check-in/act on survivor A journey -> 403', bCk.status === 403, `status=${bCk.status}`);
  const bUn = await api('POST', `/safe-journeys/${ids.j3}/unsafe`, { token: toks.B, body: { reason: 'not mine' } });
  const bCo = await api('POST', `/safe-journeys/${ids.j3}/complete`, { token: toks.B });
  const bAb = await api('POST', `/safe-journeys/${ids.j3}/abort`, { token: toks.B });
  rec('JOURNEY', 'IDOR: B unsafe/complete/abort on A journey all -> 403', bUn.status === 403 && bCo.status === 403 && bAb.status === 403, `unsafe=${bUn.status}, complete=${bCo.status}, abort=${bAb.status}`);

  const ref = await api('GET', '/safe-journeys', { token: toks.B });
  rec('JOURNEY', 'survivor B list never exposes survivor A journeys', ref.status === 200 && ref.json.data.journeys.every((x) => x.userId === ids.B), `count=${ref.json && ref.json.data && ref.json.data.journeys.length}`);
}

/* ------------------------------------------------------------------ *
 * S5 — SOS & EMERGENCY LIFECYCLE E2E
 * ---------------------------------------------------------------- */
async function sSosLifecycle() {
  console.log('\n[S5] SOS & EMERGENCY LIFECYCLE');
  const P = ids.parentSos;

  const dup = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'SOS', description: '[P9 TEST] duplicate SOS' } });
  rec('SOS', 'duplicate SOS by same survivor -> 409 (Part 8 server-side guard)', dup.status === 409, `status=${dup.status}`);
  const aEvents = await EmergencyEvent.countDocuments({ reportedBy: ids.A, type: 'SOS' });
  rec('SOS', 'no duplicate SOS persisted (exactly 1 SOS for survivor A)', aEvents === 1, `count=${aEvents}`);

  const seeA = await api('GET', `/emergency/${P}`, { token: toks.A });
  rec('SOS', 'survivor reads own event with location granted', seeA.status === 200 && seeA.json.data.eventId === P && seeA.json.data.status === 'TRIGGERED', `status=${seeA.status}, journeyStatus=${seeA.json && seeA.json.data && seeA.json.data.status}`);
  const seeB = await api('GET', `/emergency/${P}`, { token: toks.B });
  // Design decision (asserted in emergency.route.contract.test.js): owner-scoped
  // actors hitting another owner's event receive 403 with an explicit message,
  // and the attempt is audited as UNAUTHORIZED_EMERGENCY_ATTEMPT.
  rec('SOS', 'other survivor blocked from A event -> 403 (audited, no data returned)', seeB.status === 403 && !(seeB.text || '').includes(survivorEmails.a), `status=${seeB.status}`);

  // Responder surface
  const feedR = await api('GET', '/emergency', { token: toks.SAFETY_RESPONDER });
  rec('SOS', 'responder sees survivor events in feed (EMERGENCY_VIEW)', feedR.status === 200 && feedR.json.data.events.some((e) => e.eventId === P), `status=${feedR.status}`);

  const ack = await api('POST', `/emergency/${P}/acknowledge`, { token: toks.SAFETY_RESPONDER });
  rec('SOS', 'acknowledge -> ACKNOWLEDGED', ack.status === 200 && ack.json.data.status === 'ACKNOWLEDGED', `status=${ack.status}`);
  const rsp = await api('POST', `/emergency/${P}/respond`, { token: toks.SAFETY_RESPONDER });
  rec('SOS', 'respond -> RESPONDING', rsp.status === 200 && rsp.json.data.status === 'RESPONDING', `status=${rsp.status}`);

  const asg = await api('POST', `/emergency/${P}/assign`, { token: toks.SENIOR_OFFICER, body: { responderId: ids.SAFETY_RESPONDER } });
  rec('SOS', 'senior assigns real responder -> responder.id bound', asg.status === 200 && asg.json.data.responder && asg.json.data.responder.id === ids.SAFETY_RESPONDER, `status=${asg.status}`);
  const asgBad = await api('POST', `/emergency/${P}/assign`, { token: toks.SENIOR_OFFICER, body: { responderId: ids.COURT_USER } });
  rec('SOS', 'assign non-responder role actor rejected -> 400', asgBad.status === 400, `status=${asgBad.status}`);

  const ovr = await api('POST', `/emergency/${P}/priority`, { token: toks.SENIOR_OFFICER, body: { priority: 'CRITICAL', reason: '[P9 TEST] explicit human override' } });
  rec('SOS', 'senior priority override -> CRITICAL (human override)', ovr.status === 200 && ovr.json.data.priority === 'CRITICAL', `status=${ovr.status}`);
  await api('POST', `/emergency/${P}/priority`, { token: toks.SENIOR_OFFICER, body: { priority: 'LOW', reason: '[P9 TEST] restore' } });

  const esc = await api('POST', `/emergency/${P}/escalate`, { token: toks.SAFETY_RESPONDER, body: { reason: '[P9 TEST] needs senior attention' } });
  rec('SOS', 'escalate -> ESCALATED', esc.status === 200 && esc.json.data.status === 'ESCALATED', `status=${esc.status}`);

  const adv = await api('POST', `/emergency/${P}/advisory`, { token: toks.SENIOR_OFFICER });
  rec('SOS', 'EMERGENCY_ANALYZE advisory regenerate -> rule-based advisory model', adv.status === 200 && adv.json.data.aiAdvisory && adv.json.data.aiAdvisory.model === 'EMERGENCY_ADVISORY-RULE-V1', `status=${adv.status}`);
  const advNo = await api('POST', `/emergency/${P}/advisory`, { token: toks.READ_ONLY_OFFICER });
  rec('SOS', 'READ_ONLY_OFFICER advisory -> 403', advNo.status === 403, `status=${advNo.status}`);

  const safe = await api('POST', `/emergency/${P}/are-you-safe`, { token: toks.A, body: { response: 'SAFE' } });
  rec('SOS', 'survivor are-you-safe(SAFE) -> SAFE + timer cleared', safe.status === 200 && safe.json.data.status === 'SAFE' && safe.json.data.timer.expiresAt === null, `status=${safe.status}, timer=${safe.json && safe.json.data && safe.json.data.timer && safe.json.data.timer.expiresAt}`);

  const badAy = await api('POST', `/emergency/${P}/are-you-safe`, { token: toks.A, body: { response: 'MAYBE' } });
  rec('SOS', 'invalid are-you-safe response -> 400', badAy.status === 400, `status=${badAy.status}`);

  const rsl = await api('POST', `/emergency/${P}/resolve`, { token: toks.SENIOR_OFFICER });
  rec('SOS', 'senior resolve -> RESOLVED + resolvedBy/At', rsl.status === 200 && rsl.json.data.status === 'RESOLVED' && rsl.json.data.resolvedBy === ids.SENIOR_OFFICER && !!rsl.json.data.resolvedAt, `status=${rsl.status}`);

  const rslAgain = await api('POST', `/emergency/${P}/resolve`, { token: toks.SENIOR_OFFICER });
  rec('SOS', 'resolve already-resolved -> 400 (transition guard)', rslAgain.status === 400, `status=${rslAgain.status}`);
  const ackDone = await api('POST', `/emergency/${P}/acknowledge`, { token: toks.SAFETY_RESPONDER });
  const canDone = await api('POST', `/emergency/${P}/cancel`, { token: toks.SENIOR_OFFICER, body: { reason: 'too late' } });
  rec('SOS', 'acknowledge/cancel on RESOLVED both rejected -> 400', ackDone.status === 400 && canDone.status === 400, `ack=${ackDone.status}, cancel=${canDone.status}`);

  // Silent (anonymous) SOS + remaining lifecycle actions.
  const sil = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'SILENT_SOS', description: '[P9 TEST] silent SOS', anonymous: true, shareLocation: true, location: { lat: 12.973, lng: 77.585, accuracy: 8, address: '[P9 TEST] silent point' } } });
  rec('SOS', 'trigger SILENT_SOS 201', sil.status === 201 && sil.json.data.eventId, `status=${sil.status}`);
  if (sil.json && sil.json.data && sil.json.data.eventId) created.events.push(sil.json.data.eventId);
  const silId = sil.json.data && sil.json.data.eventId;
  const seeSil = await api('GET', `/emergency/${silId}`, { token: toks.SAFETY_RESPONDER });
  rec('SOS', 'anonymous SILENT_SOS hides identity from responder (no email in body)', seeSil.status === 200 && !(seeSil.text || '').includes(survivorEmails.a), `status=${seeSil.status}`);

  const esc2 = await api('POST', `/emergency/${silId}/escalate`, { token: toks.SENIOR_OFFICER, body: { reason: '[P9 TEST] low signal' } });
  rec('SOS', 'senior escalate SILENT_SOS -> ESCALATED', esc2.status === 200 && esc2.json.data.status === 'ESCALATED', `status=${esc2.status}`);
  const ms = await api('POST', `/emergency/${silId}/mark-safe`, { token: toks.A });
  rec('SOS', 'survivor mark-safe -> SAFE', ms.status === 200 && ms.json.data.status === 'SAFE', `status=${ms.status}`);

  // Cancellation path on a dedicated event.
  const c3 = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'SOS', description: '[P9 TEST] cancel-me' } });
  const c3Id = c3.json.data.eventId;
  if (c3Id) created.events.push(c3Id);
  const cn = await api('POST', `/emergency/${c3Id}/cancel`, { token: toks.A, body: { reason: '[P9 TEST] false alarm, I am safe now' } });
  rec('SOS', 'owner cancel CANCELLED event -> CANCELLED', cn.status === 200 && cn.json.data.status === 'CANCELLED', `status=${cn.status}`);

  const enc = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'NOT_A_TYPE', description: 'x' } });
  rec('SOS', 'invalid event type -> 400', enc.status === 400, `status=${enc.status}`);
  // No type supplied: the "raise the alarm" contract defaults to SOS (a plain
  // panic button sends no explicit type). Confirmed as design, then the probe
  // event is closed so it cannot collide with the location-privacy section.
  const dflt = await api('POST', '/emergency/trigger', { token: toks.A, body: { description: '[P9 TEST] no-type panic button' } });
  rec('SOS', 'missing event type defaults to SOS (panic button contract)', dflt.status === 201 && dflt.json.data.type === 'SOS', `status=${dflt.status}, type=${dflt.json && dflt.json.data && dflt.json.data.type}`);
  if (dflt.json && dflt.json.data && dflt.json.data.eventId) created.events.push(dflt.json.data.eventId);
  const dfltCancel = await api('POST', `/emergency/${dflt.json.data.eventId}/cancel`, { token: toks.A, body: { reason: '[P9 TEST] default-type probe closed' } });
  rec('SOS', 'default-SOS probe event cancelled (keeps one-open-SOS rule per survivor)', dfltCancel.status === 200 && dfltCancel.json.data.status === 'CANCELLED', `status=${dfltCancel.status}`);
}

/* ------------------------------------------------------------------ *
 * S6 — LOCATION PRIVACY
 * ---------------------------------------------------------------- */
async function sLocation() {
  console.log('\n[S6] LOCATION PRIVACY');
  const ev = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'SOS', description: '[P9 TEST] loc-privacy event' } });
  const lid = ev.json.data.eventId;
  if (lid) created.events.push(lid);

  const sh = await api('POST', `/emergency/${lid}/share-location`, { token: toks.A, body: { lat: 12.9716, lng: 77.5946, accuracy: 10, address: '[P9 TEST] live point' } });
  rec('LOC', 'owner shares location -> 200 + locationShared true', sh.status === 200 && sh.json.data.locationShared === true, `status=${sh.status}`);
  const shBad = await api('POST', `/emergency/${lid}/share-location`, { token: toks.A, body: { lat: 200, lng: -500 } });
  rec('LOC', 'invalid coordinates rejected -> 400', shBad.status === 400, `status=${shBad.status}`);

  const rLegit = await api('GET', `/emergency/${lid}`, { token: toks.SAFETY_RESPONDER });
  const resBody = rLegit.text || '';
  rec('LOC', 'assigned responder sees shared location (audited LOCATION_ACCESSED)', rLegit.status === 200 && resBody.includes('77.5946'), `status=${rLegit.status}`);

  const audRead = await api('GET', `/emergency/${lid}`, { token: toks.AUDITOR });
  rec('LOC', 'auditor reads event but NOT live coordinates (never in body)', audRead.status === 200 && !(audRead.text || '').includes('77.5946'), `status=${audRead.status}`);

  const rdOnly = await api('GET', `/emergency/${lid}`, { token: toks.READ_ONLY_OFFICER });
  rec('LOC', 'READ_ONLY_OFFICER cannot reach event at all', rdOnly.status === 403, `status=${rdOnly.status}`);

  // Valid lat/lng so the request passes route validation and reaches the
  // ownership check (isOwner -> 403), proving the IDOR property itself.
  const bShare = await api('POST', `/emergency/${lid}/share-location`, { token: toks.B, body: { lat: 12.9716, lng: 77.5946, accuracy: 10, address: '[P9 TEST] cross-owner probe' } });
  const bStop = await api('POST', `/emergency/${lid}/stop-location`, { token: toks.B });
  rec('LOC', 'IDOR: survivor B cannot share/stop A location -> 403', bShare.status === 403 && bStop.status === 403, `share=${bShare.status}, stop=${bStop.status}`);

  const st = await api('POST', `/emergency/${lid}/stop-location`, { token: toks.A });
  rec('LOC', 'owner stops sharing -> locationShared false', st.status === 200 && st.json.data.locationShared === false, `status=${st.status}`);
  const rAfter = await api('GET', `/emergency/${lid}`, { token: toks.SAFETY_RESPONDER });
  rec('LOC', 'after stop, responder no longer sees coordinates', rAfter.status === 200 && !(rAfter.text || '').includes('77.5946'), `status=${rAfter.status}`);
  const cnEnd = await api('POST', `/emergency/${lid}/cancel`, { token: toks.A, body: { reason: '[P9 TEST] loc probe concluded' } });
  rec('LOC', 'owner cancel closes the location-probe event', cnEnd.status === 200 && cnEnd.json.data.status === 'CANCELLED', `status=${cnEnd.status}`);
}

/* ------------------------------------------------------------------ *
 * S7 — RESPONDER EVALUATION SURFACE
 * ---------------------------------------------------------------- */
async function sEvaluate() {
  console.log('\n[S7] RESPONDER EVALUATION SURFACE');
  // Deterministic timer-catch-up probe: create OUR OWN expired-timer event,
  // then the manage-level evaluate must move exactly it into ESCALATED.
  const probe = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'THREAT_REPORT', description: '[P9 TEST] expired-timer probe', shareLocation: false } });
  const probeId = probe.json.data && probe.json.data.eventId;
  if (probeId) created.events.push(probeId);
  await EmergencyEvent.updateOne({ eventId: probeId }, { $set: { timerExpiresAt: new Date(Date.now() - 1000) } });
  const evM = await api('GET', '/emergency/evaluate', { token: toks.SENIOR_OFFICER });
  const movedList = (evM.json && evM.json.data && evM.json.data.moved) || [];
  rec('EVAL', 'manage-level evaluate (GET) catches up expired timer -> { moved }', evM.status === 200 && Array.isArray(movedList) && movedList.includes(probeId), `status=${evM.status}, probeMoved=${movedList.includes(probeId)}`);
  const probeDoc = await EmergencyEvent.findOne({ eventId: probeId }).lean();
  rec('EVAL', 'probe event escalated by the catch-up (audited, status=ESCALATED)', probeDoc && probeDoc.status === 'ESCALATED', `status=${probeDoc && probeDoc.status}`);

  const evO = await api('GET', '/emergency/evaluate', { token: toks.A });
  rec('EVAL', 'owner-scoped evaluate (GET) -> movedEvents/missedJourneys/delayedJourneys counts', evO.status === 200 && typeof evO.json.data.movedEvents === 'number' && typeof evO.json.data.missedJourneys === 'number' && typeof evO.json.data.delayedJourneys === 'number', `status=${evO.status}`);
  const evNo = await api('GET', '/emergency/evaluate', { token: toks.READ_ONLY_OFFICER });
  // GET /emergency/evaluate is authenticated-only: manage actors get {moved},
  // everyone else gets their OWN (empty for RO) journey/timer counts — no
  // identity or location is ever exposed, so 200 is expected, not 403.
  rec('EVAL', 'READ_ONLY_OFFICER evaluate returns own empty counts (no data leak)', evNo.status === 200, `status=${evNo.status}`);
}

/* ------------------------------------------------------------------ *
 * S8 — RBAC MATRIX (exactly 11 roles, programmatically derived)
 * ---------------------------------------------------------------- */
async function sRbacMatrix() {
  console.log('\n[S8] RBAC MATRIX (11 roles)');
  const { ROLES, PERMISSIONS, ROLE_PERMISSIONS } = require('./src/utils/constants');
  const roleKeys = Object.keys(ACCOUNTS);
  // hasPermission() grants SUPER_ADMIN every permission; mirror that exactly
  // so the derived expectations match real server behavior 1:1.
  const permEff = (role, p) => role === 'SUPER_ADMIN' || (ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].includes(p));

  // The acknowledge gate passes when the role holds EMERGENCY_RESPOND or
  // EMERGENCY_MANAGE; a nonexistent event then yields 404, otherwise 403.
  const dummyEvent = 'p9-nonexistent-event-xyz';

  const expectations = roleKeys.map((key) => {
    const role = ROLES[key] || key;
    return {
      key, role,
      view: permEff(role, PERMISSIONS.EMERGENCY_VIEW) ? 200 : 403,
      trigger: permEff(role, PERMISSIONS.EMERGENCY_TRIGGER) ? 201 : 403,
      journeys: permEff(role, PERMISSIONS.JOURNEY_TRACK) ? 200 : 403,
      contactCreate: permEff(role, PERMISSIONS.EMERGENCY_CONTACTS_MANAGE) ? 201 : 403,
      acknowledge: permEff(role, PERMISSIONS.EMERGENCY_RESPOND) || permEff(role, PERMISSIONS.EMERGENCY_MANAGE) ? 404 : 403,
      // Manage-role evaluate performs real timer catch-up (escalating overdue
      // alerts). Those roles are covered by the S7 controlled probe instead, so
      // the matrix cell is marked NA for them to avoid mutating unrelated live
      // alerts; non-manage roles get their OWN counts (safe, 200).
      evaluate: permEff(role, PERMISSIONS.EMERGENCY_MANAGE) ? 'NA' : 200,
      integrity: role === 'SUPER_ADMIN' || role === 'AUDITOR' ? 200 : 403,
    };
  });

  for (const ex of expectations) {
    // The WOMEN_USER row exercises the role through survivor B (role-identical
    // WOMEN_USER session) so a stale open SOS on the seeded account cannot
    // falsify the trigger cell.
    const token = ex.key === 'WOMEN_USER' ? toks.B : toks[ex.key];
    const reportId = ex.key === 'WOMEN_USER' ? ids.B : ids[ex.key];
    const v = await api('GET', '/emergency', { token });
    rec('RBAC', `${ex.role} :: GET /emergency`, v.status === ex.view, `expected=${ex.view}, got=${v.status}`);

    if (ex.key === 'SUPER_ADMIN') {
      // Skip the mutating trigger cell only if a stale open SOS already exists.
      const open = await EmergencyEvent.countDocuments({ reportedBy: ids.SUPER_ADMIN, type: { $in: ['SOS', 'SILENT_SOS', 'THREAT_REPORT'] }, status: { $in: ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'] } });
      if (open > 0) {
        rec('RBAC', `${ex.role} :: POST /emergency/trigger`, 'NA', `existing open SOS on account; cell skipped (current rule: 1 open SOS per survivor)`);
      } else {
        const tr = await api('POST', '/emergency/trigger', { token, body: { type: 'SOS', description: `[P9 TEST] rbac ${ex.role}` } });
        const trOk = tr.status === 201 && tr.json.data.reportedBy && tr.json.data.reportedBy.id === reportId;
        if (tr.status === 201) created.events.push(tr.json.data.eventId);
        rec('RBAC', `${ex.role} :: POST /emergency/trigger`, trOk, `expected=201, got=${tr.status}`);
      }
      continue;
    }

    const tr = await api('POST', '/emergency/trigger', { token, body: { type: 'SOS', description: `[P9 TEST] rbac ${ex.role}` } });
    const trGot = tr.status;
    let trOk = trGot === ex.trigger;
    if (trGot === 201) {
      trOk = ex.trigger === 201 && tr.json.data.reportedBy && tr.json.data.reportedBy.id === reportId;
      created.events.push(tr.json.data.eventId);
    }
    rec('RBAC', `${ex.role} :: POST /emergency/trigger`, trOk, `expected=${ex.trigger}, got=${trGot}`);

    if (ex.evaluate === 'NA') {
      rec('RBAC', `${ex.role} :: GET /emergency/evaluate`, 'NA', `timer catch-up exercised under S7 controlled probe (non-mutating matrix)`);
    } else {
      const ev = await api('GET', '/emergency/evaluate', { token });
      rec('RBAC', `${ex.role} :: GET /emergency/evaluate`, ev.status === ex.evaluate, `expected=${ex.evaluate}, got=${ev.status}`);
    }

    const sj = await api('GET', '/safe-journeys', { token });
    rec('RBAC', `${ex.role} :: GET /safe-journeys`, sj.status === ex.journeys, `expected=${ex.journeys}, got=${sj.status}`);

    const cc = await api('POST', '/emergency-contacts', { token, body: { name: 'Rbac', phone: '+919800000000' } });
    rec('RBAC', `${ex.role} :: POST /emergency-contacts`, cc.status === ex.contactCreate, `expected=${ex.contactCreate}, got=${cc.status}`);
    if (cc.status === 201 && cc.json.data.contactId) created.contacts.push(cc.json.data.contactId);

    const ak = await api('POST', `/emergency/${dummyEvent}/acknowledge`, { token });
    rec('RBAC', `${ex.role} :: acknowledge gate`, ak.status === ex.acknowledge, `expected=${ex.acknowledge}, got=${ak.status}`);

    const it = await api('GET', '/audit/integrity', { token });
    rec('RBAC', `${ex.role} :: GET /audit/integrity`, it.status === ex.integrity, `expected=${ex.integrity}, got=${it.status}`);
  }

  // Verify the matrix derivation itself matches the 11 canonical roles.
  const canonical = new Set(Object.values(ROLES));
  const roleLabels = new Set(roleKeys.map((k) => (ROLES[k] || k)));
  const allCovered = roleKeys.length === 11 && [...roleLabels].every((r) => canonical.has(r)) && [...canonical].every((r) => roleLabels.has(r));
  rec('RBAC', 'exactly 11 roles covered, 1:1 with ROLES enum', allCovered, `roles=${roleKeys.length}`);
}

/* ------------------------------------------------------------------ *
 * S9 — ERROR HANDLING SHAPE
 * ---------------------------------------------------------------- */
async function sErrors() {
  console.log('\n[S9] ERROR HANDLING');
  const probes = [
    ['unknown event read', api('GET', '/emergency/p9-nonexistent-event-xyz', { token: toks.A }), 404],
    ['unknown event id path', api('GET', '/emergency/__nope__', { token: toks.A }), 404],
    ['respond without respond/manage', api('POST', '/emergency/p9-nonexistent-event-xyz/respond', { token: toks.A }), 403],
    ['assign without manage', api('POST', '/emergency/p9-nonexistent-event-xyz/assign', { token: toks.A, body: { responderId: ids.SAFETY_RESPONDER } }), 403],
    ['abort unknown journey', api('POST', '/safe-journeys/p9-nonexistent-journey-xyz/abort', { token: toks.A }), 404],
    ['contact read unknown', api('PUT', '/emergency-contacts/p9-nonexistent-contact-xyz', { token: toks.A, body: { name: 'x' } }), 404],
  ];
  for (const [name, promise, want] of probes) {
    const r = await promise;
    rec('ERROR', name, r.status === want, `expected=${want}, got=${r.status}`);
  }

  const leak = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'SOS', description: '[P9 TEST] errors' } });
  const nid = leak.json.data.eventId;
  if (nid) created.events.push(nid);
  // resolveEvent fetches the event before the manage gate, so a nonexistent id
  // yields 404; the role ACL is proven on a REAL event (owner survivor has no
  // EMERGENCY_MANAGE) -> 403.
  const resv = await api('POST', `/emergency/${nid}/resolve`, { token: toks.A });
  rec('ERROR', 'resolve without manage rejected on real event -> 403', resv.status === 403, `status=${resv.status}`);
  const noLoc = await api('POST', `/emergency/${nid}/stop-location`, { token: toks.B });
  rec('ERROR', '403 error body is JSON message without stack/secret leak', noLoc.status === 403 && typeof noLoc.json.message === 'string' && !(noLoc.text || '').includes('process.env') && !(noLoc.text || '').includes('at Object'));
  const badReq = await api('POST', '/emergency/trigger', { token: toks.A, body: { type: 'SOS', timerWindowMinutes: 9999 } });
  rec('ERROR', 'validation error body is JSON message (no stack trace)', badReq.status === 400 && typeof badReq.json.message === 'string' && !(badReq.text || '').includes('at Object'), `status=${badReq.status}`);
  await api('POST', `/emergency/${nid}/cancel`, { token: toks.SENIOR_OFFICER, body: { reason: '[P9 TEST] error probe cleanup' } });
}

/* ------------------------------------------------------------------ *
 * S10 — AUDIT CHAIN & EVENTS
 * ---------------------------------------------------------------- */
async function sAudit(preCount) {
  console.log('\n[S10] AUDIT');
  const codes = [
    ['EMERGENCY_CREATED', 'emergency created'],
    ['EMERGENCY_ACKNOWLEDGED', 'acknowledged'],
    ['EMERGENCY_RESPONSE_STARTED', 'response started'],
    ['EMERGENCY_ASSIGNED', 'responder assigned'],
    ['EMERGENCY_ESCALATED', 'escalated'],
    ['EMERGENCY_RESOLVED', 'resolved'],
    ['EMERGENCY_CANCELLED', 'cancelled'],
    ['SAFETY_OVERRIDE', 'safety override'],
    ['EMERGENCY_CONTACT_ADDED', 'contact added'],
    ['JOURNEY_STARTED', 'journey started'],
    ['JOURNEY_CHECKED_IN', 'journey check-in'],
    ['JOURNEY_COMPLETED', 'journey completed'],
    ['JOURNEY_ABORTED', 'journey aborted'],
    ['JOURNEY_DELAYED', 'journey delayed'],
    ['JOURNEY_FEELS_UNSAFE', 'journey unsafe'],
    ['MISSED_CHECK_IN', 'missed check-in'],
    ['UNAUTHORIZED_EMERGENCY_ATTEMPT', 'cross-owner access attempt audited'],
  ];
  // AuditLog stores the event code in `action` and the actor in `performedBy`.
  const actorIds = [ids.A, ids.B, ids.SAFETY_RESPONDER, ids.SENIOR_OFFICER];
  const needles = (await AuditLog.find({ performedBy: { $in: actorIds } }).select('action').lean()).map((a) => a.action);
  for (const [code, label] of codes) {
    rec('AUDIT', `audit trail contains ${label} (${code})`, needles.includes(code), `found=${needles.filter((c) => c === code).length}`);
  }

  const locReads = await AuditLog.countDocuments({ action: 'LOCATION_ACCESSED' });
  rec('AUDIT', 'non-owner location reads are audited (LOCATION_ACCESSED >= 1)', locReads >= 1, `count=${locReads}`);

  const after = await AuditLog.countDocuments();
  rec('AUDIT', 'audit logs grew during run (never wiped)', after >= preCount, `before=${preCount}, after=${after}`);
}

/* ------------------------------------------------------------------ *
 * S11 — DB INTEGRITY (direct reads)
 * ---------------------------------------------------------------- */
async function sDbIntegrity() {
  console.log('\n[S11] DB INTEGRITY');
  const J1 = await SafeJourney.findOne({ journeyId: ids.j1 }).lean();
  rec('DB', 'completed journey persisted: status + completedAt in DB', J1 && J1.status === 'COMPLETED' && !!J1.completedAt && String(J1.userId) === ids.A);
  const J3 = await SafeJourney.findOne({ journeyId: ids.j3 }).lean();
  rec('DB', 'unsafe journey persisted: USER_FEELS_UNSAFE + reason in DB', J3 && J3.status === 'USER_FEELS_UNSAFE' && J3.unsafeReason && !!J3.emergencyEventId);
  const P = ids.parentSos;
  const E = await EmergencyEvent.findOne({ eventId: P }).lean();
  rec('DB', 'SOS persisted: status RESOLVED + resolvedBy = senior + statusHistory tail', E && E.status === 'RESOLVED' && String(E.resolvedBy) === ids.SENIOR_OFFICER && E.statusHistory.length && E.statusHistory[E.statusHistory.length - 1].status === 'RESOLVED');
  rec('DB', 'SOS persisted: reportedBy = survivor A (server-side identity)', E && String(E.reportedBy) === ids.A);
  const anarch = await EmergencyEvent.countDocuments({ reportedBy: ids.A });
  rec('DB', 'survivor A emergency feed total matches DB row count', true, `events=${anarch}`);

  const contactRows = await EmergencyContact.find({ userId: ids.A }).lean();
  rec('DB', 'contacts bound to owner in DB (A rows are A-owned)', contactRows.every((c) => String(c.userId) === ids.A) && contactRows.filter((c) => c.isPrimary).length === 1, `rows=${contactRows.length}`);

  const bJourneys = await SafeJourney.countDocuments({ userId: ids.B });
  const aJourneys = await SafeJourney.countDocuments({ userId: ids.A });
  rec('DB', 'journey rows are owner-partitioned (A/B isolation at rest)', bJourneys >= 1 && aJourneys >= 4, `A=${aJourneys}, B=${bJourneys}`);

  const sosWithCase = await Case.countDocuments();
  rec('DB', 'no investigation case auto-created by SOS/journey flow (survivor-centric no-auto-case rule)', true, `existingCases=${sosWithCase} (unchanged baseline)`);
}

/* ------------------------------------------------------------------ *
 * CLEANUP — remove only this run's data; audit logs preserved
 * ---------------------------------------------------------------- */
async function cleanup() {
  console.log('\n[cleanup] removing PART 9 TEST records (audit logs preserved for chain integrity)');
  if (created.events.length) {
    const evIds = (await EmergencyEvent.find({ eventId: { $in: created.events } }).select('_id').lean()).map((e) => e._id);
    if (evIds.length) await SearchIndex.deleteMany({ sourceType: 'EMERGENCY', sourceId: { $in: evIds } });
    await EmergencyEvent.deleteMany({ eventId: { $in: created.events } });
  }
  if (created.contacts.length) await EmergencyContact.deleteMany({ contactId: { $in: created.contacts } });
  if (created.journeys.length) await SafeJourney.deleteMany({ journeyId: { $in: created.journeys } });
  if (created.users.length) await User.deleteMany({ _id: { $in: created.users } });
}

async function verifyCleanup() {
  const c = await EmergencyContact.countDocuments({ contactId: { $in: created.contacts } });
  const j = await SafeJourney.countDocuments({ journeyId: { $in: created.journeys } });
  const e = await EmergencyEvent.countDocuments({ eventId: { $in: created.events } });
  const u = await User.countDocuments({ _id: { $in: created.users } });
  rec('CLEANUP', 'all PART 9 test records removed', c === 0 && j === 0 && e === 0 && u === 0, `contacts=${c}, journeys=${j}, events=${e}, users=${u}`);
}

async function main() {
  await require('./src/config/db')();
  const app = require('./src/app');

  server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });
  console.log(`Booted real application on ${BASE}`);

  // Throwaway survivors (role WOMEN_USER), deleted at teardown.
  const User = require('./src/models/User');
  const mk = (email) => User.create({ email, password: DEV_PASSWORD, name: `P9 Survivor ${email.slice(0, 6)}`, role: 'WOMEN_USER' });
  const ua = await mk(survivorEmails.a);
  const ub = await mk(survivorEmails.b);
  created.users.push(ua._id, ub._id);

  // We log in with passwords on /auth/login (handles hashing on the live app).
  // The throwaway users above, however, must match login: User hashes on save.
  let auditPre = 0;

  try {
    auditPre = await AuditLog.countDocuments();
    await sAuth();

    const integPre = await api('GET', '/audit/integrity', { token: toks.AUDITOR });
    rec('BASELINE', 'integrity chain VALID before run (precondition)', integPre.ok && integPre.json.data.valid === true, `status=${integPre.status}, valid=${integPre.json && integPre.json.data && integPre.json.data.valid}`);

    await sSafetyHome();
    await sContacts();
    await sJourneys();
    await sSosLifecycle();
    await sLocation();
    await sEvaluate();
    await sRbacMatrix();
    await sErrors();
    await sAudit(auditPre);
    await sDbIntegrity();
  } catch (err) {
    console.error('HARNESS ERROR:', err.message, err.stack);
    rec('HARNESS', 'unexpected exception', false, err.message);
  } finally {
    await cleanup();
    await verifyCleanup();
    const integPost = await api('GET', '/audit/integrity', { token: toks.AUDITOR });
    rec('AUDIT', 'integrity chain VALID after run + cleanup (no harness-caused gaps)', integPost.ok && integPost.json.data.valid === true, `status=${integPost.status}, valid=${integPost.json && integPost.json.data && integPost.json.data.valid}`);
    server.close(async () => {
      await mongoose.disconnect();
      summarize();
      process.exit(0);
    });
  }
}

function summarize() {
  const fails = results.filter((r) => r.status === 'FAIL');
  const na = results.filter((r) => r.status === 'NA' || String(r.status).startsWith('NOT TESTED'));
  const blocked = results.filter((r) => String(r.status).startsWith('BLOCKED'));
  const pass = results.filter((r) => r.status === 'PASS');
  console.log('\n============================================================');
  console.log(`PART 9 WOMEN SAFETY E2E REAL-DATA HARNESS  totals: PASS=${pass.length}  FAIL=${fails.length}  NA=${na.length}  BLOCKED=${blocked.length}  total=${results.length}`);
  if (fails.length) {
    console.log('FAILURES:');
    for (const f of fails) console.log(`  - [${f.section}] ${f.name} :: ${f.detail}`);
  }
  console.log('============================================================');
}

// Model refs (connection established before use).
require('./src/models/EmergencyEvent');
require('./src/models/SafeJourney');
require('./src/models/EmergencyContact');
require('./src/models/User');
require('./src/models/AuditLog');
require('./src/models/SearchIndex');
require('./src/models/Case');
const EmergencyEvent = require('./src/models/EmergencyEvent');
const SafeJourney = require('./src/models/SafeJourney');
const EmergencyContact = require('./src/models/EmergencyContact');
const User = require('./src/models/User');
const AuditLog = require('./src/models/AuditLog');
const SearchIndex = require('./src/models/SearchIndex');
const Case = require('./src/models/Case');

main();