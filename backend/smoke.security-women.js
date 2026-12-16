/* Live smoke for Module 9 (Women's Safety & Emergency Response).
 * Boots the real express app against a live MongoDB and exercises the whole
 * emergency lifecycle over HTTP: SOS trigger (with AI advisory + auto case +
 * auto workflow submission), responder acknowledge/assign/escalate/resolve,
 * are-you-safe, location share/access/stop, anonymous silent SOS privacy,
 * owner-scoped IDOR blocks, priority override with aiSuggested audit, emergency
 * contacts (single-primary, IDOR), safe journeys (start/check-in/complete +
 * missed check-in auto-escalation), evidence with file enforcement, aggregate
 * patterns, and audit-chain integrity afterwards.
 *
 * Cleanup is SCOPED to the throwaway users created here — it never wipes a
 * whole collection (the audit chain is reset at start, as smoke.security.js
 * does, so end-of-run integrity proves this run's audit writes are chain-valid;
 * records created during the run are retained so the Hash chain stays valid).
 * Run: node smoke.security-women.js   (from backend/, with mongod running)
 */
require('dotenv').config();
const connectDB = require('./src/config/db');

const BASE_PORT = 5301;

async function main() {
  await connectDB();

  const AuditLog = require('./src/models/AuditLog');
  const AuditMeta = require('./src/models/AuditMeta');
  await Promise.all([AuditLog.deleteMany({}), AuditMeta.deleteMany({})]);

  const User = require('./src/models/User');
  const Case = require('./src/models/Case');
  const Evidence = require('./src/models/Evidence');
  const WorkflowInstance = require('./src/models/WorkflowInstance');
  const EmergencyEvent = require('./src/models/EmergencyEvent');
  const EmergencyContact = require('./src/models/EmergencyContact');
  const SafeJourney = require('./src/models/SafeJourney');
  const { ROLE_PERMISSIONS, ROLES, SECURITY_EVENTS, EMERGENCY_EVENT_TYPES, EMERGENCY_PRIORITIES } = require('./src/utils/constants');

  const suffix = `women${Date.now()}@capstone.local`;
  const mkUser = (role, name) => ({
    name,
    email: `${name}.${suffix}`,
    role,
    password: 'SmokePass@123',
    permissions: ROLE_PERMISSIONS[role] || [],
    isActive: true,
  });

  const users = {};
  users.survivorA = await User.create(mkUser(ROLES.WOMEN_USER, 'wsurvivora'));
  users.survivorB = await User.create(mkUser(ROLES.WOMEN_USER, 'wsurvivorb'));
  users.responder = await User.create(mkUser(ROLES.SAFETY_RESPONDER, 'wresponder'));
  users.senior = await User.create(mkUser(ROLES.SENIOR_OFFICER, 'wsenior'));
  users.super = await User.create(mkUser(ROLES.SUPER_ADMIN, 'wsuper'));
  users.court = await User.create(mkUser(ROLES.COURT_USER, 'wcourt'));

  const app = require('./src/app');
  const server = await new Promise((resolve) => {
    const s = app.listen(BASE_PORT, () => resolve(s));
  });
  const base = `http://127.0.0.1:${BASE_PORT}/api/v1`;

  async function api(method, path, { token, body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch { /* no body */ }
    return { status: res.status, json };
  }

  async function uploadEvidence(token, path, fields) {
    const form = new FormData();
    Object.entries(fields)
      .filter(([k]) => k !== 'file' && k !== 'fileName')
      .forEach(([k, v]) => form.append(k, v));
    if (fields.file) form.append('file', fields.file, fields.fileName);
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    let json = null;
    try { json = await res.json(); } catch { /* no body */ }
    return { status: res.status, json };
  }

  async function loginFor(user) {
    const { status, json } = await api('POST', '/auth/login', {
      body: { email: user.email, password: 'SmokePass@123' },
    });
    if (status !== 200) throw new Error(`login failed for ${user.email}: ${status} ${JSON.stringify(json)}`);
    return json.data.token;
  }

  async function auditCount(action, detailsMatch) {
    const q = { action };
    if (detailsMatch) {
      Object.entries(detailsMatch).forEach(([k, v]) => { q[`details.${k}`] = v; });
    }
    return AuditLog.countDocuments(q);
  }

  const passes = [];
  const fails = [];
  const check = (name, ok, extra = '') => {
    (ok ? passes : fails).push(`${name}${extra ? ` — ${extra}` : ''}`);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  };

  const token = {
    a: await loginFor(users.survivorA),
    b: await loginFor(users.survivorB),
    responder: await loginFor(users.responder),
    senior: await loginFor(users.senior),
    super: await loginFor(users.super),
    court: await loginFor(users.court),
  };

  const events = {};
  const contacts = {};
  const journeys = {};

  try {
    /* ------------------- 1. SOS trigger (auto case + workflow + AI) ------------------- */
    let r = await api('POST', '/emergency/trigger', {
      token: token.a,
      body: {
        type: EMERGENCY_EVENT_TYPES.SOS,
        description: 'I am in danger and need urgent help.',
        priority: EMERGENCY_PRIORITIES.CRITICAL, // client-controlled — must be ignored
        location: { lat: 12.34, lng: 56.78, accuracy: 15, address: 'Test Street 1' },
        shareLocation: true,
      },
    });
    events.a = r.json && r.json.data;
    check('SOS trigger returns 201 with eventId', r.status === 201 && !!events.a && !!events.a.eventId, `${r.status} ${r.json?.message}`);
    check('client-supplied priority is ignored (server derives MEDIUM)', events.a && events.a.priority === EMERGENCY_PRIORITIES.MEDIUM, `got ${events.a && events.a.priority}`);
    check('auto case created for SOS (EM case)', !!events.a && !!events.a.caseCreatedId, events.a && `case ${events.a.caseCreatedId}`);
    check('workflow instance auto-submitted', !!events.a && !!events.a.workflowInstanceId);
    check('AI advisory attached with cautionary phrasing', !!events.a && !!events.a.aiAdvisory && events.a.aiAdvisory.model === 'EMERGENCY_ADVISORY-RULE-V1' && /Requires human review/.test(events.a.aiAdvisory.analysis), events.a && events.a.aiAdvisory && events.a.aiAdvisory.recommendedPriority);
    check('EMERGENCY_CREATED + SOS_TRIGGERED + EMERGENCY_CASE_CREATED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_CREATED, { eventId: events.a.eventId })) === 1 && (await auditCount(SECURITY_EVENTS.SOS_TRIGGERED, { eventId: events.a.eventId })) === 1 && (await auditCount(SECURITY_EVENTS.EMERGENCY_CASE_CREATED, { emergencyEventId: events.a.eventId })) === 1);

    /* ------------------- 2. AI still advisory when signals exist ------------------- */
    r = await api('POST', '/emergency/trigger', {
      token: token.a,
      body: { type: EMERGENCY_EVENT_TYPES.SOS, description: 'He assaulted me and had a knife.' },
    });
    events.a2 = r.json && r.json.data;
    check('AI recommends CRITICAL for weapon/assault wording', events.a2 && events.a2.aiAdvisory && events.a2.aiAdvisory.recommendedPriority === EMERGENCY_PRIORITIES.CRITICAL);
    check('AI recommendation never auto-raises event priority', events.a2 && events.a2.priority === EMERGENCY_PRIORITIES.MEDIUM, `priority=${events.a2 && events.a2.priority}`);

    /* ------------------- 3. Input/role validation ------------------- */
    r = await api('POST', '/emergency/trigger', { token: token.a, body: { type: 'BOGUS' } });
    check('invalid emergency type is rejected (400)', r.status === 400, `${r.status} ${r.json?.message}`);
    r = await api('POST', '/emergency/trigger', { token: token.court, body: { type: EMERGENCY_EVENT_TYPES.SOS } });
    check('court user cannot raise an emergency (403)', r.status === 403, `${r.status} ${r.json?.message}`);
    r = await api('GET', '/emergency', { token: token.court });
    check('court user cannot view emergency feed (403)', r.status === 403, `${r.status} ${r.json?.message}`);

    /* ------------------- 4. Anonymous SILENT_SOS privacy ------------------- */
    r = await api('POST', '/emergency/trigger', {
      token: token.b,
      body: { type: EMERGENCY_EVENT_TYPES.SILENT_SOS, anonymous: true, description: 'Someone is following me.' },
    });
    events.b = r.json && r.json.data;
    check('SILENT_SOS trigger works for survivor B', r.status === 201 && !!events.b && !!events.b.eventId);
    r = await api('GET', `/emergency/${events.b.eventId}`, { token: token.responder });
    check('responder sees anonymized reporter + no unshared location', r.status === 200 && r.json.data.reportedBy && r.json.data.reportedBy.anonymized === true && r.json.data.location === null, r.json?.message);
    r = await api('GET', `/emergency/${events.b.eventId}`, { token: token.b });
    check('owner still sees own identity on anonymous report', r.status === 200 && !r.json.data.reportedBy.anonymized, JSON.stringify(r.json.data && r.json.data.reportedBy));

    /* ------------------- 5. Owner-scoped IDOR block ------------------- */
    r = await api('GET', `/emergency/${events.a.eventId}`, { token: token.b });
    check('survivor B cannot read survivor A report (403 own reports)', r.status === 403, `${r.status} ${r.json?.message}`);

    /* ------------------- 6. Responder lifecycle on event A ------------------- */
    r = await api('POST', `/emergency/${events.a.eventId}/acknowledge`, { token: token.responder });
    check('responder acknowledges (ACKNOWLEDGED)', r.status === 200 && r.json.data.status === 'ACKNOWLEDGED', `${r.status} ${r.json?.message}`);
    check('EMERGENCY_ACKNOWLEDGED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_ACKNOWLEDGED, { eventId: events.a.eventId })) === 1);

    r = await api('POST', `/emergency/${events.a.eventId}/assign`, { token: token.senior, body: { responderId: String(users.court._id) } });
    check('assigning a court user as responder is rejected (400)', r.status === 400, `${r.status} ${r.json?.message}`);
    r = await api('POST', `/emergency/${events.a.eventId}/assign`, { token: token.senior, body: { responderId: String(users.responder._id) } });
    check('senior assigns a valid responder', r.status === 200 && String(r.json.data.responder.id) === String(users.responder._id), `${r.status} ${r.json?.message}`);
    check('EMERGENCY_ASSIGNED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_ASSIGNED, { eventId: events.a.eventId })) === 1);

    r = await api('POST', `/emergency/${events.a.eventId}/priority`, { token: token.senior, body: { priority: EMERGENCY_PRIORITIES.CRITICAL, reason: 'Visible threat escalated by survivor' } });
    check('senior priority override applies (CRITICAL)', r.status === 200 && r.json.data.priority === EMERGENCY_PRIORITIES.CRITICAL, `${r.status} ${r.json?.message}`);
    check('override recorded in overrideHistory', r.status === 200 && r.json.data.overrideHistory && r.json.data.overrideHistory.length === 1);
    const overrideAudit = await AuditLog.findOne({ action: SECURITY_EVENTS.SAFETY_OVERRIDE, 'details.eventId': events.a.eventId }).lean();
    check('SAFETY_OVERRIDE audit carries aiSuggested', !!overrideAudit && overrideAudit.details && !!overrideAudit.details.aiSuggested && overrideAudit.details.aiSuggested === events.a.aiAdvisory.recommendedPriority, overrideAudit && JSON.stringify(overrideAudit.details));

    r = await api('POST', `/emergency/${events.a.eventId}/escalate`, { token: token.responder, body: { reason: 'Responder requests senior oversight' } });
    check('escalate transitions to ESCALATED', r.status === 200 && r.json.data.status === 'ESCALATED', `${r.status} ${r.json?.message}`);
    check('EMERGENCY_ESCALATED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_ESCALATED, { eventId: events.a.eventId })) >= 1);

    /* ------------------- 7. Are-you-safe across two events ------------------- */
    r = await api('POST', `/emergency/${events.a.eventId}/are-you-safe`, { token: token.a, body: { response: 'SAFE' } });
    check('reporter answers SAFE (status SAFE, timer cleared)', r.status === 200 && r.json.data.status === 'SAFE' && r.json.data.timer.expiresAt === null, `${r.status} ${r.json?.status}`);
    check('SAFE response does NOT write EMERGENCY_RESOLVED', (await auditCount(SECURITY_EVENTS.EMERGENCY_RESOLVED, { eventId: events.a.eventId })) === 0);

    r = await api('POST', `/emergency/${events.a2.eventId}/are-you-safe`, { token: token.a, body: { response: 'NEED_HELP' } });
    check('NEED_HELP escalates event A2', r.status === 200 && r.json.data.status === 'ESCALATED', `${r.status} ${r.json?.status}`);
    check('NEED_HELP audited as EMERGENCY_ESCALATED', (await auditCount(SECURITY_EVENTS.EMERGENCY_ESCALATED, { eventId: events.a2.eventId })) === 1);

    /* ------------------- 8. Resolve (manage-only; RESOLVED reachable from SAFE) ------------------- */
    r = await api('POST', `/emergency/${events.a2.eventId}/are-you-safe`, { token: token.a, body: { response: 'SAFE' } });
    check('owner confirms safe after NEED_HELP (status SAFE)', r.status === 200 && r.json.data.status === 'SAFE', `${r.status} ${r.json?.status}`);
    r = await api('POST', `/emergency/${events.a2.eventId}/resolve`, { token: token.a });
    check('survivor (non-manage) cannot resolve (403)', r.status === 403, `${r.status} ${r.json?.message}`);
    r = await api('POST', `/emergency/${events.a2.eventId}/resolve`, { token: token.senior });
    check('senior resolves (RESOLVED)', r.status === 200 && r.json.data.status === 'RESOLVED', `${r.status} ${r.json?.message}`);
    check('EMERGENCY_RESOLVED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_RESOLVED, { eventId: events.a2.eventId })) === 1);

    /* ------------------- 9. Location share / stop / accessed ------------------- */
    r = await api('POST', '/emergency/trigger', { token: token.a, body: { type: EMERGENCY_EVENT_TYPES.SOS, description: 'Walking home.' } });
    events.a4 = r.json && r.json.data;
    check('trigger event without location sharing', r.status === 201 && events.a4.locationShared === false);
    r = await api('GET', `/emergency/${events.a4.eventId}`, { token: token.responder });
    check('responder sees no location before sharing', r.status === 200 && r.json.data.location === null);

    r = await api('POST', `/emergency/${events.a4.eventId}/share-location`, { token: token.a, body: { lat: 1.23, lng: 4.56 } });
    check('owner shares location', r.status === 200 && r.json.data.locationShared === true && !!r.json.data.location, `${r.status} ${r.json?.message}`);
    check('LOCATION_SHARED audited', (await auditCount(SECURITY_EVENTS.LOCATION_SHARED, { eventId: events.a4.eventId })) === 1);

    r = await api('GET', `/emergency/${events.a4.eventId}`, { token: token.responder });
    check('responder reads shared location', r.status === 200 && r.json.data.location !== null && r.json.data.location.lat === 1.23, `${r.status} ${r.json?.message}`);
    check('LOCATION_ACCESSED audited', (await auditCount(SECURITY_EVENTS.LOCATION_ACCESSED, { eventId: events.a4.eventId })) === 1);

    r = await api('POST', `/emergency/${events.a4.eventId}/stop-location`, { token: token.a });
    check('owner stops location sharing', r.status === 200 && r.json.data.locationShared === false, `${r.status} ${r.json?.message}`);
    r = await api('GET', `/emergency/${events.a4.eventId}`, { token: token.responder });
    check('responder loses location after stop', r.status === 200 && r.json.data.location === null);
    check('LOCATION_STOPPED audited', (await auditCount(SECURITY_EVENTS.LOCATION_STOPPED, { eventId: events.a4.eventId })) === 1);

    /* ------------------- 10. Emergency contacts (single primary + IDOR) ------------------- */
    r = await api('POST', '/emergency-contacts', { token: token.a, body: { name: 'Mum', phone: '+911111111185', relationship: 'Mother', isPrimary: true } });
    contacts.one = r.json && r.json.data;
    check('create primary contact', r.status === 201 && contacts.one && contacts.one.isPrimary === true);
    check('EMERGENCY_CONTACT_ADDED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_CONTACT_ADDED)) >= 1);

    r = await api('POST', '/emergency-contacts', { token: token.a, body: { name: 'Ritu', phone: '+911111111186', relationship: 'Friend', isPrimary: true, consentToShareInEmergency: true } });
    contacts.two = r.json && r.json.data;
    check('second primary contact created', r.status === 201 && contacts.two && contacts.two.isPrimary === true);

    const prevPrimary = await EmergencyContact.findById(contacts.one._id).lean();
    check('only one primary remains (flag moved in DB)', prevPrimary && prevPrimary.isPrimary === false, `first primary isPrimary=${prevPrimary && prevPrimary.isPrimary}`);

    r = await api('PUT', `/emergency-contacts/${contacts.two.contactId}`, { token: token.senior, body: { name: 'Hacked' } });
    check('senior cannot edit another user contact (403)', r.status === 403, `${r.status} ${r.json?.message}`);

    r = await api('PUT', `/emergency-contacts/${contacts.two.contactId}`, { token: token.a, body: { name: 'Ritu R' } });
    check('owner renames contact', r.status === 200 && r.json.data.name === 'Ritu R');
    check('EMERGENCY_CONTACT_UPDATED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_CONTACT_UPDATED)) >= 1);

    r = await api('DELETE', `/emergency-contacts/${contacts.one.contactId}`, { token: token.a });
    check('owner removes contact', r.status === 200 && r.json.data.removed === true);
    check('EMERGENCY_CONTACT_REMOVED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_CONTACT_REMOVED)) >= 1);

    /* ------------------- 11. Safe journeys ------------------- */
    r = await api('POST', '/safe-journeys', { token: token.a, body: { source: { lat: 10, lng: 20 }, destination: 'Home', transportMode: 'walk', checkInIntervalMinutes: 5 } });
    journeys.one = r.json && r.json.data;
    check('journey started', r.status === 201 && !!journeys.one && !!journeys.one.journeyId && journeys.one.status === 'ACTIVE', `${r.status} ${r.json?.message}`);
    check('JOURNEY_STARTED audited', (await auditCount(SECURITY_EVENTS.JOURNEY_STARTED)) >= 1);

    r = await api('POST', `/safe-journeys/${journeys.one.journeyId}/check-in`, { token: token.a, body: { lat: 10.5, lng: 20.5 } });
    check('check-in recorded', r.status === 200 && r.json.data.checkIns.length === 1 && r.json.data.lastCheckInAt !== null, `${r.status} ${r.json?.message}`);
    check('JOURNEY_CHECKED_IN audited', (await auditCount(SECURITY_EVENTS.JOURNEY_CHECKED_IN)) >= 1);

    r = await api('POST', '/safe-journeys', { token: token.a, body: { destination: 'Office', checkInIntervalMinutes: 30 } });
    journeys.two = r.json && r.json.data;
    r = await api('POST', `/safe-journeys/${journeys.two.journeyId}/check-in`, { token: token.responder, body: {} });
    check('responder cannot check in another user journey (403)', r.status === 403, `${r.status} ${r.json?.message}`);

    r = await api('POST', `/safe-journeys/${journeys.one.journeyId}/complete`, { token: token.a });
    check('journey completes', r.status === 200 && r.json.data.status === 'COMPLETED', `${r.status} ${r.json?.status}`);

    /* ------------------- 12. Missed check-in auto-escalation ------------------- */
    await SafeJourney.updateOne({ journeyId: journeys.two.journeyId }, { $set: { nextCheckInAt: new Date(Date.now() - 60 * 1000) } });
    r = await api('GET', '/emergency/evaluate', { token: token.a });
    check('evaluate reports missed journey(s) for owner', r.status === 200 && r.json.data.missedJourneys >= 1, JSON.stringify(r.json.data));

    const missedEv = await EmergencyEvent.findOne({ type: EMERGENCY_EVENT_TYPES.MISSED_CHECK_IN, reportedBy: users.survivorA._id }).sort({ createdAt: -1 });
    check('MISSED_CHECK_IN auto-event exists with linked case', !!missedEv && !!missedEv.caseCreatedId, missedEv && missedEv.eventId);
    const jTwo = await SafeJourney.findById(journeys.two._id).lean();
    check('journey marked MISSED_CHECK_IN + points at event', jTwo && jTwo.status === 'MISSED_CHECK_IN' && !!jTwo.emergencyEventId, jTwo && `status=${jTwo.status}`);
    check('MISSED_CHECK_IN audited', (await auditCount(SECURITY_EVENTS.MISSED_CHECK_IN)) >= 1);

    r = await api('GET', '/emergency/evaluate', { token: token.responder });
    check('manage evaluate runs (moved events returned)', r.status === 200 && Array.isArray(r.json.data.moved), `${r.status} ${r.json?.message}`);

    /* ------------------- 13. Patterns (owned vs managed, aggregates only) ------------------- */
    r = await api('GET', '/emergency/patterns', { token: token.b });
    check('survivor B patterns scoped to own reports only', r.status === 200 && r.json.data.scope === 'own' && (r.json.data.counts || {}).total === 1 &&
      !(r.json.data.counts.byType || {}).HARASSMENT, JSON.stringify(r.json.data && r.json.data.counts));
    r = await api('GET', '/emergency/patterns', { token: token.responder });
    check('responder patterns are managed + aggregate-only note', r.status === 200 && r.json.data.scope === 'managed' && (r.json.data.counts || {}).total >= 3 && /Identities are never exposed/.test(r.json.data.note), JSON.stringify(r.json.data && r.json.data.counts));

    /* ------------------- 14. Evidence (file required + restrictions) ------------------- */
    const crypto = require('crypto');
    r = await uploadEvidence(token.a, `/emergency/${events.a.eventId}/evidence`, { title: 'Screen shot', evidenceType: 'SCREENSHOT' });
    check('evidence without a file is rejected (400)', r.status === 400, `${r.status} ${r.json?.message}`);

    const uniqueBytes = () => new Uint8Array(crypto.randomBytes(64));
    r = await uploadEvidence(token.a, `/emergency/${events.a.eventId}/evidence`, { title: 'Screen shot', evidenceType: 'SCREENSHOT', file: new Blob([uniqueBytes()], { type: 'image/png' }), fileName: 'shot.png' });
    check('valid PNG evidence uploads (evidenceIds grows)', r.status === 201 && r.json.data.evidenceIds.length === 1, `${r.status} ${r.json?.message}`);
    check('EMERGENCY_EVIDENCE_CREATED audited', (await auditCount(SECURITY_EVENTS.EMERGENCY_EVIDENCE_CREATED, { eventId: events.a.eventId })) === 1);

    r = await api('GET', `/emergency/${events.a.eventId}/evidence`, { token: token.responder });
    check('evidence list readable by responder', r.status === 200 && Array.isArray(r.json.data) && r.json.data.length === 1 && !!r.json.data[0].evidenceNumber, `${r.status} ${r.json?.message}`);

    /* ------------------- 15. Audit chain integrity after the whole run ------------------- */
    r = await api('GET', '/audit/integrity', { token: token.super });
    check('audit hash chain remains valid after the run', r.status === 200 && r.json.data.valid === true, r.json.message || r.json.data.reason);

    /* ------------------- scoped cleanup ------------------- */
    const evIds = [
      events.a && events.a._id,
      events.a2 && events.a2._id,
      events.a4 && events.a4._id,
      events.b && events.b._id,
      missedEv && missedEv._id,
    ].filter(Boolean);
    const caseIds = [
      events.a && events.a.caseCreatedId,
      events.a2 && events.a2.caseCreatedId,
      events.a4 && events.a4.caseCreatedId,
      missedEv && missedEv.caseCreatedId,
    ].filter(Boolean);
    await Promise.all([
      EmergencyEvent.deleteMany({ _id: { $in: evIds } }),
      Case.deleteMany({ _id: { $in: caseIds } }),
      WorkflowInstance.deleteMany({ caseId: { $in: caseIds } }),
      EmergencyContact.deleteMany({ userId: users.survivorA._id }),
      SafeJourney.deleteMany({ userId: { $in: [users.survivorA._id, users.survivorB._id] } }),
      Evidence.deleteMany({ createdBy: { $in: [users.survivorA._id, users.survivorB._id] } }),
      User.deleteMany({ _id: { $in: Object.values(users).map((u) => u._id) } }),
    ]);
    // AuditLog documents are intentionally retained to keep the hash chain valid.

    server.close();
    console.log(`\n=== MODULE 9 WOMEN-SAFETY LIVE SMOKE: ${passes.length} passed, ${fails.length} failed ===`);
    if (fails.length) {
      fails.forEach((f) => console.log('  FAILED:', f));
      process.exit(1);
    }
    process.exit(0);
  } catch (err) {
    console.error('SMOKE ERROR:', err.message);
    server.close();
    process.exit(1);
  }
}

main().catch((e) => { console.error('SMOKE BOOT ERROR:', e); process.exit(1); });