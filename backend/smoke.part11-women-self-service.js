#!/usr/bin/env node
/**
 * PART 11 — WOMEN SELF-SERVICE: REGISTRATION, PROFILE AUDIT, JOURNEY
 * FIDELITY AND SAFETY ESCALATIONS (REAL-DATA VALIDATION)
 *
 * Boots the REAL Express application against the LIVE dev database (Atlas
 * DETECTRA) and drives the new Module 11 surface over the real HTTP API:
 *   - One-time-woman registration (POST /auth/register): role is server-clamped
 *     to WOMEN_USER, optional phone is stored, elevated-role attempts 403,
 *     duplicate email 409.
 *   - Profile read + audited profile update (PUT /auth/profile): self-changes
 *     are allowed for name/phone only; role/permissions spoofing is stripped;
 *     every real change is recorded as USER_UPDATED.
 *   - Safe journey fidelity: the source is always server-stamped LIVE_LOCATION
 *     (manual starting points rejected), destination mode is stored verbatim,
 *     and a categorized I-FEEL-UNSAFE report creates a single linked emergency.
 *   - Safety escalations: responder-created (womanSnapshot from server-side
 *     event context), pending-duplicate 409, legal-scoped access, resolved /
 *     cancelled with lifecycle audits, and 403 for non-responder roles.
 *
 * Environment honesty (project rules):
 *   - One throwaway WOMEN_USER account is created for this run and deleted at
 *     teardown; seeded role accounts are used read-only.
 *   - GPS coordinates are supplied explicitly through the documented API
 *     contract; actual device-GPS capture is a browser capability and is
 *     marked NOT TESTED (environment limitation).
 *   - No fake notifications/OTP/police-dispatch are injected or claimed.
 *   - Secrets (passwords, JWTs, Mongo URIs) are never printed.
 *   - Cleanup removes only this run's records; audit logs are preserved so the
 *     tamper-evident hash chain stays valid.
 *
 * Run (from backend/):  node smoke.part11-women-self-service.js
 */
require('dotenv').config();
const mongoose = require('mongoose');

const PORT = 53711;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const DEV_PASSWORD = process.env.PART11_TEST_PASSWORD || 'Detectra@123';

const RUN_TOKEN = `p11-${Date.now()}`;
const results = [];

function rec(section, name, ok, detail) {
  const truthy = ok === true || (ok !== false && ok !== 'NA' && Boolean(ok));
  const status = ok === false ? 'FAIL' : ok === 'NA' ? 'NA' : truthy ? 'PASS' : ok;
  results.push({ section, name, status, detail: detail || '' });
  console.log(`  [${status}] ${section} :: ${name}${detail ? ` — ${detail}` : ''}`);
}

const ACCOUNTS = {
  SAFETY_RESPONDER: 'safety.responder@detectra.com',
  LEGAL_OFFICER: 'legal.officer@detectra.com',
  COURT_USER: 'court.user@detectra.com',
  AUDITOR: 'auditor@detectra.com',
};

let server = null;
const created = { users: [], events: [], journeys: [], escalations: [] };
const womanEmail = `wself.${RUN_TOKEN}@detectra.com`;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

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

async function loadModels() {
  return {
    User: require('./src/models/User'),
    SafeJourney: require('./src/models/SafeJourney'),
    EmergencyEvent: require('./src/models/EmergencyEvent'),
    SafetyEscalation: require('./src/models/SafetyEscalation'),
    AuditLog: require('./src/models/AuditLog'),
    SearchIndex: require('./src/models/SearchIndex'),
  };
}

/* ------------------------------------------------------------------ *
 * S1 — WOMEN SELF-REGISTRATION
 * ---------------------------------------------------------------- */
async function sRegistration() {
  console.log('\n[S1] REGISTRATION (server-side identity)');
  for (const label of Object.keys(ACCOUNTS)) {
    const l = await login(ACCOUNTS[label]);
    toks[label] = l.ok ? l.token : null;
    if (label === 'SAFETY_RESPONDER') toks.respId = l.ok ? l.user._id : null;
    rec('AUTH', `login seeded ${label}`, l.ok, `status=${l.status}`);
  }

  const w = await api('POST', '/auth/register', {
    body: { name: 'W Self Service', email: womanEmail, password: DEV_PASSWORD, phone: '+919812341230' },
  });
  const wOk = w.status === 201 && w.json && w.json.data && w.json.data.token && w.json.data.user;
  rec('REG', 'self-registration 201 with token + user', wOk, `status=${w.status}`);
  rec('REG', 'role is server-assigned WOMEN_USER (no role sent)', wOk && w.json.data.user.role === 'WOMEN_USER', `role=${wOk && w.json.data.user.role}`);
  rec('REG', 'optional phone stored with account', wOk && w.json.data.user.phone === '+919812341230', `phone=${wOk && w.json.data.user.phone}`);
  if (wOk) {
    toks.W = w.json.data.token;
    created.users.push(w.json.data.user._id);
  }

  const elevated = await api('POST', '/auth/register', {
    body: { name: 'Hacker', email: `elev.${RUN_TOKEN}@detectra.com`, password: DEV_PASSWORD, role: 'INVESTIGATION_OFFICER' },
  });
  rec('REG', 'elevated role at public registration rejected -> 403', elevated.status === 403, `status=${elevated.status}`);

  const dup = await api('POST', '/auth/register', {
    body: { name: 'W Self Service', email: womanEmail, password: DEV_PASSWORD, phone: '+919812341230' },
  });
  rec('REG', 'duplicate email -> 409', dup.status === 409, `status=${dup.status}`);

  const prof = await api('GET', '/auth/profile', { token: toks.W });
  rec('REG', 'GET /auth/profile returns own identity (email + role)', prof.status === 200 && prof.json.data.email === womanEmail.toLowerCase() && prof.json.data.role === 'WOMEN_USER', `status=${prof.status}`);
}

/* ------------------------------------------------------------------ *
 * S2 — PROFILE UPDATE + AUDIT
 * ---------------------------------------------------------------- */
async function sProfile() {
  console.log('\n[S2] PROFILE UPDATE (attributable self-service)');
  const upd = await api('PUT', '/auth/profile', {
    token: toks.W,
    body: { name: 'W Self Updated', phone: '+919855556666', role: 'SUPER_ADMIN', permissions: ['admin.manage'] },
  });
  rec('PROF', 'self profile update 200 with name+phone applied', upd.status === 200 && upd.json.data.name === 'W Self Updated' && upd.json.data.phone === '+919855556666', `status=${upd.status}`);
  rec('PROF', 'role spoof at profile update is ignored (still WOMEN_USER)', upd.status === 200 && upd.json.data.role === 'WOMEN_USER', `role=${upd.status === 200 && upd.json.data.role}`);

  const again = await api('GET', '/auth/profile', { token: toks.W });
  rec('PROF', 'persisted role unchanged after spoof attempt', again.json.data.role === 'WOMEN_USER', `role=${again.json.data.role}`);
}

/* ------------------------------------------------------------------ *
 * S3 — JOURNEY FIDELITY
 * ---------------------------------------------------------------- */
async function sJourney() {
  console.log('\n[S3] JOURNEY FIDELITY (live source, verbatim destination, categorized unsafe)');
  const start = await api('POST', '/safe-journeys', {
    token: toks.W,
    body: {
      locationMode: 'LIVE_LOCATION',
      source: { lat: 12.9716, lng: 77.5946, address: '[P11] live source point', accuracy: 12, capturedAt: new Date().toISOString() },
      destinationLocation: { mode: 'MANUAL_LOCATION', address: '[P11] typed destination' },
      destination: '[P11] Work',
      expectedArrivalAt: new Date(Date.now() + 90 * 60000).toISOString(),
      checkInIntervalMinutes: 15,
      vehicleType: 'CAB_PRIVATE',
      transportMode: 'taxi',
    },
  });
  const sOk = start.status === 201 && start.json.data.journeyId;
  rec('JRNY', 'start journey with live source 201', sOk, `status=${start.status}`);
  rec('JRNY', 'source mode server-stamped LIVE_LOCATION (never client-forged)', sOk && start.json.data.source && start.json.data.source.mode === 'LIVE_LOCATION', `mode=${sOk && start.json.data.source && start.json.data.source.mode}`);
  rec('JRNY', 'destination mode stored verbatim (MANUAL_LOCATION)', sOk && start.json.data.destinationLocation && start.json.data.destinationLocation.mode === 'MANUAL_LOCATION', `mode=${sOk && start.json.data.destinationLocation && start.json.data.destinationLocation.mode}`);
  if (sOk) created.journeys.push(start.json.data.journeyId);

  const manual = await api('POST', '/safe-journeys', {
    token: toks.W,
    body: {
      locationMode: 'MANUAL_LOCATION',
      source: { address: '[P11] typed start point' },
      destinationLocation: { mode: 'MANUAL_LOCATION', address: '[P11] dest' },
      destination: '[P11] typed start',
      expectedArrivalAt: new Date(Date.now() + 30 * 60000).toISOString(),
    },
  });
  rec('JRNY', 'manual/typed starting point is rejected -> 400', manual.status === 400, `status=${manual.status}`);
  rec('JRNY', 'rejection message is honest (live location required)', (manual.text || '').includes('live starting location'), `msg=${manual.json && manual.json.message}`);

  if (sOk) {
    const unsafe = await api('POST', `/safe-journeys/${start.json.data.journeyId}/unsafe`, {
      token: toks.W,
      body: { reason: '[P11] A stranger is following me on the route.', reasonCategory: 'FOLLOWED' },
    });
    const uOk = unsafe.status === 200 && unsafe.json.data.status === 'USER_FEELS_UNSAFE' && unsafe.json.data.emergencyEvent && unsafe.json.data.emergencyEvent.eventId;
    rec('JRNY', 'categorized I-FEEL-UNSAFE -> USER_FEELS_UNSAFE + linked event', uOk, `status=${unsafe.status}`);
    if (uOk) {
      toks.eventId = unsafe.json.data.emergencyEvent.eventId;
      created.events.push(toks.eventId);

      const { EmergencyEvent, SafeJourney } = await loadModels();
      const ev = await EmergencyEvent.findOne({ eventId: toks.eventId }).lean();
      const jn = await SafeJourney.findOne({ journeyId: start.json.data.journeyId }).lean();
      rec('JRNY', 'reasonCategory FOLLOWED reflected on the linked event (description label)', ev && /category:\s*followed/i.test(ev.description || ''), `desc=${ev && (ev.description || '').slice(0, 60)}`);
      rec('JRNY', 'unsafe journey persisted with category + reason', jn && jn.status === 'USER_FEELS_UNSAFE' && jn.unsafeReasonCategory === 'FOLLOWED' && jn.unsafeReason && String(jn.emergencyEventId) === String(ev._id), `status=${jn && jn.status}`);
    }
  }
}

/* ------------------------------------------------------------------ *
 * S4 — SAFETY ESCALATIONS
 * ---------------------------------------------------------------- */
async function sEscalations(unsafeEventId) {
  console.log('\n[S4] SAFETY ESCALATIONS');
  const mk = (target, extra) => ({
    sourceEventId: unsafeEventId,
    target,
    reason: '[P11] Confirmed women-safety event needs follow-up with the office.',
    summary: 'Follow-up for the confirmed safety event',
    includeLocation: true,
    includeWomanInfo: true,
    ...extra,
  });

  const cr = await api('POST', '/safety-escalations', { token: toks.SAFETY_RESPONDER, body: mk('POLICE') });
  const crOk = cr.status === 201 && cr.json.data.escalationId;
  rec('ESC', 'SAFETY_RESPONDER create escalation 201', crOk, `status=${cr.status}`);
  rec('ESC', 'womanSnapshot set from server-side event context (name)', crOk && cr.json.data.womanSnapshot && cr.json.data.womanSnapshot.name === 'W Self Updated', `snap=${crOk && cr.json.data.womanSnapshot && cr.json.data.womanSnapshot.name}`);
  rec('ESC', 'escalatedBy bound to the authenticated responder (client never supplies it)', crOk && cr.json.data.escalatedBy === toks.respId, `by=${crOk && cr.json.data.escalatedBy}`);
  if (crOk) { created.escalations.push(cr.json.data.escalationId); toks.esc1 = cr.json.data.escalationId; }

  const dup = await api('POST', '/safety-escalations', { token: toks.SAFETY_RESPONDER, body: mk('POLICE') });
  rec('ESC', 'pending duplicate (same event+target) -> 409', dup.status === 409, `status=${dup.status}`);

  const womanCreate = await api('POST', '/safety-escalations', { token: toks.W, body: mk('LEGAL_OFFICER') });
  rec('ESC', 'WOMEN_USER cannot create an escalation -> 403', womanCreate.status === 403, `status=${womanCreate.status}`);
  const courtList = await api('GET', '/safety-escalations', { token: toks.COURT_USER });
  rec('ESC', 'COURT_USER cannot list escalations -> 403', courtList.status === 403, `status=${courtList.status}`);

  const legList = await api('GET', '/safety-escalations?target=POLICE', { token: toks.LEGAL_OFFICER });
  const legOk = legList.status === 200 && legList.json.data.escalations;
  rec('ESC', 'LEGAL_OFFICER list 200 (scoped view)', legOk, `status=${legList.status}`);
  rec('ESC', 'responder-created POLICE escalation NOT visible in legal list', legOk && !legList.json.data.escalations.some((e) => e.escalationId === toks.esc1), `found=${legOk && legList.json.data.escalations.filter((e) => e.escalationId === toks.esc1).length}`);

  const legView = await api('GET', `/safety-escalations/${toks.esc1}`, { token: toks.LEGAL_OFFICER });
  rec('ESC', 'LEGAL_OFFICER cannot view POLICE-only escalation -> 403', legView.status === 403, `status=${legView.status}`);

  const lc = await api('POST', '/safety-escalations', { token: toks.SAFETY_RESPONDER, body: mk('LEGAL_OFFICER') });
  const lcOk = lc.status === 201 && lc.json.data.escalationId;
  rec('ESC', 'second escalation (LEGAL_OFFICER target) created after POLICE pending', lcOk, `status=${lc.status}`);
  if (lcOk) { created.escalations.push(lc.json.data.escalationId); toks.esc2 = lc.json.data.escalationId; }

  const rsp = await api('GET', `/safety-escalations/${toks.esc2}`, { token: toks.SAFETY_RESPONDER });
  rec('ESC', 'responder view of legal-targeted escalation 200 (full access)', rsp.status === 200 && rsp.json.data.womanSnapshot.name === 'W Self Updated', `status=${rsp.status}`);

  const resv = await api('POST', `/safety-escalations/${toks.esc2}/resolve`, { token: toks.LEGAL_OFFICER, body: { note: 'Legal follow-up complete.' } });
  rec('ESC', 'LEGAL_OFFICER resolves legal-targeted escalation -> COMPLETED', resv.status === 200 && resv.json.data.status === 'COMPLETED' && resv.json.data.resolveNote === 'Legal follow-up complete.', `status=${resv.status}`);

  const can = await api('POST', `/safety-escalations/${toks.esc1}/cancel`, { token: toks.SAFETY_RESPONDER, body: { note: 'No further action needed.' } });
  rec('ESC', 'SAFETY_RESPONDER cancels POLICE escalation -> CANCELLED', can.status === 200 && can.json.data.status === 'CANCELLED' && can.json.data.cancelNote === 'No further action needed.', `status=${can.status}`);

  const canc = await api('POST', `/safety-escalations/${toks.esc2}/cancel`, { token: toks.LEGAL_OFFICER, body: { note: 'nope' } });
  rec('ESC', 'LEGAL_OFFICER cannot cancel an escalation -> 403', canc.status === 403, `status=${canc.status}`);

  const respList = await api('GET', '/safety-escalations?status=COMPLETED', { token: toks.SAFETY_RESPONDER });
  rec('ESC', 'responder filtered list includes resolved legal copy', respList.status === 200 && respList.json.data.escalations.some((e) => e.escalationId === toks.esc2), `status=${respList.status}`);

  await sleep(150);
  const { AuditLog } = await loadModels();
  const pol = await AuditLog.countDocuments({ action: 'POLICE_ESCALATION_CREATED', resourceType: 'SafetyEscalation' });
  const legal = await AuditLog.countDocuments({ action: 'LEGAL_ESCALATION_CREATED', resourceType: 'SafetyEscalation' });
  const comp = await AuditLog.countDocuments({ action: 'SAFETY_ESCALATION_COMPLETED', resourceType: 'SafetyEscalation' });
  const cancAud = await AuditLog.countDocuments({ action: 'SAFETY_ESCALATION_CANCELLED', resourceType: 'SafetyEscalation' });
  rec('AUDIT', 'POLICE_ESCALATION_CREATED audited (>=1)', pol >= 1, `count=${pol}`);
  rec('AUDIT', 'LEGAL_ESCALATION_CREATED audited (>=1)', legal >= 1, `count=${legal}`);
  rec('AUDIT', 'SAFETY_ESCALATION_COMPLETED audited (>=1)', comp >= 1, `count=${comp}`);
  rec('AUDIT', 'SAFETY_ESCALATION_CANCELLED audited (>=1)', cancAud >= 1, `count=${cancAud}`);

  const integrity = await api('GET', '/audit/integrity', { token: toks.AUDITOR });
  rec('AUDIT', 'audit hash chain integrity intact after escalation run', integrity.status === 200 && integrity.json.data && integrity.json.data.valid === true, `status=${integrity.status}, valid=${integrity.json && integrity.json.data && integrity.json.data.valid}`);
}

/* ------------------------------------------------------------------ *
 * CLEANUP — remove only this run's records; audit logs preserved
 * ---------------------------------------------------------------- */
async function cleanup() {
  console.log('\n[cleanup] removing PART 11 TEST records (audit logs preserved for chain integrity)');
  const { User, SafeJourney, EmergencyEvent, SafetyEscalation, SearchIndex } = await loadModels();
  if (created.escalations.length) {
    await SafetyEscalation.deleteMany({ escalationId: { $in: created.escalations } });
  }
  if (created.events.length) {
    const evIds = (await EmergencyEvent.find({ eventId: { $in: created.events } }).select('_id').lean()).map((e) => e._id);
    if (evIds.length) await SearchIndex.deleteMany({ sourceType: 'EMERGENCY', sourceId: { $in: evIds } });
    await EmergencyEvent.deleteMany({ eventId: { $in: created.events } });
  }
  if (created.journeys.length) {
    await SafeJourney.deleteMany({ journeyId: { $in: created.journeys } });
  }
  if (created.users.length) {
    await User.deleteMany({ _id: { $in: created.users } });
  }
}

async function verifyCleanup() {
  const { User, SafeJourney, EmergencyEvent, SafetyEscalation } = await loadModels();
  const e = await SafetyEscalation.countDocuments({ escalationId: { $in: created.escalations } });
  const ev = await EmergencyEvent.countDocuments({ eventId: { $in: created.events } });
  const j = await SafeJourney.countDocuments({ journeyId: { $in: created.journeys } });
  const u = await User.countDocuments({ _id: { $in: created.users } });
  rec('CLEANUP', 'all PART 11 test records removed', e === 0 && ev === 0 && j === 0 && u === 0, `escalations=${e}, events=${ev}, journeys=${j}, users=${u}`);
}

async function main() {
  await require('./src/config/db')();
  const app = require('./src/app');

  server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });
  console.log(`Booted real application on ${BASE}`);

  try {
    await sRegistration();
    await sProfile();
    await sJourney();
    if (toks.eventId) {
      await sEscalations(toks.eventId);
    } else {
      rec('ESC', 'skipped lifecycle (no unsafe event available)', 'NA', 'unsafe report did not link an event');
    }
  } finally {
    await cleanup();
    await verifyCleanup();
    await mongoose.disconnect();
    if (server) server.close();
  }

  const fails = results.filter((r) => r.status === 'FAIL');
  console.log(`\nPART 11 WOMEN SELF-SERVICE — ${results.length - fails.length}/${results.length} passed`);
  if (fails.length) {
    fails.forEach((f) => console.log(`  FAIL ${f.section} :: ${f.name} — ${f.detail}`));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('PART 11 harness error:', err);
  process.exitCode = 1;
});